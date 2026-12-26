/** Trajet complet, de la demande de Claude à la tâche dans Majorant, avec le vrai code du relais et une base SQL. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Env } from '../relais/src/common'
import worker from '../relais/src/index'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { relayDb } from '../src/data/relay-db'
import { unpickExercise } from '../src/data/commands'
import { chapters, exercises, tasks } from '../src/data/repositories'
import { connectRelay, disconnectRelay, markRelaySeen, RelayError, syncRelay } from '../src/relay/relay-service'
import { chapter, exercise, skill, subject } from './factories'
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

const seedCourse = async () => {
  await db.subjects.add(subject({ id: 'p', name: 'Physique' }))
  await db.chapters.bulkAdd([chapter({ id: 'm1', subjectId: 'p', title: 'M1. Cinématique' }), chapter({ id: 'm2', subjectId: 'p', title: 'M2. Dynamique' })])
  await db.skills.add(skill({ id: 'k2', chapterId: 'm2', label: 'Écrire le PFD' }))
  // Même titre dans deux chapitres : le chapitre nommé tranche.
  await db.exercises.bulkAdd(['m1', 'm2'].map((chapterId, i) => exercise({ id: `x${i + 1}`, chapterId, title: 'TD 1, exercice 2', skillIds: [], statement: 'Énoncé du TD.', updatedAt: '2026-01-01T08:00:00.000Z' })))
}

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
  it('met dans la liste un exercice existant ou un nouveau, une seule fois', async () => {
    await connect()
    await seedCourse()
    const picked = async () => (await db.exercises.orderBy('id').toArray()).filter((e) => e.picked && !e.picked.removed).map((e) => e.title)
    const unseen = async () => (await relayDb.link.get('app'))!.unseen
    await tool('mettre_dans_la_liste', { titre: 'td 1, exercice 2', chapitre: 'M2', question: 'q-1', cle: 'q-1-1' })
    await tool('mettre_dans_la_liste', { titre: 'Tir incliné avec frottements', chapitre: 'M2. Dynamique', competence: 'Écrire le PFD', enonce: 'Une bille est lancée. $v_0 = 5$', corrige: 'On projette.', etape: 'intermediaire', minutes: 25, question: 'q-2', cle: 'q-2-1' })
    await tool('mettre_dans_la_liste', { titre: 'Exercice fantôme', chapitre: 'M2', cle: 'q-3-1' })
    await syncRelay()
    expect((await db.exercises.get('x2'))!.picked).toMatchObject({ by: 'claude', question: 'q-1' })
    const added = (await db.exercises.filter((e) => e.title === 'Tir incliné avec frottements').first())!
    // Écrit par Claude : signalé comme tel, relié à la compétence, avec son énoncé et son corrigé.
    expect(added).toMatchObject({ chapterId: 'm2', skillIds: ['k2'], origin: 'genere', documentId: null, stage: 'intermediaire', targetMinutes: 25, statement: 'Une bille est lancée. $v_0 = 5$', solution: 'On projette.', picked: { by: 'claude', question: 'q-2' } })
    expect(await unseen()).toEqual(['TD 1, exercice 2', 'Tir incliné avec frottements', 'rien, exercice introuvable : Exercice fantôme'])

    // Téléphone reconnecté : ce que l'étudiant a retiré ou modifié depuis ne revient pas.
    await unpickExercise((await db.exercises.get('x2'))!)
    await exercises.update(added.id, { statement: 'Mon énoncé.' })
    await relayDb.link.toCollection().modify({ cursor: 0, unseen: [] })
    await syncRelay()
    expect(await picked()).toEqual(['Tir incliné avec frottements'])
    expect((await db.exercises.get(added.id))!.statement).toBe('Mon énoncé.')
    expect(await db.exercises.count()).toBe(3)
  })
  it('retrouve le chapitre et la compétence par la discussion, et ne perd pas un énoncé dont le titre est pris', async () => {
    await connect()
    await seedCourse()
    await relayDb.messages.add({ id: 'q-1', author: 'moi', thread: 'competence:k2', context: '', text: 'Et ensuite ?', subject: null, photos: [], createdAt: '2027-01-05T17:00:00.000Z', status: 'attente', sentAt: null, error: '', unread: false })
    await tool('mettre_dans_la_liste', { titre: 'TD 1, exercice 2', competence: 'Intitulé mal recopié', enonce: 'Avec d’autres données.', corrige: 'Fait.', question: 'q-1', cle: 'q-1-1' })
    await syncRelay()
    expect((await db.exercises.get('x2'))!.picked).toBeUndefined()
    expect(await db.exercises.filter((e) => e.statement === 'Avec d’autres données.').first()).toMatchObject({ title: 'TD 1, exercice 2 (variante)', chapterId: 'm2', skillIds: ['k2'] })
  })
  it('refuse un nouvel exercice sans corrigé ou sans place dans le cours', async () => {
    expect(await tool('mettre_dans_la_liste', { titre: 'Neuf', chapitre: 'M2', enonce: 'Calculer.', cle: 'a' })).toMatchObject({ isError: true, text: expect.stringContaining('sans corrigé') as string })
    expect(await tool('mettre_dans_la_liste', { titre: 'Neuf', enonce: 'Calculer.', corrige: '2', cle: 'b' })).toMatchObject({ isError: true, text: expect.stringContaining('sans chapitre') as string })
  })
  it('met une matière en premier, pour la journée seulement', async () => {
    await connect()
    await seedCourse()
    const focus = async () => (await db.settings.get('app'))?.focus
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2027-01-05T17:00:00Z') })
    agent = claude(env, (await signIn(env)).access_token)
    await tool('matiere_du_jour', { matiere: 'physique', cle: 'a' })
    await syncRelay()
    expect(await focus()).toEqual({ date: '2027-01-05', subjectId: 'p' })
    expect((await relayDb.link.get('app'))!.unseen).toEqual(['Physique en premier aujourd’hui'])
    await tool('matiere_du_jour', { cle: 'b' })
    await syncRelay()
    expect(await focus()).toBeNull()
    // Reçue le lendemain seulement : la journée d'hier est passée.
    await tool('matiere_du_jour', { matiere: 'Physique', cle: 'c' })
    vi.setSystemTime(new Date('2027-01-06T08:00:00Z'))
    await syncRelay()
    expect(await focus()).toBeNull()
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
  expect(list.map((t) => t.name)).toEqual(['creer_tache', 'creer_echeance', 'regler_parcours', 'mettre_dans_la_liste', 'matiere_du_jour', 'remplir_fiche', 'etat_du_relais', 'lire_dossier', 'retenir', 'oublier', 'prochaine_question', 'lire_photo', 'proposer_contenu', 'ecrire_mots', 'ecrire_portrait', 'repondre'])
  expect(list[0]!.inputSchema).toMatchObject({ type: 'object', required: ['titre', 'minutes', 'cle'] })
  expect((await rpc('inconnue')).body.error?.code).toBe(-32601)
  expect((await rpc('tools/call', { name: 'constructor' })).body.error?.code).toBe(-32602)
})
