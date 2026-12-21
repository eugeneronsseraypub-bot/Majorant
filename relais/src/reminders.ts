/** Notification du soir : l'application prépare le texte, le relais l'envoie à l'heure choisie. Claude n'est pas réveillé. */
import { relayReminderSchema, type RelayReminder } from '../../src/domain/relay'
import { HttpError, type Env } from './common'
import { isPushAddress, push, publicKey } from './push'

const TIME_ZONE = 'Europe/Paris'
/** Un envoi manqué est retenté pendant ce délai, puis abandonné : un rappel à minuit ne sert à rien. */
const LATE_MINUTES = 90

const parisFormat = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** Date et heure civiles à Paris, heure d'été comprise. */
export function parisTime(date: Date): { day: string; minutes: number } {
  const parts = parisFormat.formatToParts(date)
  const value = (type: string) => parts.find((p) => p.type === type)!.value
  return { day: `${value('year')}-${value('month')}-${value('day')}`, minutes: Number(value('hour')) * 60 + Number(value('minute')) }
}

export const reminderKey = (env: Env) => ({ cle: publicKey(env) })

/** Abonne l'appareil, ou remplace son programme. */
export async function saveReminder(body: unknown, device: string, env: Env): Promise<{ etat: 'programme' }> {
  publicKey(env)
  const parsed = relayReminderSchema.safeParse(body)
  if (!parsed.success || !isPushAddress(parsed.data.address)) throw new HttpError(400, 'Demande de notification invalide.')
  const { address, p256dh, auth, time, until, messages } = parsed.data
  await env.DB.prepare(
    `INSERT INTO rappels (appareil, adresse, cle_publique, cle_auth, heure, jusqu_au, messages) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (appareil) DO UPDATE SET adresse = excluded.adresse, cle_publique = excluded.cle_publique, cle_auth = excluded.cle_auth,
       heure = excluded.heure, jusqu_au = excluded.jusqu_au, messages = excluded.messages`,
  )
    .bind(device, address, p256dh, auth, time, until, JSON.stringify(messages))
    .run()
  return { etat: 'programme' }
}

export async function stopReminder(device: string, env: Env): Promise<object> {
  await env.DB.prepare('DELETE FROM rappels WHERE appareil = ?').bind(device).run()
  return {}
}

interface ReminderRow {
  appareil: string
  adresse: string
  cle_publique: string
  cle_auth: string
  heure: string
  jusqu_au: string
  messages: string
  envoye_le: string | null
}

const subscriptionOf = (row: ReminderRow) => ({ address: row.adresse, p256dh: row.cle_publique, auth: row.cle_auth })

/** Envoi immédiat, demandé depuis les réglages. */
export async function testReminder(device: string, env: Env): Promise<object> {
  const row = await env.DB.prepare('SELECT * FROM rappels WHERE appareil = ?').bind(device).first<ReminderRow>()
  if (!row) throw new HttpError(404, 'Active d’abord la notification du soir.')
  const message = messageFor(row, parisTime(new Date()).day) ?? { title: 'Majorant', text: 'Rien à travailler ce soir d’après ton programme.' }
  const delivery = await push(subscriptionOf(row), message, env)
  if (delivery === 'envoye') return {}
  if (delivery === 'perdu') await stopReminder(device, env)
  throw new HttpError(502, delivery === 'perdu' ? 'Cet appareil n’accepte plus les notifications. Désactive-les puis réactive-les.' : 'Le service de notification a refusé l’envoi. Réessaie dans un instant.')
}

/** Null s'il n'y a rien à faire ce soir-là : aucune notification. */
function messageFor(row: ReminderRow, day: string): { title: string; text: string } | null {
  if (day > row.jusqu_au) return { title: 'Ton programme du soir', text: 'Ouvre Majorant pour le préparer : il n’a pas été mis à jour depuis une semaine.' }
  const message = (JSON.parse(row.messages) as RelayReminder['messages']).find((m) => m.date === day)
  return message ? { title: message.title, text: message.text } : null
}

/** Appelé toutes les cinq minutes. */
export async function sendReminders(env: Env, now = new Date()): Promise<void> {
  if (!env.VAPID_KEY) return
  const { day, minutes } = parisTime(now)
  const { results } = await env.DB.prepare('SELECT * FROM rappels WHERE envoye_le IS NULL OR envoye_le <> ?').bind(day).all<ReminderRow>()
  for (const row of results) {
    const [hours = 0, rest = 0] = row.heure.split(':').map(Number)
    const late = minutes - (hours * 60 + rest)
    if (late < 0 || late > LATE_MINUTES) continue
    // Réservé avant l'envoi : deux passages simultanés n'envoient qu'une notification.
    const claimed = await env.DB.prepare('UPDATE rappels SET envoye_le = ? WHERE appareil = ? AND (envoye_le IS NULL OR envoye_le <> ?) RETURNING appareil').bind(day, row.appareil, day).first()
    if (!claimed) continue
    const message = messageFor(row, day)
    if (!message) continue
    const delivery = await push(subscriptionOf(row), message, env)
    if (delivery === 'perdu') await stopReminder(row.appareil, env)
    if (delivery === 'echec') await env.DB.prepare('UPDATE rappels SET envoye_le = NULL WHERE appareil = ?').bind(row.appareil).run()
  }
}
