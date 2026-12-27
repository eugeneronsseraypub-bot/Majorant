/** Dernier côté du chat regardé, propre à cet appareil : l'onglet y ramène. */
import { useSyncExternalStore } from 'react'

const KEY = 'majorant-chat'
type Side = 'jarvis' | 'travail'

const listeners = new Set<() => void>()
let side: Side = read()

function read(): Side {
  try {
    return localStorage.getItem(KEY) === 'travail' ? 'travail' : 'jarvis'
  } catch {
    // Stockage interdit : l'onglet ouvre Jarvis.
    return 'jarvis'
  }
}

export function rememberSide(next: Side) {
  if (next === side) return
  side = next
  try {
    localStorage.setItem(KEY, next)
  } catch {
    // Retenu jusqu'à la fermeture seulement.
  }
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export const useLastSide = (): Side => useSyncExternalStore(subscribe, () => side, () => 'jarvis' as const)
