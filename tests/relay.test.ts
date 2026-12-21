/** Trajet complet, de la demande de Claude à la tâche dans Majorant, avec le vrai code du relais et une base SQL. */
import { readFileSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import worker, { type Env } from '../relais/src/index'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { relayDb } from '../src/data/relay-db'
import { tasks } from '../src/data/repositories'
import { connectRelay, disconnectRelay, markRelaySeen, RelayError, syncRelay } from '../src/relay/relay-service'

const RELAY = 'https://relais.test'
const SITE = 'https://site.test'
const SECRET = 's'.repeat(40)
const CODE = 'code-de-connexion-de-test'

let env: Env
let online: boolean
/** Imite l'API D1 de Cloudflare au-dessus du SQLite de Node. */
function fakeD1(): Env['DB'] {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec(readFileSync('relais/migrations/0001_debut.sql', 'utf8'))
  const statement = (sql: string, values: SQLInputValue[]): ReturnType<Env['DB']['prepare']> => ({
    bind: (...next) => statement(sql, next as SQLInputValue[]),
    first: async <T>() => (sqlite.prepare(sql).get(...values) as T | undefined) ?? null,
    all: async <T>() => ({ results: sqlite.prepare(sql).all(...values) as T[] }),
    run: async () => sqlite.prepare(sql).run(...values),
  })
  return { prepare: (sql) => statement(sql, []) }
}

beforeEach(async () => {
  await deleteAllData()
  await disconnectRelay()
  online = true
  env = { DB: fakeD1(), ORIGINS: `${SITE},http://localhost:5173`, MCP_SECRET: SECRET, PAIRING_CODE: CODE }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!online) throw new TypeError('réseau coupé')
    const headers = new Headers(init?.headers)
    headers.set('Origin', SITE)
    return worker.fetch(new Request(url, { ...init, headers }), env)
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

let request = 0
async function rpc(method: string, params?: object, secret = SECRET) {
  const response = await worker.fetch(new Request(`${RELAY}/mcp/${secret}`, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: ++request, method, params }) }), env)
  return { status: response.status, body: (await response.json()) as { result?: Record<string, never>; error?: { code: number } } }
}
async function tool(name: string, args: object): Promise<{ text: string; isError: boolean }> {
  const { result } = (await rpc('tools/call', { name, arguments: args })).body as unknown as { result: { content: { text: string }[]; isError: boolean } }
  return { text: result.content[0]!.text, isError: result.isError }
}
const create = (cle: string, more: object = {}) => tool('creer_tache', { titre: `Tâche ${cle}`, minutes: 30, cle, ...more })
const connect = (name = 'iPhone') => connectRelay(`${RELAY}#${CODE}`, name)
const receivedBy = async () => (JSON.parse((await tool('etat_du_relais', {})).text) as { taches: { titre: string; recue_par: string[] }[] }).taches.map((t) => [t.titre, t.recue_par])

describe('de Claude à Majorant', () => {
  it('fait apparaître la tâche demandée, avec ses détails, et confirme la réception', async () => {
    await connect()
    await create('a', { titre: 'TD 8, exercices 3 et 4', type: 'td', minutes: 45, priorite: 'haute', a_faire_le: '2027-01-04', notes: 'Commence par le 3.' })
    expect(await receivedBy()).toEqual([['TD 8, exercices 3 et 4', []]])
    await syncRelay()
    expect(await db.tasks.toArray()).toMatchObject([
      { title: 'TD 8, exercices 3 et 4', kind: 'td', estimatedMinutes: 45, priority: 'haute', plannedFor: '2027-01-04', dueDate: null, status: 'a_faire', notes: 'Ajoutée par Claude. Commence par le 3.' },
    ])
    expect(await receivedBy()).toEqual([['TD 8, exercices 3 et 4', ['iPhone']]])
    expect((await relayDb.link.get('app'))!.unseen).toEqual(['TD 8, exercices 3 et 4'])
    await markRelaySeen()
    expect((await relayDb.link.get('app'))!.unseen).toEqual([])
  })
  it('ne crée qu’une tâche pour une demande répétée, et ne la remet pas après modification ou suppression', async () => {
    await connect()
    await create('a')
    expect((await create('a')).text).toContain('Déjà enregistrée')
    await create('b')
    await Promise.all([syncRelay(), syncRelay()])
    const [first, second] = await db.tasks.toArray()
    expect(await db.tasks.count()).toBe(2)
    await tasks.update(first!.id, { title: 'Modifiée par moi' })
    await db.tasks.delete(second!.id)
    // Même si la position est perdue, une tâche modifiée n'est pas réécrite.
    await syncRelay()
    expect((await db.tasks.toArray()).map((t) => t.title)).toEqual(['Modifiée par moi'])
    await relayDb.link.toCollection().modify({ cursor: 0 })
    await syncRelay()
    expect((await db.tasks.get(first!.id))!.title).toBe('Modifiée par moi')
  })
  it('garde tout pour plus tard sans réseau, et reçoit plusieurs pages', async () => {
    await connect()
    online = false
    await expect(syncRelay()).rejects.toThrow('Relais injoignable')
    expect(await db.tasks.count()).toBe(0)
    for (let day = 0; day < 4; day++) {
      vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2027-01-04T10:00:00Z') + day * 86_400_000 })
      for (let i = 0; i < 20; i++) await create(`${day}-${i}`)
    }
    online = true
    await syncRelay()
    expect(await db.tasks.count()).toBe(80)
  })
  it('sert plusieurs appareils indépendamment', async () => {
    await connect('iPhone')
    await create('a')
    await syncRelay()
    await connect('Ordinateur')
    await create('b')
    await syncRelay()
    expect(await receivedBy()).toEqual([['Tâche b', ['Ordinateur']], ['Tâche a', ['iPhone', 'Ordinateur']]])
  })
  it('refuse une demande invalide sans rien ajouter', async () => {
    for (const bad of [{ minutes: 0 }, { minutes: 1000 }, { type: 'sieste' }, { pour_le: '2027-02-31' }, { pour_le: 'demain' }, { titre: ' ' }]) {
      expect((await create('a', bad)).isError).toBe(true)
    }
    expect(await receivedBy()).toEqual([])
  })
  it('limite le nombre de tâches par jour', async () => {
    for (let i = 0; i < 30; i++) expect((await create(`${i}`)).isError).toBe(false)
    expect(await create('de trop')).toMatchObject({ isError: true, text: expect.stringContaining('Limite') as string })
    expect((await create('3')).text).toContain('Déjà enregistrée')
  })
})

describe('accès', () => {
  const link = async () => (await relayDb.link.get('app'))!
  it('refuse un mauvais code, un code incomplet et une adresse non chiffrée', async () => {
    await expect(connectRelay(`${RELAY}#mauvais`, 'iPhone')).rejects.toThrow('Code de connexion incorrect')
    for (const code of [RELAY, 'bonjour', `http://relais.test#${CODE}`]) await expect(connectRelay(code, 'iPhone')).rejects.toBeInstanceOf(RelayError)
    expect(await relayDb.link.count()).toBe(0)
  })
  it('limite le nombre d’appareils', async () => {
    for (let i = 0; i < 5; i++) await connect(`${i}`)
    await expect(connect('6')).rejects.toThrow('Déjà 5 appareils')
  })
  it('garde une clé impossible à extraire et refuse celle d’un autre', async () => {
    await connect()
    await create('a')
    const { privateKey } = await link()
    await expect(crypto.subtle.exportKey('jwk', privateKey)).rejects.toThrow()
    const other = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
    await relayDb.link.toCollection().modify({ privateKey: other.privateKey })
    await expect(syncRelay()).rejects.toThrow('Appareil non reconnu')
    expect(await db.tasks.count()).toBe(0)
  })
  it('refuse une requête sans signature, détournée ou trop ancienne', async () => {
    await connect()
    const { deviceId } = await link()
    const get = (path: string, headers: HeadersInit = {}) => worker.fetch(new Request(RELAY + path, { headers }), env)
    expect((await get('/actions?apres=0')).status).toBe(401)
    expect((await get('/actions?apres=0', { 'x-appareil': deviceId, 'x-date': new Date().toISOString(), 'x-signature': 'ab' })).status).toBe(401)
    const seen: Headers[] = []
    const through = globalThis.fetch
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      seen.push(new Headers(init?.headers))
      return through(url, init)
    })
    await syncRelay()
    expect((await get('/actions?apres=0', seen[0])).status).toBe(200)
    expect((await get('/actions?apres=7', seen[0])).status).toBe(401)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 6 * 60_000 })
    expect((await get('/actions?apres=0', seen[0])).status).toBe(401)
  })
  it('cache le connecteur sans le bon secret, et reste fermé si aucun secret n’est réglé', async () => {
    expect((await rpc('tools/list', undefined, 'faux')).status).toBe(404)
    env.MCP_SECRET = ''
    expect((await rpc('tools/list', undefined, '')).status).toBe(404)
    env.PAIRING_CODE = ''
    await expect(connect()).rejects.toBeInstanceOf(RelayError)
  })
  it('n’autorise que les sites prévus', async () => {
    const preflight = async (origin: string) => (await worker.fetch(new Request(`${RELAY}/actions`, { method: 'OPTIONS', headers: { Origin: origin } }), env)).headers.get('Access-Control-Allow-Origin')
    expect(await preflight(SITE)).toBe(SITE)
    expect(await preflight('https://ailleurs.test')).toBeNull()
  })
})

it('parle le protocole attendu par Claude', async () => {
  expect((await rpc('initialize', { protocolVersion: '2025-06-18' })).body.result).toMatchObject({ protocolVersion: '2025-06-18', serverInfo: { name: 'majorant' } })
  const { tools: list } = (await rpc('tools/list')).body.result as unknown as { tools: { name: string; inputSchema: { type: string; required?: string[] } }[] }
  expect(list.map((t) => t.name)).toEqual(['creer_tache', 'etat_du_relais'])
  expect(list[0]!.inputSchema).toMatchObject({ type: 'object', required: ['titre', 'minutes', 'cle'] })
  expect((await rpc('inconnue')).body.error?.code).toBe(-32601)
  expect((await rpc('tools/call', { name: 'constructor' })).body.error?.code).toBe(-32602)
})
