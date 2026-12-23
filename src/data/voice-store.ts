/** Mots de Jarvis écrits par Claude, propres à cet appareil. Hors sauvegarde : ils ne valent que quelques jours. */
import { useSyncExternalStore } from 'react'
import type { ISODate } from '../domain/dates'
import type { DayForm } from '../domain/schema'
import type { Voice } from '../planning/voice'

const KEY = 'majorant-jarvis-mots'
const CHANGE = 'majorant-jarvis-mots'

export interface VoiceRequest {
  id: string
  at: string
  date: ISODate
  form: DayForm | null
  /** Citation prévue pour chaque jour : la phrase écrite dessous ne vaut que pour elle. */
  quotes: Record<ISODate, string>
}
export interface VoiceState {
  voice: Voice | null
  pending: VoiceRequest | null
  /** Ce que Jarvis savait à la dernière demande : si cela change, les mots sont à réécrire. */
  basis: string
  date: ISODate
  /** Demandes faites ce jour-là : chacune consomme l'abonnement. */
  count: number
  /** Essai resté sans succès : pas d'insistance avant un moment. */
  failedAt: string | null
}
export const emptyVoice: VoiceState = { voice: null, pending: null, basis: '', date: '', count: 0, failedAt: null }

let cached: { raw: string | null; value: VoiceState } | null = null
export function loadVoiceState(): VoiceState {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(KEY)
  } catch {
    // Stockage interdit : les phrases préparées d'avance prennent le relais.
  }
  if (!cached || cached.raw !== raw) {
    let value = emptyVoice
    try {
      if (raw) value = { ...emptyVoice, ...(JSON.parse(raw) as Partial<VoiceState>) }
    } catch {
      // Contenu illisible : on repart de rien.
    }
    cached = { raw, value }
  }
  return cached.value
}
export function saveVoiceState(state: VoiceState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    // Voir plus haut.
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CHANGE))
}
const subscribe = (callback: () => void) => {
  window.addEventListener(CHANGE, callback)
  return () => window.removeEventListener(CHANGE, callback)
}
export const useVoiceState = () => useSyncExternalStore(subscribe, loadVoiceState, () => emptyVoice)
