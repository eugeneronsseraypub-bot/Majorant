/** Apparence de l'application, propre à cet appareil : sombre d'office, clair ou accordé au téléphone sur demande. */
import { useSyncExternalStore } from 'react'

export const themes = ['sombre', 'clair', 'auto'] as const
export type Theme = (typeof themes)[number]

const KEY = 'majorant-apparence'
const CHANGE = 'majorant-apparence'

export function loadTheme(): Theme {
  try {
    const saved = localStorage.getItem(KEY)
    return themes.find((t) => t === saved) ?? 'sombre'
  } catch {
    return 'sombre'
  }
}

export function applyAppearance(animations: boolean) {
  const { dataset } = document.documentElement
  dataset.theme = loadTheme()
  dataset.animations = animations ? 'oui' : 'non'
}

export function saveTheme(theme: Theme) {
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    // Stockage interdit : le thème sombre reviendra au prochain démarrage.
  }
  document.documentElement.dataset.theme = theme
  window.dispatchEvent(new Event(CHANGE))
}

const subscribe = (callback: () => void) => {
  window.addEventListener(CHANGE, callback)
  return () => window.removeEventListener(CHANGE, callback)
}
export const useTheme = () => useSyncExternalStore(subscribe, loadTheme, () => 'sombre' as const)
