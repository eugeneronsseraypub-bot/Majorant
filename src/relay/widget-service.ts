/** Widgets de l'iPhone : script à coller dans l'app Scriptable, avec un accès en lecture propre à cet appareil. */
import { relayDb } from '../data/relay-db'
import script from '../widgets/iphone.js?raw'
import { RelayError, signedCall } from './relay-service'

export interface WidgetAccess {
  createdAt: string
  /** Dernière lecture par un widget. null : le script n'a encore jamais été lancé. */
  readAt: string | null
}

/** Dernier changement de dessin du script. À avancer avec lui : un script plus ancien reste valable, mais garde l'ancien aspect. */
const DESIGNED_AT = '2026-12-23T11:30:00.000Z'
export const widgetsOutdated = (access: WidgetAccess) => Date.parse(access.createdAt) < Date.parse(DESIGNED_AT)

async function currentLink() {
  const link = await relayDb.link.get('app')
  if (!link) throw new RelayError('Aucun relais connecté.')
  return link
}

export async function widgetAccess(): Promise<WidgetAccess | null> {
  const { widgets } = (await signedCall(await currentLink(), 'GET', '/widgets')) as { widgets: { cree_le: string; vu_le: string | null } | null }
  return widgets && { createdAt: widgets.cree_le, readAt: widgets.vu_le }
}

/** Le jeton n'existe que dans le script rendu : ni la base de l'appareil, ni le relais ne le gardent. L'ancien script cesse de marcher. */
export async function createWidgetScript(): Promise<string> {
  const link = await currentLink()
  const { jeton } = await signedCall(link, 'POST', '/widgets', '{}')
  if (typeof jeton !== 'string' || !/^[0-9a-f]{64}$/.test(jeton)) throw new RelayError('Le relais ne répond pas correctement.')
  // Les images ne servent qu'ici : chargées à la demande.
  const { default: images } = await import('../widgets/fonds.json')
  return script.replace('__IMAGES__', JSON.stringify(images)).replace('__ADRESSE__', link.url).replace('__JETON__', jeton)
}

export async function stopWidgets(): Promise<void> {
  await signedCall(await currentLink(), 'POST', '/widgets/arret', '{}')
}
