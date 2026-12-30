/**
 * Départs de cinq minutes menés au bout, et rappel de l'Accès guidé. Propre à cet appareil :
 * un départ montre qu'on s'y est mis, il ne prouve rien et n'entre dans aucune sauvegarde.
 */
import { useSyncExternalStore } from 'react'
import { mondayOf, type ISODate } from '../domain/dates'

const KEY = 'majorant-departs'
const CHANGE = 'majorant-departs'
const KEPT_DAYS = 60

interface Launches {
  days: Record<ISODate, number>
  /** L'étudiant ne veut plus qu'on lui rappelle l'Accès guidé. */
  unguarded: boolean
}
const none: Launches = { days: {}, unguarded: false }

let cached: { raw: string | null; value: Launches } = { raw: null, value: none }
export function loadLaunches(): Launches {
  const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY)
  if (raw !== cached.raw) {
    let value = none
    try {
      if (raw) value = { ...none, ...(JSON.parse(raw) as Partial<Launches>) }
    } catch {
      // Valeur illisible : aucun départ connu.
    }
    cached = { raw, value }
  }
  return cached.value
}
function save(value: Launches) {
  try {
    localStorage.setItem(KEY, JSON.stringify(value))
  } catch {
    // Stockage interdit : le départ se fait, il n'est pas compté.
  }
  window.dispatchEvent(new Event(CHANGE))
}

export function recordLaunch(today: ISODate) {
  const { days, unguarded } = loadLaunches()
  const kept = Object.entries({ ...days, [today]: (days[today] ?? 0) + 1 }).sort(([a], [b]) => a.localeCompare(b)).slice(-KEPT_DAYS)
  save({ unguarded, days: Object.fromEntries(kept) })
}
export const setGuard = (guard: boolean) => save({ ...loadLaunches(), unguarded: !guard })

/** L'Accès guidé n'existe que là. */
const isAppleDevice = () => typeof navigator !== 'undefined' && /iPhone|iPad/.test(navigator.userAgent)
export const wantsGuard = ({ unguarded }: Launches = loadLaunches()) => !unguarded && isAppleDevice()

/**
 * L'étudiant a dit avoir bloqué l'iPhone. Bloqué, on ne peut pas sortir de Majorant : tant que l'application n'a pas
 * quitté l'écran, il l'est encore, et l'exercice suivant ne le redemande pas. Rien ne permet de le vérifier autrement.
 */
let blocked = false
export const isBlocked = () => blocked
export const noteBlocked = () => {
  blocked = true
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') blocked = false
  })
}

export const launchedOn = (day: ISODate, { days }: Launches = loadLaunches()) => (days[day] ?? 0) > 0
export const launchesThisWeek = (today: ISODate, { days }: Launches = loadLaunches()) =>
  Object.entries(days).reduce((sum, [day, count]) => (day >= mondayOf(today) && day <= today ? sum + count : sum), 0)

const subscribe = (callback: () => void) => {
  window.addEventListener(CHANGE, callback)
  window.addEventListener('storage', callback)
  return () => {
    window.removeEventListener(CHANGE, callback)
    window.removeEventListener('storage', callback)
  }
}
export const useLaunches = () => useSyncExternalStore(subscribe, loadLaunches, () => none)
