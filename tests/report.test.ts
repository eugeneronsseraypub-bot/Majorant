/** Fiche remplie par Claude : de la réponse envoyée à l'essai noté, avec le vrai code du relais. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Env } from '../relais/src/common'
import worker from '../relais/src/index'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { relayDb } from '../src/data/relay-db'
import { continuationNote, continueReport, nameParts } from '../src/pedagogy/answer-parts'
import { discardExercise } from '../src/pedagogy/practice-service'
import { clearChat, exerciseSubject, isFiling, justCorrected, receiveAnswers, sendQuestion } from '../src/relay/chat-service'
import { connectRelay, disconnectRelay, syncRelay } from '../src/relay/relay-service'
import type { RelayReport, ReportPart } from '../src/domain/relay'
import { correctReport, openReport, saveReport } from '../src/relay/report-service'
import { chapter, exercise, skill, subject } from './factories'
import { claude, CODE, fakeEnv, RELAY, ROUTINE, signIn, SITE } from './fake-relay'

let env: Env
const PARTIAL = {
  resultat: 'partiel', cause: 'methode',
  ce_qui_n_a_pas_marche: 'La question demandait la limite. Tu l’as donnée ligne 4 sans avoir montré que la suite converge.',
  ce_qu_il_fallait_faire: 'Montre d’abord que $(u_n)$ est croissante et majorée, puis passe à la limite.',
}

beforeEach(async () => {
  await disconnectRelay()
  await clearChat()
  await deleteAllData()
  env = fakeEnv()
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === ROUTINE) return new Response('{}')
    const headers = new Headers(init?.headers)
    headers.set('Origin', SITE)
    return worker.fetch(new Request(url, { ...init, headers }), env)
  })
  await db.subjects.add(subject({ id: 's' }))
  await db.chapters.add(chapter({ id: 'c', subjectId: 's', status: 'en_cours' }))
  await db.skills.bulkAdd([skill({ id: 'k1', chapterId: 'c', label: 'Étudier une suite' }), skill({ id: 'k2', chapterId: 'c', label: 'Passer à la limite' })])
  await db.exercises.add(exercise({ id: 'x', chapterId: 'c', title: 'Suite récurrente, ex. 3', skillIds: ['k1', 'k2'] }))
  await connectRelay(`${RELAY}#${CODE}`, 'iPhone')
})
afterEach(() => vi.unstubAllGlobals())

const agent = async () => claude(env, (await signIn(env)).access_token)
const send = async (more: Partial<Parameters<typeof sendQuestion>[0]> = {}) =>
  sendQuestion({
    text: 'La limite vaut 2.', photos: [], subject: exerciseSubject((await db.exercises.get('x'))!), thread: { id: 'competence:k1', title: 'Étudier une suite', context: 'Compétence travaillée : Étudier une suite' },
    answer: { exerciseId: 'x', autonomy: 'seul', minutes: 22 }, ...more,
  })
const next = async (c: Awaited<ReturnType<typeof agent>>) => JSON.parse((await c.call('prochaine_question')).text) as { id: string; fiche_attendue?: boolean }

describe('fiche remplie par Claude', () => {
  it('note l’essai et l’erreur à partir de la réponse envoyée, sans rien demander d’autre', async () => {
    await send()
    const c = await agent()
    const { id, fiche_attendue } = await next(c)
    expect(fiche_attendue).toBe(true)
    // La correction part d'abord : l'étudiant la lit pendant que la fiche se remplit.
    expect(await c.call('repondre', { id, texte: 'Incomplet. Ta fiche arrive.' })).toMatchObject({ isError: false, text: expect.stringContaining('remplir_fiche') as string })
    await receiveAnswers()
    const early = (await relayDb.messages.get(id))!
    expect([early.status, early.report, isFiling(early, new Date()), await db.attempts.count()]).toEqual(['repondu', undefined, true, 0])
    // Claude passe à la suite sans l'avoir remplie : le relais la lui réclame.
    expect((await c.call('prochaine_question', { attendre: true })).text).toContain(`La fiche de la demande ${id} manque encore`)
    expect((await c.call('remplir_fiche', { id, exercice: 'Suite récurrente, ex. 3', ...PARTIAL, competences: ['Passer à la limite'] })).isError).toBe(false)
    await syncRelay()
    expect(isFiling((await relayDb.messages.get(id))!, new Date())).toBe(false)

    const [attempt] = await db.attempts.toArray()
    expect(attempt).toMatchObject({ targetId: 'x', result: 'partiel', autonomy: 'seul', minutes: 22, cause: 'methode', writing: null, origin: 'genere', skillIds: ['k1', 'k2'] })
    const [error] = await db.errors.toArray()
    expect(error).toMatchObject({ id: attempt!.errorId, description: PARTIAL.ce_qui_n_a_pas_marche, correction: PARTIAL.ce_qu_il_fallait_faire, skillIds: ['k2'], source: 'Suite récurrente, ex. 3', origin: 'genere' })
    expect((await relayDb.messages.get(id))!.report).toMatchObject({ exerciseId: 'x', attemptId: attempt!.id, result: 'partiel' })

    // Reçue une seconde fois, la fiche ne crée pas un second essai.
    await relayDb.link.toCollection().modify({ cursor: 0 })
    await relayDb.messages.update(id, { report: undefined })
    await syncRelay()
    expect(await db.attempts.count()).toBe(1)
    expect(await db.errors.count()).toBe(1)
  })

  it('refuse une fiche incomplète ou de trop, et accepte une copie impossible à corriger', async () => {
    await send()
    const c = await agent()
    const { id } = await next(c)
    expect(await c.call('remplir_fiche', { id, exercice: 'Suite récurrente, ex. 3', resultat: 'echec' })).toMatchObject({ isError: true, text: expect.stringContaining('incomplète') as string })
    expect((await c.call('remplir_fiche', { id: 'autre', exercice: 'x', resultat: 'reussi' })).isError).toBe(true)
    expect((await c.call('repondre', { id, texte: 'Je ne lis pas ta ligne 3.', sans_fiche: 'photo floue' })).isError).toBe(false)
    await receiveAnswers()
    expect(await db.attempts.count()).toBe(0)
    expect((await relayDb.messages.get(id))!.report).toBeUndefined()
  })

  it('attend que l’étudiant dise s’il a travaillé seul quand la réponse vient de la discussion', async () => {
    await send({ answer: undefined })
    const c = await agent()
    const { id, fiche_attendue } = await next(c)
    expect(fiche_attendue).toBeUndefined()
    await c.call('remplir_fiche', { id, exercice: 'suite récurrente, ex. 3', resultat: 'reussi', redaction: 'correcte' })
    await c.call('repondre', { id, texte: 'Juste.' })
    await receiveAnswers()
    expect(await db.attempts.count()).toBe(0)
    await saveReport(id, 'indice')
    await saveReport(id, 'seul')
    expect(await db.attempts.toArray()).toMatchObject([{ result: 'reussi', autonomy: 'indice', writing: 'correcte', minutes: null, errorId: null }])
    expect(await db.errors.count()).toBe(0)
  })

  it('attend une fiche pour une copie photographiée dans la discussion, sauf si Claude dit que ce n’en est pas une', async () => {
    const c = await agent()
    await send({ answer: undefined, text: '', photos: ['/9j/copie'] })
    const copy = await next(c)
    expect(copy.fiche_attendue).toBe(true)
    await c.call('repondre', { id: copy.id, texte: 'Juste.' })
    await receiveAnswers()
    expect(isFiling((await relayDb.messages.get(copy.id))!, new Date())).toBe(true)
    await c.call('remplir_fiche', { id: copy.id, exercice: 'Suite récurrente, ex. 3', resultat: 'reussi' })
    await syncRelay()
    expect((await relayDb.messages.get(copy.id))!).toMatchObject({ report: { exerciseId: 'x', result: 'reussi' } })

    await send({ answer: undefined, text: 'Que veut dire ce mot ?', photos: ['/9j/cours'] })
    const other = await next(c)
    expect((await c.call('repondre', { id: other.id, texte: 'Majorée : bornée par le haut.', sans_fiche: 'question de cours' })).text).not.toContain('remplir_fiche')
    await receiveAnswers()
    const asked = (await relayDb.messages.get(other.id))!
    expect([asked.status, asked.report, isFiling(asked, new Date())]).toEqual(['repondu', undefined, false])
  })

  it('annonce la suite une fois la fiche rendue, pas avant, et pas le lendemain', async () => {
    const c = await agent()
    const after = async (now = new Date()) => justCorrected(await relayDb.messages.orderBy('createdAt').toArray(), now)
    await send()
    expect(await after()).toBeNull()
    const { id } = await next(c)
    await c.call('repondre', { id, texte: 'Juste.' })
    await receiveAnswers()
    expect(await after()).toBeNull()
    await c.call('remplir_fiche', { id, exercice: 'Suite récurrente, ex. 3', resultat: 'reussi' })
    await syncRelay()
    expect(await after()).toEqual({ exerciseId: 'x', solved: true })
    expect(await after(new Date(Date.now() + 86_400_000))).toBeNull()
    // Une question posée ensuite : la suite attend la réponse de Claude.
    await send({ answer: undefined, text: 'Pourquoi ?' })
    expect(await after()).toBeNull()
  })

  it('dit qu’une fiche n’a pas trouvé son exercice, au lieu de la ranger ailleurs', async () => {
    await send({ answer: undefined })
    const c = await agent()
    const { id } = await next(c)
    await c.call('remplir_fiche', { id, exercice: 'Exercice jamais enregistré', resultat: 'reussi' })
    await syncRelay()
    expect(await db.attempts.count()).toBe(0)
    expect((await relayDb.link.get('app'))!.unseen).toEqual(['rien, exercice introuvable : Exercice jamais enregistré'])
  })

  const verdicts = (...states: ('juste' | 'a_reprendre' | 'absente')[]) => ({ questions: states.map((verdict, i) => ({ numero: String(i + 1), verdict })) })
  /** Une réponse envoyée, corrigée, et sa fiche rangée. */
  const corrected = async (c: Awaited<ReturnType<typeof agent>>, fiche: object, more: Partial<Parameters<typeof sendQuestion>[0]> = {}) => {
    await new Promise((resolve) => setTimeout(resolve, 5))
    await send(more)
    const { id } = await next(c)
    await c.call('repondre', { id, texte: 'Corrigé.' })
    expect((await c.call('remplir_fiche', { id, exercice: 'Suite récurrente, ex. 3', ...fiche })).isError).toBe(false)
    await syncRelay()
    return id
  }

  it('complète la fiche quand il ne renvoie que la question ratée', async () => {
    const c = await agent()
    const first = await corrected(c, { ...PARTIAL, ...verdicts('juste', 'juste', 'a_reprendre') })
    expect((await openReport('x'))!.messageId).toBe(first)
    // Claude n'a vu que la question 3, et la croit seule en cause.
    const second = await corrected(c, { resultat: 'reussi', questions: [{ numero: 'Question 3', verdict: 'juste' }] }, { answer: { exerciseId: 'x', autonomy: 'seul', minutes: 8 } })
    const report = (await relayDb.messages.get(second))!.report!
    expect(report).toMatchObject({ result: 'reussi', cause: null, mistake: '', kept: ['1', '2'] })
    expect(report.parts).toEqual([1, 2, 3].map((n) => ({ name: String(n), state: 'juste' })))
    expect((await relayDb.messages.get(first))!.report!.next).toBe(report.attemptId)
    // Terminé grâce à une correction : jamais une preuve « seul ». L'erreur reste à retravailler.
    expect((await db.attempts.toArray()).map((a) => [a.result, a.autonomy, a.minutes]).sort()).toEqual([['partiel', 'seul', 22], ['reussi', 'indice', 8]])
    expect(await db.errors.count()).toBe(1)
    expect(await openReport('x')).toBeNull()
  })

  it('se complète aussi depuis la discussion, sans rien redemander', async () => {
    const c = await agent()
    await corrected(c, { ...PARTIAL, ...verdicts('juste', 'a_reprendre') })
    const id = await corrected(c, { resultat: 'reussi', ...verdicts('absente', 'juste') }, { answer: undefined })
    expect((await relayDb.messages.get(id))!.report).toMatchObject({ result: 'reussi', kept: ['1'] })
    expect((await db.attempts.toArray()).map((a) => a.autonomy).sort()).toEqual(['indice', 'seul'])
  })

  it('ne note pas deux fois la même erreur quand la suite est juste mais incomplète', async () => {
    const c = await agent()
    await corrected(c, { ...PARTIAL, ...verdicts('juste', 'a_reprendre', 'a_reprendre') })
    const id = await corrected(c, { ...PARTIAL, cause: 'temps', ce_qui_n_a_pas_marche: 'La 3 manque encore.', ...verdicts('absente', 'juste', 'absente') })
    expect((await relayDb.messages.get(id))!.report).toMatchObject({ result: 'partiel', cause: 'methode', mistake: PARTIAL.ce_qui_n_a_pas_marche })
    const [error, ...others] = await db.errors.toArray()
    expect(others).toEqual([])
    const attempts = await db.attempts.toArray()
    expect(attempts.map((a) => a.errorId)).toEqual([error!.id, error!.id])
    // Retirer un envoi garde l'erreur tant que l'autre s'y rapporte.
    await discardExercise(attempts[1]!, attempts[1]!.date)
    expect(await db.errors.count()).toBe(1)
    await discardExercise(attempts[0]!, attempts[0]!.date)
    expect(await db.errors.count()).toBe(0)
  })

  it('repart de zéro quand il refait tout, ou quand la fiche d’avant est retirée', async () => {
    const c = await agent()
    await corrected(c, { ...PARTIAL, ...verdicts('juste', 'a_reprendre') })
    const whole = await corrected(c, { resultat: 'reussi', ...verdicts('juste', 'juste') })
    expect((await relayDb.messages.get(whole))!.report!.kept).toBeUndefined()
    expect((await db.attempts.toArray()).map((a) => a.autonomy)).toEqual(['seul', 'seul'])
    await corrected(c, { ...PARTIAL, ...verdicts('juste', 'a_reprendre') })
    const removed = (await openReport('x'))!.report.attemptId!
    await discardExercise((await db.attempts.get(removed))!, (await db.attempts.get(removed))!.date)
    expect((await openReport('x'))?.report.attemptId).not.toBe(removed)
  })

  it('laisse l’étudiant corriger ou retirer la fiche', async () => {
    await send()
    const c = await agent()
    const { id } = await next(c)
    await c.call('remplir_fiche', { id, exercice: 'Suite récurrente, ex. 3', ...PARTIAL })
    await syncRelay()
    const first = (await db.attempts.toArray())[0]!
    await correctReport(id, first, { result: 'echec', autonomy: 'corrige', writing: null, minutes: 30, cause: 'cours', mistake: 'Je ne connaissais pas le théorème.', correction: 'Le réapprendre.', errorSkillIds: ['k1'] })
    expect(await db.attempts.toArray()).toMatchObject([{ id: first.id, result: 'echec', autonomy: 'corrige', minutes: 30, date: first.date }])
    expect(await db.errors.toArray()).toMatchObject([{ category: 'cours', description: 'Je ne connaissais pas le théorème.', skillIds: ['k1'] }])
    expect((await relayDb.messages.get(id))!.report).toMatchObject({ result: 'echec', cause: 'cours' })
    await discardExercise((await db.attempts.toArray())[0]!, first.date)
    expect([await db.attempts.count(), await db.errors.count()]).toEqual([0, 0])
  })
})

describe('questions d’un exercice renvoyé par morceaux', () => {
  const fiche = (parts: ReportPart[] | undefined, v: Partial<RelayReport> = {}): RelayReport => ({ title: 'Ex', question: 'q', result: 'partiel', writing: null, cause: 'calcul', mistake: 'Un signe perdu.', correction: 'Développe.', skills: [], ...(parts && { parts }), ...v })
  const p = (name: string, state: ReportPart['state']): ReportPart => ({ name, state })
  const names = (r: RelayReport) => r.parts!.map((x) => `${x.name}:${x.state}`)

  it('reconnaît une question écrite autrement, et ses morceaux', () => {
    const before = fiche([p('1', 'juste'), p('2a', 'juste'), p('2b', 'a_reprendre'), p('10', 'a_reprendre')])
    expect(names(continueReport(fiche([p('Question 2) b.', 'juste'), p('Q10', 'juste')]), before).report)).toEqual(['1:juste', '2a:juste', '2b:juste', '10:juste'])
    // « 2 » juste vaut pour 2a et 2b ; « 1 » ne dit rien de 10.
    expect(names(continueReport(fiche([p('2', 'juste'), p('1', 'juste')]), before).report)).toEqual(['1:juste', '2a:juste', '2b:juste', '10:a_reprendre'])
    expect(names(continueReport(fiche([p('10a', 'juste'), p('10b', 'a_reprendre')]), before).report)).toEqual(['1:juste', '2a:juste', '2b:a_reprendre', '10a:juste', '10b:a_reprendre'])
  })

  it('garde le dernier verdict, même moins bon', () => {
    const { report } = continueReport(fiche([p('1', 'a_reprendre')]), fiche([p('1', 'juste'), p('2', 'juste'), p('3', 'a_reprendre')]))
    expect([names(report), report.result]).toEqual([['1:a_reprendre', '2:juste', '3:a_reprendre'], 'partiel'])
  })

  it('n’appelle pas « aidé » une question qu’il n’avait pas encore envoyée', () => {
    const later = continueReport(fiche([p('2', 'juste')], { result: 'reussi', cause: null, mistake: '', correction: '' }), fiche([p('1', 'juste'), p('2', 'absente')]))
    expect(later).toMatchObject({ helped: false, kept: ['1'], report: { result: 'reussi' } })
  })

  it('fonctionne avec une fiche sans détail', () => {
    const old = fiche(undefined)
    expect(continueReport(fiche([p('3', 'juste')], { result: 'reussi' }), old)).toMatchObject({ kept: [], report: { result: 'reussi' } })
    const done = continueReport(fiche(undefined, { result: 'reussi', cause: null, mistake: '', correction: '' }), fiche([p('1', 'juste'), p('2', 'a_reprendre')]))
    expect([names(done.report), done.report.result]).toEqual([['1:juste', '2:juste'], 'reussi'])
  })

  it('dit à Claude ce qui est acquis et ce qui restait', () => {
    expect(nameParts([p('Question 2', 'juste'), p('1', 'juste')])).toBe('les questions 1 et 2')
    const note = continuationNote(fiche([p('1', 'juste'), p('2', 'juste'), p('3', 'a_reprendre')]))
    expect(note).toContain('à compter comme acquis : les questions 1 et 2.')
    expect(note).toContain('Restait à reprendre : la question 3. Erreur notée alors : Un signe perdu.')
  })
})
