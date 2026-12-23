/**
 * Notification du soir. L'application calcule le programme des sept prochains soirs et le confie
 * au relais, qui l'envoie à l'heure choisie même si l'application est fermée.
 */
import { quietMinutes } from '../data/focus-store'
import { loadMemory, loadPrefs } from '../data/jarvis-store'
import { launchedOn } from '../data/launch-store'
import { savePortraitState } from '../data/portrait-store'
import { relayDb, type RelayLink } from '../data/relay-db'
import { emptyVoice, loadVoiceState, saveVoiceState } from '../data/voice-store'
import { addDays, toISODate } from '../domain/dates'
import { defaultCoach, type CoachSettings, type RelayReminder } from '../domain/relay'
import type { Workspace } from '../domain/schema'
import { wantedHumor } from '../pedagogy/mascot'
import { coachMessages } from '../planning/coach'
import { EVENING_DAYS, eveningMessages } from '../planning/evening'
import { emptyPortraitState } from '../planning/portrait'
import { disconnectRelay, RelayError, signedCall, updateLink } from './relay-service'
import { stopWidgets } from './widget-service'

export const DEFAULT_TIME = '18:30'

/** « installer » : sur iPhone, les notifications n'existent que dans l'application installée. */
export type ReminderSupport = 'oui' | 'installer' | 'non'
export function reminderSupport(): ReminderSupport {
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return 'oui'
  return /iPhone|iPad/.test(navigator.userAgent) ? 'installer' : 'non'
}

async function currentLink(): Promise<RelayLink> {
  const link = await relayDb.link.get('app')
  if (!link) throw new RelayError('Aucun relais connecté.')
  return link
}

const toBytes = (base64url: string) => Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

async function subscribe(link: RelayLink): Promise<PushSubscription> {
  const registration = await navigator.serviceWorker.getRegistration()
  if (!registration?.active) throw new RelayError('L’application n’est pas encore prête. Ferme-la, rouvre-la, puis réessaie.')
  const existing = await registration.pushManager.getSubscription()
  if (existing) return existing
  const { cle } = await signedCall(link, 'GET', '/rappels')
  if (typeof cle !== 'string') throw new RelayError('Le relais ne répond pas correctement.')
  try {
    return await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(cle) })
  } catch (cause) {
    throw new RelayError('Ce navigateur n’a pas pu activer les notifications.', { cause })
  }
}

async function upload(link: RelayLink, subscription: PushSubscription, ws: Workspace, time: string, coach = link.reminder?.coach ?? defaultCoach): Promise<void> {
  const now = new Date()
  const { demand } = loadPrefs()
  const humor = wantedHumor(loadPrefs(), loadMemory())
  const { voice } = loadVoiceState()
  const { endpoint, keys } = subscription.toJSON()
  if (!endpoint || !keys?.p256dh || !keys.auth) throw new RelayError('Ce navigateur n’a pas pu activer les notifications.')
  const reminder: RelayReminder = {
    address: endpoint, p256dh: keys.p256dh, auth: keys.auth, time,
    until: addDays(toISODate(now), EVENING_DAYS - 1),
    messages: [...eveningMessages(ws, now, time, humor, voice, demand), ...coachMessages(ws, now, time, coach, humor, { launched: launchedOn(toISODate(now)), quietMinutes: quietMinutes(now.getTime()), voice, demand })],
  }
  const sent = JSON.stringify(reminder)
  if (sent !== link.reminder?.sent) await signedCall(link, 'POST', '/rappels', sent)
  await updateLink(link, () => ({ reminder: { time, sent, coach } }))
}

/** À appeler directement depuis un appui : l'iPhone n'affiche sinon pas la demande d'autorisation. */
export async function enableReminder(ws: Workspace, time: string): Promise<void> {
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new RelayError('Notifications refusées. Autorise-les dans les réglages de ton appareil, à la rubrique Notifications, puis réessaie.')
  }
  const link = await currentLink()
  await upload(link, await subscribe(link), ws, time)
}

/** Soirs pour lesquels le relais a réellement quelque chose à envoyer. */
export const eveningsReady = ({ sent }: NonNullable<RelayLink['reminder']>): number => (JSON.parse(sent) as RelayReminder).messages.filter((m) => !m.time).length

/** Messages de Jarvis : matin, relance, bilan. */
export async function changeCoach(ws: Workspace, coach: CoachSettings): Promise<void> {
  const link = await currentLink()
  if (!link.reminder) throw new RelayError('Active d’abord la notification du soir.')
  await upload(link, await subscribe(link), ws, link.reminder.time, coach)
}

/** Met à jour le programme confié au relais, s'il a changé. */
export async function syncReminder(ws: Workspace): Promise<void> {
  const link = await relayDb.link.get('app')
  if (!link?.reminder) return
  if (Notification.permission !== 'granted') {
    await updateLink(link, () => ({ reminder: undefined }))
    return
  }
  await upload(link, await subscribe(link), ws, link.reminder.time)
}

export async function changeReminderTime(ws: Workspace, time: string): Promise<void> {
  const link = await currentLink()
  await upload(link, await subscribe(link), ws, time)
}

/** Notification immédiate, pour vérifier que tout fonctionne. */
export async function testReminder(): Promise<void> {
  await signedCall(await currentLink(), 'POST', '/rappels/essai', '{}')
}

export async function disableReminder(): Promise<void> {
  const link = await currentLink()
  // L'appareil d'abord : même hors ligne, plus aucune notification n'arrive.
  const registration = await navigator.serviceWorker?.getRegistration()
  await (await registration?.pushManager?.getSubscription())?.unsubscribe()
  await updateLink(link, () => ({ reminder: undefined }))
  await signedCall(link, 'POST', '/rappels/arret', '{}')
}

export const declineReminder = () => relayDb.link.update('app', { reminderDeclined: true })

/** Déconnecte l'appareil sans laisser derrière lui de notification programmée ni d'accès pour les widgets. */
export async function disconnectDevice(): Promise<void> {
  if ((await relayDb.link.get('app'))?.reminder) await disableReminder().catch(() => undefined)
  await stopWidgets().catch(() => undefined)
  saveVoiceState(emptyVoice)
  savePortraitState(emptyPortraitState)
  await disconnectRelay()
}
