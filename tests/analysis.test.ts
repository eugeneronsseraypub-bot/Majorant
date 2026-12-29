/** Analyse d'un cours, conversations par tâche et échéances : du geste de l'étudiant au programme du soir. */
import { contentOrigin } from '../src/domain/labels'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Env } from '../relais/src/common'
import worker from '../relais/src/index'
import { deleteAllData } from '../src/backup/backup-service'
import { addPcsiSubjects } from '../src/data/commands'
import { db } from '../src/data/db'
import { relayDb } from '../src/data/relay-db'
import { chapters, loadWorkspace, skills, tasks } from '../src/data/repositories'
import type { RelayProposal } from '../src/domain/relay'
import type { Workspace } from '../src/domain/schema'
import { addProposal } from '../src/pedagogy/proposal-service'
import { chapterPaces, trainingOf } from '../src/planning/training'
import { analysisContext, suggestedPages } from '../src/relay/analysis-service'
import { clearChat, deliver, LATE_AFTER_MS, LATE_ANALYSIS_MS, needsRetry, receiveAnswers, sendQuestion } from '../src/relay/chat-service'
import { connectRelay, disconnectRelay, syncRelay } from '../src/relay/relay-service'
import { chapterThread, describeThread, exerciseThread, threadOf } from '../src/relay/threads'
import { chapter, deadline, document, errorEntry, exercise, knowledge, skill, subject, task, workspace } from './factories'
import { claude, CODE, fakeEnv, RELAY, ROUTINE, signIn, SITE } from './fake-relay'

const PHOTO = '/9j/4AAQSkZJRg=='
const today = '2027-01-05'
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
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const agent = async () => claude(env, (await signIn(env)).access_token)
type Agent = Awaited<ReturnType<typeof agent>>
const next = async (c: Agent) => JSON.parse((await c.call('prochaine_question')).text) as { id: string; type: string; sujet: string; photos_a_lire: number; echanges_precedents: { question: string }[] }
const later = (ms: number) => vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + ms })
const newChapter = (title = 'Suites', status: 'a_venir' | 'en_cours' = 'a_venir') =>
  chapters.create({ subjectId: 's', title, order: 1, status, notes: '', reviewStage: 0, nextReviewOn: null })

describe('analyse d’un cours', () => {
  const sources = [{ documentId: 'doc', name: 'Cours Suites', page: 3 }, { documentId: null, name: 'Photo 1', page: null }]
  const ask = (chapterId: string) =>
    sendQuestion({ text: 'Relève', photos: [PHOTO, PHOTO], subject: null, thread: { id: chapterThread(chapterId), title: 'Suites', context: 'Chapitre : Suites' }, analysis: { chapterId, sources } })
  const course = { cle: 'c1', nature: 'theoreme', titre: 'Limite monotone', contenu: 'Toute suite réelle croissante majorée converge.', page: 1 }
  const skillInput = { cle: 'k1', intitule: 'Montrer qu’une suite converge', cours: ['c1', 'inconnu'] }

  it('transmet ce que Claude n’a pas su lire et la place des schémas', async () => {
    const owner = await newChapter()
    await db.documents.add(document({ id: 'doc' }))
    await ask(owner.id)
    const c = await agent()
    const { id } = await next(c)
    await c.call('proposer_contenu', { id, lot: 1, cours: [
      { ...course, manuscrit: true, doutes: ['Ligne 2 : lu $n+1$, peut-être $n-1$'], schemas: [{ page: 1, haut: 30, bas: 55 }, { page: 1, haut: 80, bas: 20 }] },
      { ...course, cle: 'c2', titre: 'Page imprimée' },
    ] })
    await c.call('repondre', { id, texte: 'Un doute à lever.' })
    await receiveAnswers()
    const [first, second] = (await relayDb.messages.toArray()).find((m) => m.proposal)!.proposal!.knowledge
    expect(first).toMatchObject({ handwritten: true, doubts: ['Ligne 2 : lu $n+1$, peut-être $n-1$'], figures: [{ page: 1, top: 25, bottom: 60 }, { page: 1, top: 0, bottom: 100 }] })
    expect(second).not.toHaveProperty('doubts')
  })
  const work = (titre: string, etape: string, page: number | null) => ({ titre, etape, competences: ['k1'], enonce: `Étudier $u_n$ (${titre}).`, corrige: 'Croissante et majorée.', minutes: 15, page })

  it('va des pages au programme du soir', async () => {
    const owner = await newChapter()
    await db.documents.add(document({ id: 'doc' }))
    await ask(owner.id)
    const c = await agent()
    const asked = await next(c)
    expect(asked).toMatchObject({ type: 'analyse', photos_jointes: 2, sujet: 'Chapitre : Suites' })

    const first = await c.call('proposer_contenu', { id: asked.id, lot: 1, cours: [course], competences: [skillInput], exercices: [work('TD 8, exercice 1', 'application', 2)] })
    expect(first.text).toContain('1 compétences, 1 exercices')
    expect(first.text).toContain('moins de 2 exercices : k1 (1)')
    const second = await c.call('proposer_contenu', { id: asked.id, lot: 2, exercices: [work('Suite récurrente', 'intermediaire', null)] })
    expect(second.text).toContain('Chaque compétence a au moins 2 exercices')
    // Un lot renvoyé après une coupure ne s'ajoute pas deux fois.
    await c.call('proposer_contenu', { id: asked.id, lot: 2, exercices: [work('Suite récurrente', 'intermediaire', null)] })
    await c.call('repondre', { id: asked.id, texte: 'J’ai relevé une compétence.' })
    expect((await c.call('proposer_contenu', { id: asked.id, lot: 3, cours: [course] })).isError).toBe(true)

    await receiveAnswers()
    const [question, reply] = await relayDb.messages.orderBy('createdAt').toArray()
    expect(question).toMatchObject({ status: 'repondu', photos: [] })
    expect(reply).toMatchObject({ thread: chapterThread(owner.id), text: 'J’ai relevé une compétence.' })
    const proposal = reply!.proposal!
    expect([proposal.knowledge.length, proposal.skills.length, proposal.exercises.length]).toEqual([1, 1, 2])

    const everything = { knowledge: ['c1'], skills: ['k1'], exercises: [0, 1] }
    expect(await addProposal(owner, proposal, sources, everything)).toEqual({ knowledge: 1, skills: 1, exercises: 2 })
    const ws = await loadWorkspace()
    expect(ws.knowledge).toMatchObject([{ title: 'Limite monotone', origin: 'genere', transcribed: true, documentId: 'doc', page: 3 }])
    expect(ws.skills).toMatchObject([{ knowledgeIds: [ws.knowledge[0]!.id], level: 0 }])
    expect(ws.exercises).toMatchObject([
      { title: 'TD 8, exercice 1', origin: 'genere', transcribed: true, documentId: null, page: null, targetMinutes: 15, skillIds: [ws.skills[0]!.id] },
      { title: 'Suite récurrente', origin: 'genere', documentId: null },
    ])
    // Une photo ne laisse pas de renvoi, mais ce qui en vient ne se confond pas avec ce que Claude a écrit.
    expect(ws.exercises.map(contentOrigin)).toEqual(['Relevé par Claude, à vérifier', 'Généré, à vérifier'])
    // Le chapitre entre dans le programme, sans qu'aucune compétence ne soit déclarée acquise.
    expect(ws.chapters[0]!.status).toBe('en_cours')
    expect(chapterPaces(ws, today)).toMatchObject([{ skills: 1, solid: 0, remaining: 2, blocked: [] }])
    // L'application directe attend : elle ne sert que si l'exercice intermédiaire bloque.
    expect(trainingOf(ws, today, () => 0).items).toMatchObject([{ title: 'Suite récurrente' }])

    // Ajouter de nouveau ne double rien et ne change pas ce que l'étudiant a corrigé.
    await db.knowledge.update(ws.knowledge[0]!.id, { content: 'Mon énoncé corrigé.' })
    expect(await addProposal(owner, proposal, sources, everything)).toEqual({ knowledge: 0, skills: 0, exercises: 0 })
    expect((await loadWorkspace()).knowledge).toMatchObject([{ content: 'Mon énoncé corrigé.' }])
  })
  it('n’ajoute que ce que l’étudiant garde', async () => {
    const owner = await newChapter('Suites', 'en_cours')
    const proposal: RelayProposal = {
      knowledge: [{ key: 'c1', kind: 'definition', title: 'Limite', content: '', page: null }, { key: 'c2', kind: 'definition', title: 'Borne', content: '', page: 9 }],
      skills: [{ key: 'k1', label: 'Encadrer', knowledge: ['c1', 'c2'] }, { key: 'k2', label: 'Majorer', knowledge: [] }],
      exercises: [{ title: 'Ex. 1', stage: 'application', skills: ['k1', 'k2'], statement: 'É', solution: '', minutes: 10, page: null }],
    }
    expect(await addProposal(owner, proposal, [], { knowledge: ['c2'], skills: ['k1'], exercises: [0] })).toEqual({ knowledge: 1, skills: 1, exercises: 1 })
    const ws = await loadWorkspace()
    expect(ws.knowledge.map((k) => k.title)).toEqual(['Borne'])
    expect(ws.skills).toMatchObject([{ label: 'Encadrer', knowledgeIds: [ws.knowledge[0]!.id] }])
    expect(ws.exercises[0]!.skillIds).toEqual([ws.skills[0]!.id])
  })
  it('laisse plus de temps à une analyse, et répond d’abord aux questions', async () => {
    const owner = await newChapter()
    await ask(owner.id)
    later(1000)
    await sendQuestion({ text: 'Question courte', photos: [], subject: null })
    const c = await agent()
    expect((await next(c)).type).toBe('question')
    const analysis = await next(c)
    expect(analysis.type).toBe('analyse')
    const [message] = await relayDb.messages.toArray().then((all) => all.filter((m) => m.analysis))
    expect(needsRetry(message!, new Date(Date.now() + LATE_AFTER_MS + 1000))).toBe(false)
    expect(needsRetry(message!, new Date(Date.now() + LATE_ANALYSIS_MS + 1000))).toBe(true)
    later(LATE_AFTER_MS)
    expect((await next(await agent())).type).toBe('question')
    expect((await (await agent()).call('prochaine_question')).text).toContain('Aucune')
    later(LATE_ANALYSIS_MS)
    // La question d'abord, puis l'analyse, abandonnée depuis trop longtemps.
    const again = await agent()
    await next(again)
    expect((await next(again)).id).toBe(analysis.id)
  })
  it('refuse un contenu mal formé, une question ordinaire et l’appareil d’un autre', async () => {
    await sendQuestion({ text: 'Question', photos: [], subject: null })
    const c = await agent()
    const { id } = await next(c)
    expect((await c.call('proposer_contenu', { id, lot: 1, cours: [course] })).isError).toBe(true)
    expect((await c.call('proposer_contenu', { id, lot: 1, exercices: [{ ...work('x', 'impossible', null) }] })).text).toContain('Demande refusée')
    expect((await worker.fetch(new Request(`${RELAY}/propositions/${id}`), env)).status).toBe(401)
  })
  it('renvoie une demande restée plus d’un jour sans réponse', async () => {
    await sendQuestion({ text: 'Toujours là', photos: [], subject: null })
    later(26 * 3600_000)
    const c = await agent()
    expect((await c.call('prochaine_question')).text).toContain('Aucune')
    const [message] = await relayDb.messages.toArray()
    await deliver(message!.id)
    expect((await next(c)).id).toBe(message!.id)
  })
  it('dit à Claude ce qui existe déjà et d’où vient chaque page', () => {
    const owner = chapter({ id: 'c', title: 'Suites' })
    const ws = workspace({ subjects: [subject({ id: 's' })], chapters: [owner], skills: [skill({ label: 'Encadrer' })], knowledge: [knowledge()], exercises: [exercise({ title: 'TD 1, ex. 2' })] })
    const text = analysisContext(ws, owner, sources, today)
    expect(text).toContain('Matière : Maths\nChapitre : Suites')
    expect(text).toContain('- 1 : Cours Suites, page 3\n- 2 : Photo 1')
    expect(text).toMatch(/- Encadrer[\s\S]*- Suite convergente[\s\S]*- TD 1, ex\. 2/)
  })
})

describe('une conversation par chose à faire', () => {
  it('ne mélange ni les messages, ni ce que Claude relit', async () => {
    const homework = await tasks.create({ ...task({ title: 'DM 4' }) })
    const thread = { id: `tache:${homework.id}`, title: 'DM 4', context: 'Tâche : DM 4' }
    const c = await agent()
    await sendQuestion({ text: 'Question générale', photos: [], subject: null })
    await c.call('repondre', { id: (await next(c)).id, texte: 'Réponse générale' })
    later(1000)
    await sendQuestion({ text: 'Première sur le DM', photos: [], subject: null, thread })
    const first = await next(c)
    expect(first).toMatchObject({ sujet: 'Tâche : DM 4', echanges_precedents: [] })
    await c.call('repondre', { id: first.id, texte: 'Réponse DM' })
    later(1000)
    await sendQuestion({ text: 'Suite du DM', photos: [], subject: null, thread })
    expect((await next(c)).echanges_precedents).toEqual([{ question: 'Première sur le DM', reponse: 'Réponse DM' }])

    await receiveAnswers()
    const byThread = async (id: string) => (await relayDb.messages.toArray()).filter((m) => m.thread === id).map((m) => m.text).sort()
    expect(await byThread('')).toEqual(['Question générale', 'Réponse générale'])
    expect(await byThread(thread.id)).toEqual(['Première sur le DM', 'Réponse DM', 'Suite du DM'])
    await clearChat(thread.id)
    expect([await byThread(''), await byThread(thread.id), await relayDb.threads.count()]).toEqual([['Question générale', 'Réponse générale'], [], 0])
  })
  it('décrit chaque chose à faire avec ce que l’étudiant a enregistré', () => {
    const ws = workspace({
      subjects: [subject({ id: 's', name: 'Physique' })],
      chapters: [chapter({ id: 'c', title: 'Optique' })],
      skills: [skill({ id: 'k', label: 'Tracer un rayon', knowledgeIds: ['n'] })],
      knowledge: [knowledge({ id: 'n', title: 'Loi de Descartes', content: 'n₁ sin i₁ = n₂ sin i₂' })],
      exercises: [exercise({ id: 'x' })],
      tasks: [task({ id: 't', title: 'DM 4', subjectId: 's', notes: 'Exercice 2 seulement' })],
      deadlines: [deadline({ id: 'd', title: 'DS 3', date: '2027-01-09', chapterIds: ['c'] })],
      errors: [errorEntry({ description: 'Signe oublié', nextReviewOn: today })],
    })
    const read = (item: Parameters<typeof threadOf>[0]) => describeThread(ws, threadOf(item), today)
    expect(read({ source: 'task', refId: 't' })).toMatchObject({ title: 'DM 4', context: expect.stringContaining('Exercice 2 seulement') as string })
    expect(read({ source: 'practice', refId: 'c', skillId: 'k' })!.context).toMatch(/Tracer un rayon[\s\S]*Physique[\s\S]*Optique[\s\S]*Loi de Descartes\nn₁ sin/)
    expect(read({ source: 'chapter-review', refId: 'c' })!.context).toContain('Tracer un rayon (non évaluée)')
    expect(read({ source: 'deadline-prep', refId: 'd' })!.context).toContain('Au programme : Optique')
    expect(read({ source: 'error-review', refId: '' })!.context).toContain('Signe oublié')
    expect(read({ source: 'recall', refId: '' })!.title).toBe('Récitation')
    expect(describeThread(ws, 'tache:disparue', today)).toBeNull()
    // L'exercice se discute au même endroit, qu'on l'ouvre de la liste ou du chapitre.
    expect(exerciseThread(exercise({ id: 'x', skillIds: ['k'] }))).toBe(threadOf({ source: 'practice', refId: 'c', skillId: 'k', exerciseId: 'x' }))
    expect(exerciseThread(exercise({ id: 'x', skillIds: [] }))).toBe(threadOf({ source: 'practice', refId: 'c', exerciseId: 'x' }))
  })
})

describe('échéances ajoutées par Claude', () => {
  const ds = { titre: 'DS n°4', type: 'ds', date: '2027-01-16', matiere: 'mathematiques', chapitres: ['SUITES', 'Chapitre inconnu'], cle: 'ds-4' }

  it('relie un DS à la matière et aux chapitres de l’appareil, et oriente le programme', async () => {
    await addPcsiSubjects()
    const maths = (await db.subjects.toArray()).find((s) => s.name === 'Mathématiques')!
    const owner = await chapters.create({ subjectId: maths.id, title: 'Suites', order: 1, status: 'en_cours', notes: '', reviewStage: 0, nextReviewOn: null })
    await skills.create({ chapterId: owner.id, label: 'Encadrer', level: 0, assessedAt: null, knowledgeIds: [] })
    const c = await agent()
    expect((await c.call('creer_echeance', ds)).text).toContain('Enregistrée')
    expect((await c.call('creer_echeance', ds)).text).toContain('Déjà enregistrée')
    expect((await c.call('creer_echeance', { ...ds, date: '2027-02-30', cle: 'x' })).isError).toBe(true)
    await syncRelay()
    await syncRelay()
    const ws = await loadWorkspace()
    expect(ws.deadlines).toMatchObject([{ title: 'DS n°4', kind: 'ds', date: '2027-01-16', time: null, subjectId: maths.id, chapterIds: [owner.id], notes: 'Ajoutée par Claude. Au programme : Chapitre inconnu.' }])
    expect(chapterPaces(ws, today)[0]!.exam?.title).toBe('DS n°4')
    expect((await relayDb.link.get('app'))!.unseen).toEqual(['DS n°4'])
  })
})

it('propose d’office le cours puis le TD du chapitre, sans dépasser un envoi', () => {
  const doc = (id: string, kind: 'cours' | 'td' | 'dm', pageCount: number) => document({ id, kind, pageCount, chapterIds: ['c'] })
  const pages = (documents: ReturnType<typeof doc>[], v: Partial<Workspace> = {}) => suggestedPages(workspace({ documents, ...v }), 'c').map((p) => [p.document.id, p.from, p.to])
  const [td, cours, dm] = [doc('td', 'td', 2), doc('cours', 'cours', 10), doc('dm', 'dm', 1)]
  expect(pages([td, dm, cours, document({ id: 'ailleurs', chapterIds: ['autre'] })])).toEqual([['cours', 1, 10], ['td', 1, 2]])
  expect(pages([doc('long', 'cours', 34), td])).toEqual([['long', 1, 20]])
  expect(pages([doc('long', 'cours', 19), td])).toEqual([['long', 1, 19]])
  // Déjà analysé : il ne repart pas sans qu'on le demande.
  expect(pages([cours, td], { knowledge: [knowledge({ documentId: 'cours', page: 1, origin: 'genere', transcribed: true })] })).toEqual([['td', 1, 2]])
})
