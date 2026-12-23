/** Demande de portrait en cours, propre à cet appareil. Le portrait lui-même est dans les réglages, donc dans les sauvegardes. */
import { useSyncExternalStore } from 'react'
import { emptyPortraitState, type PortraitState } from '../planning/portrait'

const KEY = 'majorant-jarvis-portrait'
const CHANGE = 'majorant-jarvis-portrait'

let cached: { raw: string | null; value: PortraitState } | null = null
export function loadPortraitState(): PortraitState {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(KEY)
  } catch {
    // Stockage interdit : pas de portrait automatique, le reste marche.
  }
  if (!cached || cached.raw !== raw) {
    let value = emptyPortraitState
    try {
      if (raw) value = { ...emptyPortraitState, ...(JSON.parse(raw) as Partial<PortraitState>) }
    } catch {
      // Contenu illisible : on repart de rien.
    }
    cached = { raw, value }
  }
  return cached.value
}
export function savePortraitState(state: PortraitState) {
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
export const usePortraitState = () => useSyncExternalStore(subscribe, loadPortraitState, () => emptyPortraitState)
