/** Demande à Claude d'expliquer un corrigé et d'écrire le même exercice avec d'autres valeurs. */
import { ANSWER_PREFIX, relayDb, type ChatMessage } from '../data/relay-db'
import type { Exercise, Workspace } from '../domain/schema'
import { VARIANT_QUESTION, VARIANT_REQUEST } from '../pedagogy/method'
import { deliver, exerciseSubject, isFiling, isWaiting, needsRetry, sendQuestion } from './chat-service'
import { exerciseThread } from './threads'

export interface VariantRequest {
  asked: ChatMessage
  /** Le corrigé expliqué étape par étape, une fois la réponse arrivée. */
  explanation: string | null
}

/** Dernière demande faite pour cet exercice. */
export async function variantRequest(exerciseId: string): Promise<VariantRequest | null> {
  const asked = (await relayDb.messages.filter((m) => m.variantFor === exerciseId).toArray()).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)
  return asked ? { asked, explanation: (await relayDb.messages.get(ANSWER_PREFIX + asked.id))?.text ?? null } : null
}

export const isPreparing = (asked: ChatMessage, now: Date) => (isWaiting(asked) && !needsRetry(asked, now)) || isFiling(asked, now)

/** Une demande en route n'est pas doublée ; une demande qui n'est pas partie repart telle quelle. */
export async function askVariant({ chapters, subjects }: Pick<Workspace, 'chapters' | 'subjects'>, exercise: Exercise): Promise<void> {
  const before = (await variantRequest(exercise.id))?.asked
  if (before && isPreparing(before, new Date())) return
  if (before && before.status !== 'repondu') return deliver(before.id)
  const chapter = chapters.find((c) => c.id === exercise.chapterId)
  const subject = subjects.find((s) => s.id === chapter?.subjectId)
  const context = [subject && `Matière : ${subject.name}`, chapter && `Chapitre : ${chapter.title}`].filter(Boolean).join('\n')
  const more = [VARIANT_REQUEST, ...(exercise.figures?.length ? ['L’énoncé a un schéma que tu ne vois pas : décris entièrement le montage ou la figure dans la variante.'] : [])]
  await sendQuestion({ text: VARIANT_QUESTION, photos: [], subject: exerciseSubject(exercise, more), variantFor: exercise.id, thread: { id: exerciseThread(exercise, chapter?.status === 'connu'), title: exercise.title, context } })
}
