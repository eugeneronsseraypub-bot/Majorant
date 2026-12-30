/** Conversation avec Claude : une question part par le relais, la réponse arrive quand Claude a fini. */
import { createId } from '../data/id'
import { ANSWER_PREFIX, messagesExcept, messagesOf, relayDb, unreadAnswers, type ChatMessage, type RelayLink } from '../data/relay-db'
import { relayAnswerSchema, relayProposalSchema, type RelayQuestion } from '../domain/relay'
import { noteSent } from '../data/work-time'
import { toISODate } from '../domain/dates'
import type { Exercise } from '../domain/schema'
import { plainTitle } from './math-text'
import { stay } from './presence'
import { RelayError, shared, signedCall, syncRelay, updateLink } from './relay-service'
import { JARVIS } from './threads'

const MAX_TEXT = 4000
/** Au-delà, l'étudiant peut relancer sa question. */
export const LATE_AFTER_MS = 5 * 60_000
/** Lire vingt pages prend plus de temps que répondre à une question. */
export const LATE_ANALYSIS_MS = 20 * 60_000
/** Un envoi resté dans cet état a été interrompu, par exemple par la fermeture de l'application. */
const SENDING_MS = 90_000
/** Une réponse arrive d'ordinaire en moins de vingt-cinq secondes. */
export const NUDGE_MS = 35_000
/** Une copie corrigée revient en 8 à 28 secondes, fiche comprise (mesuré sur le relais du 26 au 29/12/2026). */
export const USUAL_MS = 30_000
/** La fiche suit la correction de quelques secondes. Au-delà, elle ne viendra plus. */
const FILING_MS = 2 * 60_000

/** Exercice transmis avec la question, limité à ce que l'étudiant a lui-même saisi. `more` : ce qui aide à le corriger. */
export function exerciseSubject({ title, statement, solution }: Pick<Exercise, 'title' | 'statement' | 'solution'>, more: string[] = []): { title: string; content: string } {
  const content = [
    [`Exercice : ${title}`, ...more].join('\n'),
    statement ? `Énoncé :\n${statement}` : 'Énoncé non enregistré dans Majorant.',
    solution && `Corrigé enregistré :\n${solution}`,
  ]
  return { title, content: content.filter(Boolean).join('\n\n').slice(0, MAX_TEXT) }
}

export interface NewQuestion extends Pick<ChatMessage, 'text' | 'subject' | 'photos' | 'analysis' | 'answer' | 'voice' | 'variantFor'> {
  /** Chose à faire dont on parle ; absente pour la conversation générale. */
  thread?: { id: string; title: string; context: string }
}

/** Rend l'identifiant de la question dès qu'elle est enregistrée ; l'envoi continue seul. */
export async function sendQuestion(question: NewQuestion): Promise<string> {
  stay()
  const id = await addQuestion(question)
  await deliver(id)
  return id
}

export async function addQuestion({ thread, ...input }: NewQuestion): Promise<string> {
  const id = createId()
  const now = new Date().toISOString()
  await relayDb.transaction('rw', relayDb.messages, relayDb.threads, async () => {
    if (thread) await relayDb.threads.put({ id: thread.id, title: thread.title, updatedAt: now })
    await relayDb.messages.add({
      ...input, thread: thread?.id ?? '', context: thread?.context ?? '', text: input.text.trim().slice(0, MAX_TEXT), id, author: 'moi', createdAt: now,
      status: 'envoi', sentAt: null, error: '', unread: false,
    })
  })
  if (thread?.id !== JARVIS && !input.variantFor) noteSent(id, input.answer?.exerciseId ?? null)
  return id
}

/** Première mesure du temps : les envois déjà faits depuis Travail retrouvent leur heure. */
export async function recallSent(): Promise<void> {
  for (const m of await messagesExcept(JARVIS).toArray()) if (m.author === 'moi' && !m.variantFor) noteSent(m.id, m.answer?.exerciseId ?? null, Date.parse(m.createdAt))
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
    await signedCall(link, 'POST', '/questions', JSON.stringify(questionOf(message)))
    result = { status: 'attente' }
  } catch (cause) {
    result = { status: 'echec', error: cause instanceof RelayError ? cause.message : 'L’envoi a échoué.' }
  }
  await relayDb.messages.where('id').equals(id).modify((current) => {
    // La réponse a pu arriver avant la fin de l'envoi.
    if (current.status === 'envoi') Object.assign(current, result)
  })
}

/** Une photo envoyée dans la discussion est presque toujours une copie : elle a droit à sa fiche. Claude dit si ce n'en est pas une. */
export const expectsReport = ({ answer, photos, analysis }: Pick<ChatMessage, 'answer' | 'photos' | 'analysis'>): boolean => answer !== undefined || (photos.length > 0 && !analysis)

const questionOf = (message: ChatMessage): RelayQuestion => ({
  id: message.id, kind: message.analysis ? 'analyse' : 'question', thread: message.thread, text: message.text, photos: message.photos.length,
  subject: [message.context, message.subject?.content].filter(Boolean).join('\n\n'),
  ...(expectsReport(message) && { report: true }), ...(message.voice && { voice: true }),
})

/** Claude, réveillé d'avance, n'est peut-être jamais arrivé : le relais le réveille de nouveau si personne n'a pris la question. */
export async function nudge(): Promise<void> {
  const link = await relayDb.link.get('app')
  if (!link) return
  for (const message of await relayDb.messages.where('status').equals('attente').toArray()) {
    await signedCall(link, 'POST', '/questions', JSON.stringify(questionOf(message))).catch(() => undefined)
  }
}

export const receiveAnswers = shared(async () => {
  for (;;) {
    const link = await relayDb.link.get('app')
    if (!link) return
    const received = relayAnswerSchema.array().safeParse((await signedCall(link, 'GET', `/reponses?apres=${link.answerCursor ?? 0}`)).reponses)
    if (!received.success) throw new RelayError('Le relais a envoyé des données que cette version ne comprend pas. Mets Majorant à jour.')
    const last = received.data.at(-1)
    if (!last) return
    const proposals = new Map<string, ChatMessage['proposal']>()
    for (const { question } of received.data) {
      if ((await relayDb.messages.get(question))?.analysis) proposals.set(question, await fetchProposal(link, question))
    }
    await relayDb.transaction('rw', relayDb.messages, relayDb.threads, async () => {
      for (const { question, text, createdAt } of received.data) {
        const asked = await relayDb.messages.get(question)
        // Une conversation effacée ne revient pas.
        if (!asked) continue
        const proposal = proposals.get(question)
        // Les pages analysées sont déjà dans la bibliothèque : inutile de les garder en double.
        await relayDb.messages.update(question, { status: 'repondu', error: '', ...(asked.analysis && { photos: [] }), ...((expectsReport(asked) || asked.variantFor) && !asked.report && { filing: new Date().toISOString() }) })
        await relayDb.messages.put({
          id: ANSWER_PREFIX + question, author: 'claude', thread: asked.thread, context: '', text, subject: null, photos: [], createdAt, status: null, sentAt: null, error: '', unread: true,
          ...(proposal && { proposal, analysis: asked.analysis }),
        })
        await relayDb.threads.where('id').equals(asked.thread).modify({ updatedAt: createdAt })
      }
    })
    await updateLink(link, () => ({ answerCursor: last.seq }))
    // La réponse est déjà à l'écran. Ce que Claude a mis dans la liste, ou la fiche, suit aussitôt.
    await syncRelay().catch(() => undefined)
    for (const { question, report } of received.data) if (!report) await relayDb.messages.update(question, { filing: undefined })
  }
})

/** Contenu relevé par Claude, vérifié avant d'être gardé. */
async function fetchProposal(link: RelayLink, question: string): Promise<ChatMessage['proposal']> {
  const parsed = relayProposalSchema.safeParse((await signedCall(link, 'GET', `/propositions/${question}`)).proposition)
  if (!parsed.success) throw new RelayError('Le relais a envoyé des données que cette version ne comprend pas. Mets Majorant à jour.')
  // Les titres servent aussi dans les listes et la notification, où une formule ne s'afficherait pas.
  const knowledge = parsed.data.knowledge.map((k) => ({ ...k, title: plainTitle(k.title) || k.title }))
  const skills = parsed.data.skills.map((s) => ({ ...s, label: plainTitle(s.label) || s.label }))
  const exercises = parsed.data.exercises.map((e) => ({ ...e, title: plainTitle(e.title) || e.title }))
  return knowledge.length + skills.length + exercises.length > 0 ? { knowledge, skills, exercises } : undefined
}

/** La correction est là, Claude remplit encore la fiche. */
export const isFiling = ({ filing }: ChatMessage, now: Date): boolean => filing !== undefined && now.getTime() - Date.parse(filing) < FILING_MS

/**
 * Dernier exercice corrigé aujourd'hui, une fois que Claude a tout rendu : c'est le moment de proposer la suite.
 * Null tant qu'il travaille encore, et le lendemain, où l'accueil reprend la main.
 */
export function justCorrected(messages: ChatMessage[], now: Date): { exerciseId: string; solved: boolean } | null {
  if (messages.some((m) => (isWaiting(m) && !needsRetry(m, now)) || isFiling(m, now))) return null
  const last = messages.filter((m) => m.status === 'repondu' && (m.report ?? m.answer)).at(-1)
  if (!last || toISODate(new Date(last.createdAt)) !== toISODate(now)) return null
  return { exerciseId: (last.report ?? last.answer)!.exerciseId, solved: last.report?.result === 'reussi' && last.report.attemptId !== undefined }
}

/** Rythme des demandes au relais pendant une attente : serré au début, quand la réponse arrive en général. Null : la vérification de chaque minute suffit. */
export function pollDelay(waitedMs: number): number | null {
  if (waitedMs < 90_000) return 1200
  if (waitedMs < LATE_AFTER_MS) return 3000
  return waitedMs < 30 * 60_000 ? 10_000 : null
}

export const isWaiting = (message: ChatMessage): boolean => message.status === 'attente' || message.status === 'envoi'

/** Question à relancer : échec, envoi interrompu ou attente anormalement longue. */
export function needsRetry({ status, sentAt, analysis }: ChatMessage, now: Date): boolean {
  const elapsed = sentAt ? now.getTime() - Date.parse(sentAt) : Infinity
  return status === 'echec' || (status === 'envoi' && elapsed > SENDING_MS) || (status === 'attente' && elapsed > (analysis ? LATE_ANALYSIS_MS : LATE_AFTER_MS))
}

export const markChatRead = (thread: string) => unreadAnswers().and((m) => m.thread === thread).modify({ unread: false })
export const markWorkRead = () => unreadAnswers().and((m) => m.thread !== JARVIS).modify({ unread: false })

/** Le contenu relevé a été ajouté au chapitre. */
export const markProposalAdded = (messageId: string) => relayDb.messages.update(messageId, { added: true })

/** Efface une conversation, ou toutes si aucune n'est précisée. */
export const clearChat = (thread?: string) =>
  relayDb.transaction('rw', relayDb.messages, relayDb.threads, async () => {
    if (thread === undefined) {
      await relayDb.messages.clear()
      await relayDb.threads.clear()
      return
    }
    await messagesOf(thread).delete()
    await relayDb.threads.delete(thread)
  })
/** Efface toutes les discussions de travail. Celle de Jarvis reste. */
export const clearWork = () =>
  relayDb.transaction('rw', relayDb.messages, relayDb.threads, async () => {
    await messagesExcept(JARVIS).delete()
    await relayDb.threads.where('id').notEqual(JARVIS).delete()
  })
