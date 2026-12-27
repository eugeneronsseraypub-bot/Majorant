/** Fiche remplie par Claude : de la réponse envoyée à l'essai noté, avec le vrai code du relais. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Env } from '../relais/src/common'
import worker from '../relais/src/index'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { relayDb } from '../src/data/relay-db'
import { discardExercise } from '../src/pedagogy/practice-service'
import { clearChat, exerciseSubject, isFiling, receiveAnswers, sendQuestion } from '../src/relay/chat-service'
import { connectRelay, disconnectRelay, syncRelay } from '../src/relay/relay-service'
import { correctReport, saveReport } from '../src/relay/report-service'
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

  it('dit qu’une fiche n’a pas trouvé son exercice, au lieu de la ranger ailleurs', async () => {
    await send({ answer: undefined })
    const c = await agent()
    const { id } = await next(c)
    await c.call('remplir_fiche', { id, exercice: 'Exercice jamais enregistré', resultat: 'reussi' })
    await syncRelay()
    expect(await db.attempts.count()).toBe(0)
    expect((await relayDb.link.get('app'))!.unseen).toEqual(['rien, exercice introuvable : Exercice jamais enregistré'])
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
