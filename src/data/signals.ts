/**
 * Journal de ce que l'étudiant fait dans Majorant : départs, arrêts, reports, messages reçus.
 * C'est ce dont Jarvis apprend. Il reste sur l'appareil et dans les sauvegardes, et se coupe dans ses réglages.
 */
import { addDays, toISODate } from '../domain/dates'
import { signalSchema, type Signal } from '../domain/schema'
import { db } from './db'
import { createId } from './id'
import { loadPrefs } from './jarvis-store'

/** Quatre mois : au-delà, une habitude n'en est plus une. */
const KEPT_DAYS = 120
/** Boîte où le service worker note les notifications arrivées, application fermée. Voir public/notifications.js. */
const INBOX = 'majorant-recus'

type Seen = { kind: Signal['kind'] } & Partial<Pick<Signal, 'slot' | 'text' | 'stayed' | 'minutes' | 'reason'>>

export async function recordSignal(seen: Seen, at = new Date(), id = createId()): Promise<void> {
  if (loadPrefs().learn === false) return
  const now = at.toISOString()
  await db.transaction('rw', db.signals, db.subjects, async () => {
    // Des essais faits sur la démonstration n'apprennent rien de vrai : ils partiront avec elle.
    const demo = (await db.subjects.filter((s) => s.demo === true).count()) > 0
    await db.signals.put({ slot: null, text: '', stayed: null, minutes: null, reason: null, ...seen, id, date: toISODate(at), createdAt: now, updatedAt: now, ...(demo && { demo }) })
    await db.signals.where('date').below(addDays(toISODate(at), -KEPT_DAYS)).delete()
  })
}
/** Sans attendre : noter ne doit jamais retarder ni empêcher un geste. */
export const noteSignal = (seen: Seen) => void recordSignal(seen).catch(() => undefined)

/** Efface tout ce que Jarvis a observé. Le travail noté n'est pas touché. */
export const forgetSignals = () => db.signals.clear()

/** Range les notifications arrivées depuis la dernière ouverture. */
export async function collectReceived(): Promise<void> {
  if (typeof caches === 'undefined') return
  const box = await caches.open(INBOX)
  for (const request of await box.keys()) {
    const seen = signalSchema.pick({ slot: true, text: true, createdAt: true }).safeParse(await (await box.match(request))?.json().catch(() => null))
    // Effacé d'abord : une boîte illisible ne doit pas être relue sans fin.
    await box.delete(request)
    // L'identifiant vient de l'heure : relue deux fois, une notification ne compte qu'une fois.
    if (seen.success && !Number.isNaN(Date.parse(seen.data.createdAt))) await recordSignal({ kind: 'message', slot: seen.data.slot, text: seen.data.text }, new Date(seen.data.createdAt), `recu-${seen.data.createdAt}`)
  }
}
