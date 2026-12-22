/**
 * Connexion du connecteur Claude (OAuth 2.1, PKCE obligatoire).
 *
 * Un seul étudiant, un seul client possible : le retour n'est accepté que vers les adresses de
 * Claude listées dans OAUTH_REDIRECTS. L'accès s'obtient avec le code de connexion de Majorant.
 */
import { HttpError, parseJson, readText, same, sha256, toHex, type Env } from './common'

const CLIENT_ID = 'claude'
const CODE_SECONDS = 5 * 60
const ACCESS_SECONDS = 60 * 60
const REFRESH_SECONDS = 180 * 24 * 60 * 60
/** Un ancien jeton de renouvellement sert encore un peu, si la réponse s'est perdue en route. */
const REFRESH_GRACE_SECONDS = 10 * 60
const MAX_BODY = 10_000

const now = () => Math.floor(Date.now() / 1000)
const base64url = (data: Uint8Array) => btoa(String.fromCharCode(...data)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
const newToken = () => base64url(crypto.getRandomValues(new Uint8Array(32)))
const fingerprint = async (token: string) => toHex(await sha256(token))
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const failure = (error: string, status = 400) => json({ error }, status)

/** Répond aux adresses OAuth, ou renvoie null si ce n'en est pas une. */
export async function oauth(request: Request, url: URL, env: Env): Promise<Response | null> {
  switch (`${request.method} ${url.pathname}`) {
    case 'GET /.well-known/oauth-protected-resource':
    case 'GET /.well-known/oauth-protected-resource/mcp':
      return json({ resource: `${url.origin}/mcp`, authorization_servers: [url.origin], bearer_methods_supported: ['header'] })
    case 'GET /.well-known/oauth-authorization-server':
      return json({
        issuer: url.origin,
        authorization_endpoint: `${url.origin}/oauth/authorize`,
        token_endpoint: `${url.origin}/oauth/token`,
        registration_endpoint: `${url.origin}/oauth/register`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
        authorization_response_iss_parameter_supported: true,
      })
    case 'POST /oauth/register':
      return register(request, env)
    case 'GET /oauth/authorize':
      return page(checkRequest(url.searchParams, env))
    case 'POST /oauth/authorize':
      return authorize(request, url, env)
    case 'POST /oauth/token':
      return token(request, env)
    default:
      return null
  }
}

const allowedRedirect = (uri: unknown, env: Env) => typeof uri === 'string' && env.OAUTH_REDIRECTS.split(',').includes(uri)

/** N'enregistre rien : le client est toujours Claude, reconnu à son adresse de retour. */
async function register(request: Request, env: Env): Promise<Response> {
  const body = parseJson(await readText(request, MAX_BODY)) as { redirect_uris?: unknown } | null
  const uris = body?.redirect_uris
  if (!Array.isArray(uris) || uris.length === 0 || !uris.every((uri) => allowedRedirect(uri, env))) return failure('invalid_redirect_uri')
  return json({ client_id: CLIENT_ID, redirect_uris: uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }, 201)
}

interface AuthorizationRequest {
  redirect: string
  state: string
  challenge: string
}

/** Jamais de renvoi vers une adresse inconnue : toute anomalie s'arrête ici. */
function checkRequest(params: URLSearchParams, env: Env): AuthorizationRequest {
  const redirect = params.get('redirect_uri') ?? ''
  const challenge = params.get('code_challenge') ?? ''
  const valid =
    params.get('response_type') === 'code' &&
    params.get('client_id') === CLIENT_ID &&
    allowedRedirect(redirect, env) &&
    params.get('code_challenge_method') === 'S256' &&
    /^[\w-]{43}$/.test(challenge)
  if (!valid) throw new HttpError(400, 'Demande de connexion invalide.')
  return { redirect, state: params.get('state') ?? '', challenge }
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function page({ redirect, state, challenge }: AuthorizationRequest, error = ''): Response {
  const hidden = Object.entries({ response_type: 'code', client_id: CLIENT_ID, code_challenge_method: 'S256', redirect_uri: redirect, state, code_challenge: challenge })
    .map(([name, value]) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`)
    .join('')
  const html = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Majorant</title>
<style>:root{color-scheme:light dark}body{font:16px/1.5 system-ui,sans-serif;max-width:26rem;margin:12vh auto;padding:0 1rem}input,button{font:inherit;box-sizing:border-box;width:100%;min-height:44px;padding:.5rem .75rem;border-radius:.75rem;border:1px solid #8888}button{margin-top:.75rem;background:#a83a13;color:#fff;border:0;font-weight:600}.e{color:light-dark(#a81f4e,#ff8fb0)}</style>
<h1>Majorant</h1><p>Autoriser Claude à lire tes questions et tes photos, à y répondre et à ajouter des tâches.</p>${error && `<p class="e" role="alert">${error}</p>`}
<form method="post">${hidden}<label>Code de connexion<input name="code" type="password" autocomplete="off" required autofocus></label><button>Autoriser</button></form></html>`
  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${new URL(redirect).origin}; frame-ancestors 'none'; base-uri 'none'`,
    'Referrer-Policy': 'no-referrer',
  }
  return new Response(html, { status: error ? 403 : 200, headers })
}

async function authorize(request: Request, url: URL, env: Env): Promise<Response> {
  const form = new URLSearchParams(await readText(request, MAX_BODY))
  const asked = checkRequest(form, env)
  // Accepte le code seul ou l'adresse entière copiée depuis le fichier de connexion.
  const given = (form.get('code') ?? '').trim().split('#').at(-1)!
  if (!(await same(given, env.PAIRING_CODE))) return page(asked, 'Code incorrect.')
  const target = new URL(asked.redirect)
  target.searchParams.set('code', await store(env, 'code', CODE_SECONDS, asked.challenge, asked.redirect))
  if (asked.state) target.searchParams.set('state', asked.state)
  target.searchParams.set('iss', url.origin)
  return new Response(null, { status: 303, headers: { Location: target.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } })
}

async function store(env: Env, type: 'code' | 'acces' | 'renouvellement', seconds: number, challenge: string | null = null, redirect: string | null = null): Promise<string> {
  const value = newToken()
  await env.DB.prepare('INSERT INTO jetons (empreinte, type, defi, retour, expire_le) VALUES (?, ?, ?, ?, ?)')
    .bind(await fingerprint(value), type, challenge, redirect, now() + seconds)
    .run()
  return value
}

async function token(request: Request, env: Env): Promise<Response> {
  const form = new URLSearchParams(await readText(request, MAX_BODY))
  if (form.get('client_id') !== CLIENT_ID) return failure('invalid_client', 401)
  if (form.get('grant_type') === 'authorization_code') {
    // Effacé à la lecture : un code ne sert qu'une fois, même si l'échange échoue ensuite.
    const row = await env.DB.prepare("DELETE FROM jetons WHERE empreinte = ? AND type = 'code' RETURNING defi, retour, expire_le")
      .bind(await fingerprint(form.get('code') ?? ''))
      .first<{ defi: string; retour: string; expire_le: number }>()
    const proof = base64url(await sha256(form.get('code_verifier') ?? ''))
    if (!row || row.expire_le < now() || row.defi !== proof || row.retour !== form.get('redirect_uri')) return failure('invalid_grant')
    return issue(env)
  }
  if (form.get('grant_type') === 'refresh_token') {
    const row = await env.DB.prepare("UPDATE jetons SET expire_le = MIN(expire_le, ?) WHERE empreinte = ? AND type = 'renouvellement' AND expire_le >= ? RETURNING empreinte")
      .bind(now() + REFRESH_GRACE_SECONDS, await fingerprint(form.get('refresh_token') ?? ''), now())
      .first()
    return row ? issue(env) : failure('invalid_grant')
  }
  return failure('unsupported_grant_type')
}

async function issue(env: Env): Promise<Response> {
  return json({
    access_token: await store(env, 'acces', ACCESS_SECONDS),
    token_type: 'Bearer',
    expires_in: ACCESS_SECONDS,
    refresh_token: await store(env, 'renouvellement', REFRESH_SECONDS),
  })
}

/** null si l'accès est valide, sinon la réponse qui indique à Claude où se connecter. */
export async function refuseMcp(request: Request, url: URL, env: Env): Promise<Response | null> {
  const given = /^Bearer (.+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1]
  if (given) {
    const row = await env.DB.prepare("SELECT 1 AS ok FROM jetons WHERE empreinte = ? AND type = 'acces' AND expire_le >= ?").bind(await fingerprint(given), now()).first()
    if (row) return null
  }
  const challenge = `Bearer resource_metadata="${url.origin}/.well-known/oauth-protected-resource"${given ? ', error="invalid_token"' : ''}`
  return new Response(null, { status: 401, headers: { 'WWW-Authenticate': challenge } })
}

export const purgeTokens = (env: Env) => env.DB.prepare('DELETE FROM jetons WHERE expire_le < ?').bind(now()).run()
