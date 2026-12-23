/** Demande à Claude les mots de Jarvis, par le relais, et les range sur l'appareil. Rien sans relais. */
import { createId } from '../data/id'
import { loadPrefs } from '../data/jarvis-store'
import { relayDb } from '../data/relay-db'
import { loadVoiceState, saveVoiceState } from '../data/voice-store'
import type { ISODate } from '../domain/dates'
import { relayWordsSchema, type RelayQuestion } from '../domain/relay'
import type { Workspace } from '../domain/schema'
import { aboutOf, formOn } from '../pedagogy/acquaintance'
import { basisOf, shouldAsk, voiceRequest } from '../planning/voice'
import { syncDossier } from './dossier-service'
import { signedCall } from './relay-service'

export const VOICE_THREAD = 'mots'
let running = false

/** Relève la réponse attendue, puis demande de nouveaux mots s'il le faut. */
export async function syncVoice(ws: Workspace, now: Date, today: ISODate): Promise<void> {
  if (running || loadPrefs().ownWords === false) return
  const link = await relayDb.link.get('app')
  if (!link || running) return
  running = true
  try {
    const { pending } = loadVoiceState()
    if (pending) {
      const { mots } = (await signedCall(link, 'GET', '/mots')) as { mots: { question: string; jours: unknown } | null }
      const days = mots?.question === pending.id ? relayWordsSchema.safeParse(mots.jours) : null
      if (days) {
        const state = loadVoiceState()
        saveVoiceState({ ...state, pending: null, voice: days.success ? { date: pending.date, form: pending.form, days: days.data, quotes: pending.quotes } : state.voice })
      }
    }
    const state = loadVoiceState()
    if (!shouldAsk(state, ws, today, now, loadPrefs().demand)) return
    saveVoiceState({ ...state, failedAt: now.toISOString() })
    // Claude écrit d'après le dossier : il doit être à jour avant son réveil.
    await syncDossier(ws, now, today)
    const id = createId()
    const { text, quotes } = voiceRequest(ws, today)
    const question: RelayQuestion = { id, kind: 'mots', thread: VOICE_THREAD, subject: 'Les mots de Jarvis pour les prochains jours', text, photos: 0 }
    await signedCall(link, 'POST', '/questions', JSON.stringify(question))
    saveVoiceState({
      ...loadVoiceState(), basis: basisOf(ws, today, loadPrefs().demand), failedAt: null, date: today, count: state.date === today ? state.count + 1 : 1,
      pending: { id, at: now.toISOString(), date: today, form: formOn(aboutOf(ws), today), quotes },
    })
  } finally {
    running = false
  }
}
