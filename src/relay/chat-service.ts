/** Conversation avec Claude : une question part par le relais, la réponse arrive quand Claude a fini. */
import { createId } from '../data/id'
import { ANSWER_PREFIX, relayDb, unreadAnswers, type ChatMessage } from '../data/relay-db'
import { relayAnswerSchema, type RelayQuestion } from '../domain/relay'
import type { Exercise } from '../domain/schema'
import { RelayError, shared, signedCall, updateLink } from './relay-service'

const MAX_TEXT = 4000
/** Au-delà, l'étudiant peut relancer sa question. */
export const LATE_AFTER_MS = 5 * 60_000
/** Un envoi resté dans cet état a été interrompu, par exemple par la fermeture de l'application. */
const SENDING_MS = 90_000

/** Exercice transmis avec la question, limité à ce que l'étudiant a lui-même saisi. */
export function exerciseSubject({ title, statement, solution }: Pick<Exercise, 'title' | 'statement' | 'solution'>): { title: string; content: string } {
  const content = [
    `Exercice : ${title}`,
    statement ? `Énoncé :\n${statement}` : 'Énoncé non enregistré dans Majorant.',
    solution && `Corrigé enregistré :\n${solution}`,
  ]
  return { title, content: content.filter(Boolean).join('\n\n').slice(0, MAX_TEXT) }
}

export async function sendQuestion(input: Pick<ChatMessage, 'text' | 'subject' | 'photos'>): Promise<void> {
  const id = createId()
  await relayDb.messages.add({
    ...input, text: input.text.trim().slice(0, MAX_TEXT), id, author: 'moi', createdAt: new Date().toISOString(), status: 'envoi', sentAt: null, error: '', unread: false,
  })
  await deliver(id)
}

/** Envoie ou renvoie une question. Le relais ignore ce qu'il a déjà : on peut réessayer sans risque. */
export async function deliver(id: string): Promise<void> {
  const message = await relayDb.messages.get(id)
  if (!message || message.author !== 'moi' || message.status === 'repondu') return
  await relayDb.messages.update(id, { status: 'envoi', error: '', sentAt: new Date().toISOString() })
  let result: Partial<ChatMessage>
  try {
    const link = await relayDb.link.get('app')
    if (!link) throw new RelayError('Aucun relais connecté.')
    for (const [i, photo] of message.photos.entries()) {
      await signedCall(link, 'POST', `/photos/${id}/${i + 1}`, photo)
      // Dix photos sur un réseau lent : tant que ça avance, l'envoi n'est pas interrompu.
      await relayDb.messages.update(id, { sentAt: new Date().toISOString() })
    }
    const question: RelayQuestion = { id, subject: message.subject?.content ?? '', text: message.text, photos: message.photos.length }
    await signedCall(link, 'POST', '/questions', JSON.stringify(question))
    result = { status: 'attente' }
  } catch (cause) {
    result = { status: 'echec', error: cause instanceof RelayError ? cause.message : 'L’envoi a échoué.' }
  }
  await relayDb.messages.where('id').equals(id).modify((current) => {
    // La réponse a pu arriver avant la fin de l'envoi.
    if (current.status === 'envoi') Object.assign(current, result)
  })
}

export const receiveAnswers = shared(async () => {
  for (;;) {
    const link = await relayDb.link.get('app')
    if (!link) return
    const received = relayAnswerSchema.array().safeParse((await signedCall(link, 'GET', `/reponses?apres=${link.answerCursor ?? 0}`)).reponses)
    if (!received.success) throw new RelayError('Le relais a envoyé des données que cette version ne comprend pas. Mets Majorant à jour.')
    const last = received.data.at(-1)
    if (!last) return
    await relayDb.transaction('rw', relayDb.messages, async () => {
      for (const { question, text, createdAt } of received.data) {
        // Une conversation effacée ne revient pas.
        if (!(await relayDb.messages.get(question))) continue
        await relayDb.messages.update(question, { status: 'repondu', error: '' })
        await relayDb.messages.put({ id: ANSWER_PREFIX + question, author: 'claude', text, subject: null, photos: [], createdAt, status: null, sentAt: null, error: '', unread: true })
      }
    })
    await updateLink(link, () => ({ answerCursor: last.seq }))
  }
})

export const isWaiting = (message: ChatMessage): boolean => message.status === 'attente' || message.status === 'envoi'

/** Question à relancer : échec, envoi interrompu ou attente anormalement longue. */
export function needsRetry({ status, sentAt }: ChatMessage, now: Date): boolean {
  const elapsed = sentAt ? now.getTime() - Date.parse(sentAt) : Infinity
  return status === 'echec' || (status === 'envoi' && elapsed > SENDING_MS) || (status === 'attente' && elapsed > LATE_AFTER_MS)
}

export const markChatRead = () => unreadAnswers().modify({ unread: false })

export const clearChat = () => relayDb.messages.clear()
