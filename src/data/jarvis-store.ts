/**
 * Réglages et mémoire de la mascotte, propres à cet appareil : discret au lycée sur le téléphone,
 * bavard sur l'ordinateur si on veut. Rien de tout cela n'entre dans une sauvegarde.
 */
import { useSyncExternalStore } from 'react'
import { defaultPrefs, emptyMemory, type MascotMemory, type MascotPrefs, type Tone } from '../pedagogy/mascot'

const PREFS = 'majorant-jarvis-reglages'
const MEMORY = 'majorant-jarvis-memoire'
const CHANGE = 'majorant-jarvis'

function read<T extends object>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? { ...fallback, ...(JSON.parse(raw) as Partial<T>) } : fallback
  } catch {
    return fallback
  }
}
function write(key: string, value: object) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Stockage plein ou interdit : la mascotte oubliera, rien de plus.
  }
  window.dispatchEvent(new Event(CHANGE))
}

let cachedPrefs: { raw: string | null; value: MascotPrefs } | null = null
export function loadPrefs(): MascotPrefs {
  const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(PREFS)
  if (cachedPrefs?.raw !== raw) cachedPrefs = { raw, value: read(PREFS, defaultPrefs) }
  return cachedPrefs.value
}
export const savePrefs = (prefs: MascotPrefs) => write(PREFS, prefs)

export const loadMemory = (): MascotMemory => {
  const memory = read(MEMORY, emptyMemory)
  return { ...memory, feedback: { ...emptyMemory.feedback, ...memory.feedback } }
}
export const saveMemory = (memory: MascotMemory) => {
  try {
    localStorage.setItem(MEMORY, JSON.stringify(memory))
  } catch {
    // Voir write.
  }
}

/** « Ça m'aide » ou « Pas pour moi » : la mascotte privilégie ensuite les tons appréciés. */
export function rateTone(tone: Tone, delta: 1 | -1) {
  const memory = loadMemory()
  saveMemory({ ...memory, feedback: { ...memory.feedback, [tone]: Math.max(-5, Math.min(5, memory.feedback[tone] + delta)) } })
  window.dispatchEvent(new Event(CHANGE))
}

const subscribe = (callback: () => void) => {
  window.addEventListener(CHANGE, callback)
  window.addEventListener('storage', callback)
  return () => {
    window.removeEventListener(CHANGE, callback)
    window.removeEventListener('storage', callback)
  }
}
export const useMascotPrefs = () => useSyncExternalStore(subscribe, loadPrefs, () => defaultPrefs)
