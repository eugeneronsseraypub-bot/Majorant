/**
 * Lien de cet appareil avec le relais et conversation avec Claude, dans une base à part :
 * ni la clé ni la position ne doivent entrer dans une sauvegarde ou passer sur un autre appareil.
 */
import Dexie, { type Table } from 'dexie'
import { useLiveQuery } from 'dexie-react-hooks'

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
}

export interface ChatMessage {
  id: string
  author: 'moi' | 'claude'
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
}

class RelayDatabase extends Dexie {
  link!: Table<RelayLink, string>
  messages!: Table<ChatMessage, string>
  constructor() {
    super('majorant-relais')
    this.version(1).stores({ link: 'id' })
    this.version(2).stores({ messages: 'id, createdAt' })
  }
}

export const relayDb = new RelayDatabase()

/** `undefined` pendant la lecture, `null` si aucun relais n'est connecté. */
export const useRelayLink = (): RelayLink | null | undefined => useLiveQuery(async () => (await relayDb.link.get('app')) ?? null, [])

/** Derniers messages seulement : les photos pèsent en mémoire. Les plus anciens restent enregistrés. */
const SHOWN_MESSAGES = 40
export const useChat = (): ChatMessage[] | undefined => useLiveQuery(async () => (await relayDb.messages.orderBy('createdAt').reverse().limit(SHOWN_MESSAGES).toArray()).reverse(), [])

/** Identifiant d'une réponse, déduit de sa question. Permet de les retrouver sans relire les photos. */
export const ANSWER_PREFIX = 'reponse-'
export const unreadAnswers = () => relayDb.messages.where('id').startsWith(ANSWER_PREFIX).filter((m) => m.unread)
export const useHasUnreadAnswer = (): boolean => useLiveQuery(async () => (await unreadAnswers().count()) > 0, []) ?? false
