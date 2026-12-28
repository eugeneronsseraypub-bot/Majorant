/**
 * Fiche d'un exercice remplie par Claude après correction. Elle devient un essai, et une entrée du carnet
 * si l'exercice n'est pas réussi. L'autonomie et la durée viennent toujours de l'étudiant.
 * Un exercice renvoyé par morceaux garde une seule fiche, qui se complète (pedagogy/answer-parts.ts) ; chaque envoi reste un essai.
 */
import { db } from '../data/db'
import { relayDb, type ChatMessage } from '../data/relay-db'
import { toISODate } from '../domain/dates'
import type { RelayReport } from '../domain/relay'
import type { Attempt, Exercise } from '../domain/schema'
import { continueReport } from '../pedagogy/answer-parts'
import { needsAnalysis, recordExercise, reviseExercise, type ExerciseReport } from '../pedagogy/practice-service'
import { exerciseNamed, isSame } from './names'

type FilledReport = NonNullable<ChatMessage['report']>

/** Exercice corrigé : celui d'où la réponse est partie, sinon celui que Claude nomme, dans cette discussion d'abord. */
async function correctedExercise({ answer, thread }: ChatMessage, title: string): Promise<Exercise | undefined> {
  if (answer) return db.exercises.get(answer.exerciseId)
  const all = await db.exercises.toArray()
  const about = thread.slice(thread.indexOf(':') + 1)
  const discussed = all.filter((e) => thread === `exercice:${e.id}` || (thread === `competence:${about}` && e.skillIds.includes(about)) || (thread === `chapitre:${about}` && e.chapterId === about))
  return exerciseNamed(discussed, title, undefined, true) ?? exerciseNamed(all, title, undefined, true)
}

/** Dernière fiche notée de cet exercice, s'il n'est pas encore réussi : la suite s'y ajoute. Une fiche retirée ne compte plus. */
export async function openReport(exerciseId: string, beforeMessage?: ChatMessage): Promise<{ messageId: string; report: FilledReport } | null> {
  const filled = await relayDb.messages.filter((m) => m.report?.exerciseId === exerciseId && m.report.attemptId !== undefined && m.id !== beforeMessage?.id && (!beforeMessage || m.createdAt < beforeMessage.createdAt)).toArray()
  for (const { id, report } of filled.sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    if (await db.attempts.get(report!.attemptId!)) return report!.result === 'reussi' ? null : { messageId: id, report: report! }
  }
  return null
}

/** Reçoit une fiche. Une fiche déjà rangée, ou celle d'une conversation effacée, ne change rien. Rend ce qu'il faut dire si elle est perdue. */
export async function receiveReport(id: string, report: RelayReport): Promise<string | null> {
  const message = await relayDb.messages.get(report.question)
  if (!message || message.report) return null
  const exercise = await correctedExercise(message, report.title)
  if (!exercise) return `rien, exercice introuvable : ${report.title}`
  const before = await openReport(exercise.id, message)
  const { report: whole, kept, helped, sameMistake } = continueReport(report, before?.report)
  if (needsAnalysis(whole) && (!whole.cause || !whole.mistake)) return `rien, fiche incomplète : ${report.title}`
  await relayDb.messages.update(message.id, { report: { ...whole, id, exerciseId: exercise.id, ...(kept.length > 0 && { kept }) } })
  if (before) await relayDb.messages.update(before.messageId, { report: { ...before.report, next: id } })
  // Terminé après une correction : au mieux « avec aide », même si la suite est venue par la discussion.
  const autonomy = helped && message.answer?.autonomy !== 'corrige' ? 'indice' : message.answer?.autonomy
  const known = sameMistake ? (await db.attempts.get(before!.report.attemptId!))?.errorId : null
  if (autonomy) await saveReport(message.id, autonomy, message.answer?.minutes ?? null, known)
  // La fiche s'affiche une fois l'essai noté, pas entre les deux.
  await relayDb.messages.update(message.id, { filing: undefined })
  return null
}

/** Note l'essai. Répétable : l'essai porte l'identifiant de la fiche. */
export async function saveReport(messageId: string, autonomy: Attempt['autonomy'], minutes: number | null = null, errorId: string | null = null): Promise<void> {
  const message = await relayDb.messages.get(messageId)
  const report = message?.report
  if (!message || !report || report.attemptId) return
  const { exercise, chapter } = await exerciseOf(report)
  const skills = await db.skills.where('chapterId').equals(chapter.id).toArray()
  const named = skills.filter((s) => exercise.skillIds.includes(s.id) && report.skills.some((label) => isSame(label, s.label))).map((s) => s.id)
  const { result, writing, cause, mistake, correction } = report
  const attempt = await recordExercise(
    exercise, chapter,
    { result, autonomy, writing, minutes, cause, mistake, correction, errorSkillIds: named.length > 0 ? named : exercise.skillIds },
    // Le jour où il a travaillé, même si la correction arrive le lendemain.
    toISODate(new Date(message.createdAt)),
    { id: report.id, errorId },
  )
  await relayDb.messages.update(messageId, { report: { ...report, attemptId: attempt.id } })
}

/** L'étudiant n'est pas d'accord avec la fiche, ou la précise : son avis remplace celui de Claude. */
export async function correctReport(messageId: string, attempt: Attempt, draft: ExerciseReport): Promise<void> {
  const report = (await relayDb.messages.get(messageId))?.report
  if (!report) throw new Error('Cette fiche n’existe plus.')
  const { exercise, chapter } = await exerciseOf(report)
  await reviseExercise(attempt, exercise, chapter, draft)
  const { result, writing, cause, mistake, correction } = draft
  await relayDb.messages.update(messageId, { report: { ...report, result: result!, writing, ...(needsAnalysis(draft) ? { cause, mistake, correction } : { cause: null, mistake: '', correction: '' }), ...(result === 'reussi' && report.parts && { parts: report.parts.map((p) => ({ ...p, state: 'juste' as const })) }) } })
}

async function exerciseOf(report: FilledReport) {
  const exercise = await db.exercises.get(report.exerciseId)
  const chapter = exercise && (await db.chapters.get(exercise.chapterId))
  if (!exercise || !chapter) throw new Error('Cet exercice n’existe plus.')
  return { exercise, chapter }
}
