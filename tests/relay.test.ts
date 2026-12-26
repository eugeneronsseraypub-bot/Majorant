/** Trajet complet, de la demande de Claude à la tâche dans Majorant, avec le vrai code du relais et une base SQL. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Env } from '../relais/src/common'
import worker from '../relais/src/index'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { relayDb } from '../src/data/relay-db'
import { chapters, tasks } from '../src/data/repositories'
import { connectRelay, disconnectRelay, markRelaySeen, RelayError, syncRelay } from '../src/relay/relay-service'
import { chapter, subject } from './factories'
import { claude, CODE, fakeEnv, RELAY, signIn, SITE } from './fake-relay'

let env: Env
let online: boolean
let agent: ReturnType<typeof claude>

beforeEach(async () => {
  await deleteAllData()
  await disconnectRelay()
  online = true
  env = fakeEnv()
  agent = claude(env, (await signIn(env)).access_token)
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

const rpc = (method: string, params?: object) => agent.rpc(method, params)
const tool = (name: string, args: object) => agent.call(name, args)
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
      agent = claude(env, (await signIn(env)).access_token)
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
  it('règle le point de départ d’une matière, sans écraser un choix fait depuis', async () => {
    await connect()
    await db.subjects.add(subject({ id: 'p', name: 'Physique' }))
    await db.chapters.bulkAdd(['M1. Cinématique', 'M2. Dynamique', 'M3. Énergie', 'M4. Moment'].map((title, i) => chapter({ id: `p${i}`, subjectId: 'p', title, order: i, status: 'a_venir' })))
    const statuses = async () => (await db.chapters.orderBy('id').toArray()).map((c) => c.status)
    const unseen = async () => (await relayDb.link.get('app'))!.unseen
    await tool('regler_parcours', { matiere: 'physique', premier_a_apprendre: 'M2', dernier_vu: 'M3. énergie', cle: 'p-1' })
    await syncRelay()
    expect(await statuses()).toEqual(['connu', 'en_cours', 'en_cours', 'a_venir'])
    expect(await unseen()).toEqual(['Physique, tu apprends à partir de M2. Dynamique'])
    // Téléphone reconnecté : l'ancienne demande revient, le choix fait depuis reste.
    await chapters.update('p1', { status: 'termine' })
    await relayDb.link.toCollection().modify({ cursor: 0, unseen: [] })
    await syncRelay()
    expect(await statuses()).toEqual(['connu', 'termine', 'en_cours', 'a_venir'])
    expect(await unseen()).toEqual([])
  })
  it('dit quand une matière ou un chapitre du parcours est introuvable, sans rien changer', async () => {
    await connect()
    await db.subjects.add(subject({ id: 'p', name: 'Physique' }))
    await db.chapters.bulkAdd([chapter({ id: 'a', subjectId: 'p', title: 'Thermo 1', status: 'a_venir' }), chapter({ id: 'b', subjectId: 'p', title: 'Thermo 2', status: 'a_venir' })])
    await tool('regler_parcours', { matiere: 'Physique', premier_a_apprendre: 'Thermo', cle: 'x-1' })
    await tool('regler_parcours', { matiere: 'Latin', cle: 'x-2' })
    await syncRelay()
    expect((await db.chapters.toArray()).every((c) => c.status === 'a_venir')).toBe(true)
    expect((await relayDb.link.get('app'))!.unseen).toEqual(['rien, chapitre introuvable en Physique : Thermo', 'rien, matière introuvable : Latin'])
  })
  it('refuse une demande invalide sans rien ajouter', async () => {
    for (const bad of [{ minutes: 0 }, { minutes: 1000 }, { type: 'sieste' }, { pour_le: '2027-02-31' }, { pour_le: 'demain' }, { titre: ' ' }]) {
      expect((await create('a', bad)).isError).toBe(true)
    }
    expect(await receivedBy()).toEqual([])
  })
  it('limite le nombre de tâches par jour', async () => {
    for (let i = 0; i < 80; i++) expect((await create(`${i}`)).isError).toBe(false)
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
  it('reste fermé si aucun code n’est réglé', async () => {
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
  expect(list.map((t) => t.name)).toEqual(['creer_tache', 'creer_echeance', 'regler_parcours', 'etat_du_relais', 'lire_dossier', 'retenir', 'oublier', 'prochaine_question', 'lire_photo', 'proposer_contenu', 'ecrire_mots', 'ecrire_portrait', 'repondre'])
  expect(list[0]!.inputSchema).toMatchObject({ type: 'object', required: ['titre', 'minutes', 'cle'] })
  expect((await rpc('inconnue')).body.error?.code).toBe(-32601)
  expect((await rpc('tools/call', { name: 'constructor' })).body.error?.code).toBe(-32602)
})
