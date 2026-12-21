/**
 * Lien de cet appareil avec le relais, dans une base à part : ni la clé ni la position
 * ne doivent entrer dans une sauvegarde ou passer sur un autre appareil.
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
  lastSyncAt: string | null
  /** Titres reçus et pas encore signalés comme vus. */
  unseen: string[]
}

class RelayDatabase extends Dexie {
  link!: Table<RelayLink, string>
  constructor() {
    super('majorant-relais')
    this.version(1).stores({ link: 'id' })
  }
}

export const relayDb = new RelayDatabase()

/** `undefined` pendant la lecture, `null` si aucun relais n'est connecté. */
export const useRelayLink = (): RelayLink | null | undefined => useLiveQuery(async () => (await relayDb.link.get('app')) ?? null, [])
