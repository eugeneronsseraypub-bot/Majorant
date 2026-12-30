/** Jarvis : dossier envoyé par l'application, souvenirs écrits par Claude. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Env } from '../relais/src/common'
import worker from '../relais/src/index'
import { deleteAllData } from '../src/backup/backup-service'
import { relayDb } from '../src/data/relay-db'
import { morningTitle } from '../src/planning/cheer'
import { coachMessages } from '../src/planning/coach'
import { buildDossier } from '../src/planning/dossier'
import { clearChat } from '../src/relay/chat-service'
import { forgetMemory, loadMemories, syncDossier } from '../src/relay/dossier-service'
import { connectRelay, disconnectRelay } from '../src/relay/relay-service'
import { attempt, chapter, deadline, errorEntry, skill, slot, subject, task, workspace } from './factories'
import { claude, CODE, fakeEnv, RELAY, ROUTINE, signIn, SITE } from './fake-relay'

let env: Env
beforeEach(async () => {
  await deleteAllData()
  await disconnectRelay()
  await clearChat()
  env = fakeEnv()
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === ROUTINE) return new Response('{}')
    const headers = new Headers(init?.headers)
    headers.set('Origin', SITE)
    return worker.fetch(new Request(url, { ...init, headers }), env)
  })
  await connectRelay(`${RELAY}#${CODE}`, 'iPhone')
})
afterEach(() => vi.unstubAllGlobals())

const today = '2027-01-05'
const now = new Date(2027, 0, 5, 19, 0)
const ws = () =>
  workspace({
    subjects: [subject({ id: 'm', name: 'Mathématiques' })],
    chapters: [chapter({ id: 'c', subjectId: 'm', title: '11. Limite et continuité', status: 'en_cours' }), chapter({ id: 'x', subjectId: 'm', title: '13. Polynômes', status: 'a_venir' })],
    skills: [skill({ id: 's', chapterId: 'c', label: 'Prolonger par continuité' })],
    attempts: [attempt({ chapterId: 'c', targetType: 'exercice', label: 'TD 11, exercice 2', skillIds: ['s'], stage: 'application', result: 'reussi', autonomy: 'seul', date: '2027-01-04' })],
    errors: [errorEntry({ chapterId: 'c', category: 'calcul', description: 'Oubli du signe en développant', skillIds: ['s'] })],
    deadlines: [deadline({ title: 'DS 5', kind: 'ds', subjectId: 'm', date: '2027-01-09', chapterIds: ['c'] }), deadline({ title: 'Trop loin', date: '2027-03-01' })],
    tasks: [task({ title: 'DM 6', completedAt: null }), task({ title: 'Fini', completedAt: '2027-01-04T18:00:00.000Z' })],
  })

it('résume ce qui est noté, sans rien inventer', () => {
  const d = buildDossier(ws(), now, today)
  expect(d.note).toMatch(/l’absence de données ne prouve pas l’absence de travail/)
  expect(d.chapitres.map((c) => c.titre)).toEqual(['11. Limite et continuité'])
  expect(d.chapitres[0]!.competences[0]).toMatchObject({ quoi: 'Prolonger par continuité', essais: 1 })
  expect(d.essais_recents[0]).toMatchObject({ quoi: 'TD 11, exercice 2', resultat: 'reussi', autonomie: 'seul' })
  expect(d.erreurs_en_cours[0]).toMatchObject({ quoi: 'Oubli du signe en développant', type: expect.any(String) })
  expect(d.echeances.map((e) => e.quoi)).toEqual(['DS 5'])
  expect(d.echeances[0]!.chapitres).toEqual(['11. Limite et continuité'])
  expect(d.taches_ouvertes.map((t) => t.quoi)).toEqual(['DM 6'])
  expect(JSON.stringify(d)).not.toMatch(/pdf|sha256/i)
})

it('dit d’où l’étudiant part, sans faire passer un chapitre connu pour du travail à faire', () => {
  const base = ws()
  const known = chapter({ id: 'v', subjectId: 'm', title: '2. Ensembles', order: 0, status: 'connu' })
  const d = buildDossier({ ...base, chapters: [known, ...base.chapters], skills: [...base.skills, skill({ id: 'v1', chapterId: 'v' }), skill({ id: 'v2', chapterId: 'v' })], attempts: [...base.attempts, attempt({ chapterId: 'v', skillIds: ['v1'], date: '2027-01-02' })] }, now, today)
  expect(d.parcours.matieres).toEqual([{ matiere: 'Mathématiques', connus: ['2. Ensembles'], au_programme: ['11. Limite et continuité'], ensuite: [], pas_encore_commences: ['13. Polynômes'] }])
  expect(d.parcours.note).toMatch(/pas prouvé/)
  // Deux compétences, une seule testée : elle seule compte.
  expect(d.chapitres[0]).toMatchObject({ statut: 'Connu', maitrise_pct: 50, competences: [{ essais: 1 }] })
})

it('donne aux widgets les jours notés, la série, le record et la maîtrise en nombre', () => {
  const w = { ...ws(), attempts: [...ws().attempts, attempt({ chapterId: 'c', skillIds: ['s'], date: '2027-01-05' }), attempt({ chapterId: 'c', skillIds: ['s'], date: '2026-09-01' })] }
  const d = buildDossier(w, now, today)
  // Le 4 (essai), le 4 (tâche finie), le 5 ; septembre est trop ancien pour la grille mais compte pour le record.
  expect(d.regularite).toEqual({ jours_notes: ['2027-01-04', '2027-01-05'], serie: 2, record: 2 })
  expect(d.chapitres[0]).toMatchObject({ maitrise_pct: expect.any(Number) as number, competences_maitrisees: 0 })
  expect(buildDossier(workspace(), now, today).regularite).toEqual({ jours_notes: [], serie: 0, record: 0 })
})

it('confie le dossier au relais, une fois par changement, et Claude le lit avec ses souvenirs', async () => {
  const c = claude(env, (await signIn(env)).access_token)
  expect(JSON.parse((await c.call('lire_dossier')).text)).toMatchObject({ dossier: null, note: expect.stringMatching(/aucun dossier/) })

  expect(await syncDossier(ws(), now, today)).toBe(true)
  expect(await syncDossier(ws(), now, today)).toBe(false)
  const read = JSON.parse((await c.call('lire_dossier')).text) as { dossier: { echeances: { quoi: string }[] }; souvenirs: unknown[] }
  expect(read.dossier.echeances[0]!.quoi).toBe('DS 5')
  // Version qui tourne vraiment sur l'appareil.
  expect(read.dossier).toMatchObject({ version_de_l_application: expect.stringMatching(/^(locale|[0-9a-f]{7})$/) })
  expect(read.souvenirs).toEqual([])

  expect((await c.call('retenir', { sujet: 'objectif', texte: 'Vise une école du top 10 en fin de spé.' })).isError).toBe(false)
  expect((await c.call('retenir', { sujet: 'note', texte: 'x' })).isError).toBe(true)
  const [memory] = await loadMemories()
  expect(memory).toMatchObject({ subject: 'objectif', text: 'Vise une école du top 10 en fin de spé.' })
  await c.call('retenir', { id: memory!.id, sujet: 'objectif', texte: 'Vise une école du top 5.' })
  expect((await loadMemories()).map((m) => m.text)).toEqual(['Vise une école du top 5.'])

  // L'étudiant efface : Claude ne le voit plus.
  await forgetMemory(memory!.id)
  expect(await loadMemories()).toEqual([])
  expect(JSON.parse((await c.call('lire_dossier')).text).souvenirs).toEqual([])
  expect((await c.call('retenir', { id: memory!.id, sujet: 'objectif', texte: 'Revenant' })).isError).toBe(true)
})

it('refuse un dossier non signé et n’envoie rien sans relais', async () => {
  const response = await worker.fetch(new Request(`${RELAY}/dossier`, { method: 'POST', body: '{}', headers: { Origin: SITE } }), env)
  expect(response.status).toBe(401)
  await disconnectRelay()
  expect(await relayDb.link.get('app')).toBeUndefined()
  expect(await syncDossier(ws(), now, today)).toBe(false)
})

it('présente la journée le matin, et rien quand les messages sont coupés', () => {
  const w = { ...ws(), slots: [slot({ weekday: 3, start: '08:00', end: '10:00', kind: 'cours' }), slot({ weekday: 3, start: '14:00', end: '17:00', kind: 'td' })] }
  const messages = coachMessages(w, now, '20:00', { morning: '07:00', nudge: true, review: '22:30' })
  const morning = messages.find((m) => m.date === '2027-01-06' && m.time === '07:00')
  expect(morning).toMatchObject({ title: morningTitle('2027-01-06', 'normal'), text: expect.stringContaining('Cours de 08:00 à 17:00.') as string })
  expect(morning!.text).toContain('Pour « DS 5 », samedi 9 janvier, dans 3 jours.')
  // Le matin d'aujourd'hui est passé : il ne part pas en retard.
  expect(messages.some((m) => m.date === today && m.time === '07:00')).toBe(false)
  expect(coachMessages(w, now, '20:00', { morning: null, nudge: false, visits: false, review: null })).toEqual([])
})
