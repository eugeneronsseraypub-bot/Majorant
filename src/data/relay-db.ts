/**
 * Lien de cet appareil avec le relais et conversation avec Claude, dans une base à part :
 * ni la clé ni la position ne doivent entrer dans une sauvegarde ou passer sur un autre appareil.
 */
import Dexie, { type Table } from 'dexie'
import { useLiveQuery } from 'dexie-react-hooks'
import type { CoachSettings, RelayProposal } from '../domain/relay'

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
  }
}

export const relayDb = new RelayDatabase()

/** `undefined` pendant la lecture, `null` si aucun relais n'est connecté. */
export const useRelayLink = (): RelayLink | null | undefined => useLiveQuery(async () => (await relayDb.link.get('app')) ?? null, [])

/** Derniers messages seulement : les photos pèsent en mémoire. Les plus anciens restent enregistrés. */
const SHOWN_MESSAGES = 40
export const messagesOf = (thread: string) => relayDb.messages.where('[thread+createdAt]').between([thread, Dexie.minKey], [thread, Dexie.maxKey])
export const useChat = (thread: string): ChatMessage[] | undefined =>
  useLiveQuery(async () => {
    return (await messagesOf(thread).reverse().limit(SHOWN_MESSAGES).toArray()).reverse()
  }, [thread])

const SHOWN_THREADS = 30
export const useThreads = (): ChatThread[] => useLiveQuery(() => relayDb.threads.orderBy('updatedAt').reverse().limit(SHOWN_THREADS).toArray(), []) ?? []
export const useChatMessage = (id: string): ChatMessage | null | undefined => useLiveQuery(async () => (await relayDb.messages.get(id)) ?? null, [id])

/** Identifiant d'une réponse, déduit de sa question. Permet de les retrouver sans relire les photos. */
export const ANSWER_PREFIX = 'reponse-'
export const unreadAnswers = () => relayDb.messages.where('id').startsWith(ANSWER_PREFIX).filter((m) => m.unread)
/** Conversations où une réponse attend d'être lue, de la plus ancienne à la plus récente. */
export const useUnreadThreads = (): { thread: string; title: string }[] =>
  useLiveQuery(async () => {
    const threads = [...new Set((await unreadAnswers().toArray()).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((m) => m.thread))]
    return Promise.all(threads.map(async (thread) => ({ thread, title: (await relayDb.threads.get(thread))?.title ?? '' })))
  }, []) ?? []
