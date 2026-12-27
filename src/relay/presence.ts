/**
 * Prévenir Claude dès que l'étudiant commence à écrire, à dicter ou à photographier : il se réveille pendant
 * ce temps, au lieu de cinq secondes après l'envoi. Rien de ce qui est écrit ne part avant « Envoyer ».
 */
import { relayDb } from '../data/relay-db'
import { signedCall } from './relay-service'

/** Claude écoute environ deux minutes. Le relais ignore les annonces en trop. */
const AGAIN_MS = 100_000

let announcedAt = 0
let present = false

async function tell(path: string, body: string): Promise<void> {
  const link = await relayDb.link.get('app')
  if (link) await signedCall(link, 'POST', path, body)
}

/** Une question est partie d'ici : Claude écoutera la suite, jusqu'au départ de l'étudiant. */
export const stay = (): void => {
  present = true
}

export function announce(): void {
  stay()
  if (Date.now() - announcedAt < AGAIN_MS) return
  announcedAt = Date.now()
  // Un relais plus ancien, ou hors ligne : la question réveillera Claude elle-même.
  void tell('/reveil', 'ecrit').catch(() => undefined)
}

/** Passer d'un sujet à l'autre, ou de la feuille de réponse au chat, n'est pas partir. */
const AWAY_MS = 1500
let open = 0
/** Un endroit où il peut écrire est à l'écran. Rend de quoi le signaler fermé. */
export function attend(): () => void {
  open++
  return () => {
    open--
    setTimeout(() => {
      if (open === 0) leave()
    }, AWAY_MS)
  }
}

/** L'étudiant quitte la conversation : Claude cesse d'écouter, au lieu de consommer l'abonnement. */
export function leave(): void {
  if (!present) return
  present = false
  announcedAt = 0
  void tell('/conversation/fin', 'fin').catch(() => undefined)
}
