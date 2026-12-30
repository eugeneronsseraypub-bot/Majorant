/**
 * Lien de cet appareil avec le relais et conversation avec Claude, dans une base à part :
 * ni la clé ni la position ne doivent entrer dans une sauvegarde ou passer sur un autre appareil.
 */
import Dexie, { type Table } from 'dexie'
import { useLiveQuery } from 'dexie-react-hooks'
import type { CoachSettings, RelayProposal, RelayReport } from '../domain/relay'
import type { Attempt } from '../domain/schema'

export interface RelayLink {
  id: 'app'
  url: string
  deviceId: string
  /** Clé non extractible : le navigateur signe avec elle, mais personne ne peut la lire. */
  privateKey: CryptoKey
  /** Dernière action enregistrée sur cet appareil. */
  cursor: number
  /** Dernière réponse du chat enregistrée ; absent sur un lien créé avant le chat. */
  answerCursor?: number
  lastSyncAt: string | null
  /** Titres reçus et pas encore signalés comme vus. */
  unseen: string[]
  /** Notification du soir : heure choisie et dernier programme confié au relais. */
  reminder?: { time: string; sent: string; coach?: CoachSettings }
  /** L'étudiant a refusé la proposition de l'accueil ; les réglages restent disponibles. */
  reminderDeclined?: boolean
  /** Dernier dossier confié à Jarvis, pour ne renvoyer que ce qui change. */
  dossierSent?: string
}

/** Origine d'une page envoyée pour analyse. */
export interface PageSource {
  documentId: string | null
  name: string
  page: number | null
}

/** Réponse à un exercice : ce que seul l'étudiant sait. Claude corrige et remplit le reste de la fiche. */
export interface SentAnswer {
  exerciseId: string
  autonomy: Attempt['autonomy']
  minutes: number | null
}

export interface ChatMessage {
  id: string
  author: 'moi' | 'claude'
  /** Conversation : vide pour la générale, sinon celle d'une chose à faire (voir relay/threads.ts). */
  thread: string
  /** Description de la chose à faire, transmise avec la question. */
  context: string
  text: string
  /** Exercice joint à la question : titre affiché et contenu transmis. */
  subject: { title: string; content: string } | null
  /** JPEG en base64, déjà réduits. */
  photos: string[]
  createdAt: string
  /** État d'une question ; null pour une réponse. */
  status: 'envoi' | 'attente' | 'echec' | 'repondu' | null
  /** Dernier envoi, pour savoir si l'attente est anormale. */
  sentAt: string | null
  error: string
  unread: boolean
  /** Présent sur une demande d'analyse : chapitre visé et origine de chaque page envoyée. */
  analysis?: { chapterId: string; sources: PageSource[] }
  /** Présent sur la réponse à une analyse. `added` : déjà ajouté au chapitre. */
  proposal?: RelayProposal
  added?: boolean
  /** Question dite à voix haute, pendant une conversation. */
  voice?: boolean
  /** Présent quand l'étudiant envoie sa réponse depuis un exercice. */
  answer?: SentAnswer
  /** Exercice dont il lit le corrigé : Claude l'explique et écrit le même avec d'autres valeurs. */
  variantFor?: string
  /** Correction reçue, fiche attendue depuis cette heure. */
  filing?: string
  /**
   * Fiche remplie par Claude. `attemptId` : essai enregistré, il porte l'identifiant de l'action reçue.
   * Absent tant que l'étudiant n'a pas dit s'il avait travaillé seul.
   * `kept` : questions déjà justes, reprises de l'envoi précédent. `next` : fiche suivante, qui complète celle-ci.
   */
  report?: RelayReport & { id: string; exerciseId: string; attemptId?: string; kept?: string[]; next?: string }
}

export interface ChatThread {
  id: string
  title: string
  updatedAt: string
}

class RelayDatabase extends Dexie {
  link!: Table<RelayLink, string>
  messages!: Table<ChatMessage, string>
  /** Conversations propres à une chose à faire. La générale n'y figure pas. */
  threads!: Table<ChatThread, string>
  constructor() {
    super('majorant-relais')
    this.version(1).stores({ link: 'id' })
    this.version(2).stores({ messages: 'id, createdAt' })
    // Une conversation par tâche. Les messages existants restent dans la conversation générale.
    this.version(3)
      .stores({ messages: 'id, createdAt, [thread+createdAt]', threads: 'id, updatedAt' })
      .upgrade((tx) => tx.table('messages').toCollection().modify((m: Partial<ChatMessage>) => Object.assign(m, { thread: '', context: '' })))
    // Retrouver ce qui attend une réponse sans relire les photos.
    this.version(4).stores({ messages: 'id, createdAt, status, filing, [thread+createdAt]' })
  }
}

export const relayDb = new RelayDatabase()

/** Dernière lecture : un écran qui s'ouvre sait tout de suite s'il est connecté, sans changer d'aspect un instant plus tard. */
let knownLink: RelayLink | null | undefined
/** `undefined` pendant la toute première lecture, `null` si aucun relais n'est connecté. */
export const useRelayLink = (): RelayLink | null | undefined => useLiveQuery(async () => (knownLink = (await relayDb.link.get('app')) ?? null), [], knownLink)

/** Derniers messages seulement : les photos pèsent en mémoire. Les plus anciens restent enregistrés. */
const SHOWN_MESSAGES = 40
export const messagesOf = (thread: string) => relayDb.messages.where('[thread+createdAt]').between([thread, Dexie.minKey], [thread, Dexie.maxKey])
export const useChat = (thread: string): ChatMessage[] | undefined =>
  useLiveQuery(async () => {
    return (await messagesOf(thread).reverse().limit(SHOWN_MESSAGES).toArray()).reverse()
  }, [thread])
/** Toutes les discussions sauf une, réunies dans l'ordre où elles ont eu lieu. */
export const messagesExcept = (thread: string) => relayDb.messages.orderBy('createdAt').filter((m) => m.thread !== thread)
export const useChatExcept = (thread: string, shown = true): ChatMessage[] | undefined =>
  useLiveQuery(async () => (shown ? (await messagesExcept(thread).reverse().limit(SHOWN_MESSAGES).toArray()).reverse() : []), [thread, shown])

/** Ce qui attend Claude : l'envoi le plus récent, et s'il manque une fiche. Null si rien n'est attendu. */
export interface Awaited { since: string; filing: boolean }
export const useAwaited = (): Awaited | null =>
  useLiveQuery(async () => {
    const [asked, filing] = await Promise.all([relayDb.messages.where('status').anyOf('attente', 'envoi').toArray(), relayDb.messages.where('filing').above('').toArray()])
    const since = [...asked.map((m) => m.sentAt ?? m.createdAt), ...filing.map((m) => m.filing!)].sort().at(-1)
    return since ? { since, filing: filing.length > 0 } : null
  }, []) ?? null

const SHOWN_THREADS = 30
export const useThreads = (): ChatThread[] => useLiveQuery(() => relayDb.threads.orderBy('updatedAt').reverse().limit(SHOWN_THREADS).toArray(), []) ?? []
export const useChatMessage = (id: string): ChatMessage | null | undefined => useLiveQuery(async () => (await relayDb.messages.get(id)) ?? null, [id])

/** Dernière réponse envoyée pour cet exercice : où la relire, et si elle attend encore sa correction. */
export const useSentAnswer = (exerciseId: string): Pick<ChatMessage, 'id' | 'thread' | 'status' | 'createdAt'> | undefined =>
  useLiveQuery(async () => {
    const sent = await relayDb.messages.filter((m) => m.answer?.exerciseId === exerciseId).toArray()
    const last = sent.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)
    return last && { id: last.id, thread: last.thread, status: last.status, createdAt: last.createdAt }
  }, [exerciseId])

/** Identifiant d'une réponse, déduit de sa question. Permet de les retrouver sans relire les photos. */
export const ANSWER_PREFIX = 'reponse-'
export const unreadAnswers = () => relayDb.messages.where('id').startsWith(ANSWER_PREFIX).filter((m) => m.unread)
/** Conversations où une réponse attend d'être lue, de la plus ancienne à la plus récente. */
export const useUnreadThreads = (): { thread: string; title: string }[] =>
  useLiveQuery(async () => {
    const threads = [...new Set((await unreadAnswers().toArray()).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((m) => m.thread))]
    return Promise.all(threads.map(async (thread) => ({ thread, title: (await relayDb.threads.get(thread))?.title ?? '' })))
  }, []) ?? []
