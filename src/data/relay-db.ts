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

export const useChat = (): ChatMessage[] | undefined => useLiveQuery(() => relayDb.messages.orderBy('createdAt').toArray(), [])
