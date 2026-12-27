/** Vrai code du relais, au-dessus d'une base SQL en mémoire, avec le trajet complet du connecteur Claude. */
import { createHash, generateKeyPairSync } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type { Env } from '../relais/src/common'
import worker from '../relais/src/index'

export const RELAY = 'https://relais.test'
export const SITE = 'https://site.test'
export const CODE = 'code-de-connexion-de-test'
export const CALLBACK = 'https://claude.ai/api/mcp/auth_callback'
export const ROUTINE = 'https://claude.test/fire'

/** Imite l'API D1 de Cloudflare au-dessus du SQLite de Node. */
function fakeD1(): Env['DB'] {
  const sqlite = new DatabaseSync(':memory:')
  for (const file of readdirSync('relais/migrations').sort()) sqlite.exec(readFileSync(`relais/migrations/${file}`, 'utf8'))
  const statement = (sql: string, values: SQLInputValue[]): ReturnType<Env['DB']['prepare']> => ({
    bind: (...next: unknown[]) => statement(sql, next as SQLInputValue[]),
    first: async <T>() => (sqlite.prepare(sql).get(...values) as T | undefined) ?? null,
    all: async <T>() => ({ results: sqlite.prepare(sql).all(...values) as T[] }),
    run: async () => sqlite.prepare(sql).run(...values),
  })
  return {
    prepare: (sql) => statement(sql, []),
    batch: async (statements) => {
      for (const s of statements) await s.run()
    },
  }
}

const vapidKey = JSON.stringify(generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' }))

export const fakeEnv = (): Env => ({
  DB: fakeD1(), ORIGINS: `${SITE},http://localhost:5173`, OAUTH_REDIRECTS: CALLBACK, PAIRING_CODE: CODE, ROUTINE_URL: ROUTINE, ROUTINE_TOKEN: 'jeton-de-reveil', VAPID_KEY: vapidKey,
})

export const VERIFIER = 'v'.repeat(50)
export const authorizeParams = (more: Record<string, string> = {}) =>
  new URLSearchParams({
    response_type: 'code', client_id: 'claude', redirect_uri: CALLBACK, state: 'etat&1', code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(VERIFIER).digest('base64url'), ...more,
  })
export const post = (env: Env, path: string, body: URLSearchParams | string, headers: HeadersInit = {}) =>
  worker.fetch(new Request(RELAY + path, { method: 'POST', body: body.toString(), headers }), env)
export const tokenRequest = (env: Env, params: Record<string, string>) => post(env, '/oauth/token', new URLSearchParams({ client_id: 'claude', ...params }))

/** Code remis à Claude après la saisie du code de connexion par l'étudiant. */
export async function authorizationCode(env: Env): Promise<string> {
  const response = await post(env, '/oauth/authorize', authorizeParams({ code: CODE }))
  return new URL(response.headers.get('Location')!).searchParams.get('code')!
}

export interface Tokens {
  access_token: string
  refresh_token: string
}
export async function signIn(env: Env): Promise<Tokens> {
  const response = await tokenRequest(env, { grant_type: 'authorization_code', code: await authorizationCode(env), code_verifier: VERIFIER, redirect_uri: CALLBACK })
  return (await response.json()) as Tokens
}

/** Appels du connecteur Claude. */
export function claude(env: Env, token: string) {
  let request = 0
  const rpc = async (method: string, params?: object) => {
    const response = await post(env, '/mcp', JSON.stringify({ jsonrpc: '2.0', id: ++request, method, params }), { Authorization: `Bearer ${token}` })
    const text = await response.text()
    return { status: response.status, body: (text ? JSON.parse(text) : {}) as { result?: Record<string, never>; error?: { code: number } } }
  }
  const call = async (name: string, args: object = {}) => {
    const { result } = (await rpc('tools/call', { name, arguments: args })).body as unknown as { result: { content: { type: string; text?: string; data?: string }[]; isError: boolean } }
    const images = result.content.flatMap((c) => (c.type === 'image' ? [c.data!] : []))
    return { text: result.content.find((c) => c.type === 'text')?.text ?? '', image: images[0] ?? null, images, isError: result.isError }
  }
  return { rpc, call }
}
