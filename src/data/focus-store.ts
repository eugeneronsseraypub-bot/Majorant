/**
 * Minuteur de la mission en cours, propre à cet appareil. Il garde l'heure de départ et non un
 * décompte : iOS suspend l'application, le temps écoulé reste juste au retour.
 */
import { useSyncExternalStore } from 'react'
import { isBlocked, noteBlocked, wantsGuard } from './launch-store'
import { noteSignal } from './signals'
import { noteSpan } from './work-time'

export interface FocusTimer {
  /** « task:<id> » ou « exercise:<id> ». */
  key: string
  title: string
  method: string
  /** Durée visée, si elle est connue. */
  minutes: number | null
  /** Millisecondes comptées avant la dernière reprise. */
  elapsed: number
  /** Heure de la dernière reprise ; null en pause. */
  startedAt: number | null
  /** Écran où revenir ensuite. */
  back: string
  /** Départ de cinq minutes en cours : le compte à rebours remplace le chronomètre. */
  launch?: boolean
  /** Les cinq minutes sont faites et comptées. */
  launched?: boolean
  /** A ouvert l'exemple corrigé : l'exercice ne compte plus comme fait seul. */
  hint?: boolean
  /** A ouvert le corrigé de l'exercice lui-même. */
  corrected?: boolean
  /** Rappeler l'Accès guidé avant de commencer. */
  guard?: boolean
  /** Premier geste, et ce qu'il faut écrire de mémoire. */
  first?: string
  points?: string[]
}

const KEY = 'majorant-focus'
const CHANGE = 'majorant-focus'
/** Au-delà, le minuteur a sans doute été oublié : sa durée ne veut plus rien dire. */
const FORGOTTEN_MS = 3 * 60 * 60_000
/** Un départ jamais arrivé au bout devant l'écran : au-delà, il a été abandonné. */
const ABANDONED_MS = 20 * 60_000

export const elapsedMs = (timer: FocusTimer, now: number) => timer.elapsed + (timer.startedAt === null ? 0 : Math.max(0, now - timer.startedAt))
export const isForgotten = (timer: FocusTimer, now: number) => elapsedMs(timer, now) > (timer.launch && !timer.launched ? ABANDONED_MS : FORGOTTEN_MS)
/** Durée à noter, en minutes entières ; null si elle n'est pas fiable. */
export const workedMinutes = (timer: FocusTimer, now: number) => (isForgotten(timer, now) ? null : Math.max(1, Math.round(elapsedMs(timer, now) / 60_000)))

/** Minutes de la portion en cours, pas encore gardées. */
export const runningMinutes = (timer: FocusTimer, now: number) => (timer.startedAt === null ? 0 : Math.max(0, Math.floor((now - timer.startedAt) / 60_000)))

/** 125 000 ms → « 2:05 ». Au-delà d'une heure : « 1:02:05 ». */
export function clockOf(ms: number): string {
  const total = Math.floor(ms / 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  const minutes = Math.floor(total / 60)
  return minutes >= 60 ? `${Math.floor(minutes / 60)}:${pad(minutes % 60)}:${pad(total % 60)}` : `${minutes}:${pad(total % 60)}`
}

let cached: { raw: string | null; value: FocusTimer | null } = { raw: null, value: null }
export function loadFocus(): FocusTimer | null {
  const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY)
  if (raw !== cached.raw) {
    let value: FocusTimer | null = null
    try {
      const saved = raw ? (JSON.parse(raw) as FocusTimer) : null
      if (saved && typeof saved.key === 'string' && typeof saved.elapsed === 'number') value = saved
    } catch {
      // Valeur illisible : pas de minuteur, rien d'autre n'en dépend.
    }
    cached = { raw, value }
  }
  return cached.value
}

/** Chaque portion mesurée est gardée, même si l'exercice est quitté sans être rendu : c'est du temps travaillé. */
function save(timer: FocusTimer | null, now = Date.now()) {
  const before = loadFocus()
  if (before?.startedAt && before.startedAt !== timer?.startedAt && now > before.startedAt && !isForgotten(before, now)) noteSpan({ kind: 'chrono', key: before.key, start: before.startedAt, end: now }, `chrono-${before.startedAt}`)
  try {
    if (timer) localStorage.setItem(KEY, JSON.stringify(timer))
    else localStorage.removeItem(KEY)
  } catch {
    // Stockage interdit : la mission se fait sans minuteur.
  }
  window.dispatchEvent(new Event(CHANGE))
}

/** Reprend le minuteur de la même activité, sinon en démarre un nouveau. */
export function startFocus(target: Omit<FocusTimer, 'elapsed' | 'startedAt'>, now = Date.now()) {
  const current = loadFocus()
  const same = current?.key === target.key && !isForgotten(current, now) ? current : null
  // Le départ de cinq minutes l'a déjà rappelé pendant son compte à rebours.
  const guard = same ? same.guard : !target.launch && wantsGuard() && !isBlocked()
  save({ ...target, ...(guard && { guard }), elapsed: same ? elapsedMs(same, now) : 0, startedAt: now, ...(same?.hint && { hint: true }), ...(same?.corrected && { corrected: true }) }, now)
  noteSignal({ kind: 'depart' })
}
export function pauseFocus(now = Date.now()) {
  const timer = loadFocus()
  if (timer) save({ ...timer, elapsed: elapsedMs(timer, now), startedAt: null }, now)
}
export function resumeFocus(now = Date.now()) {
  const timer = loadFocus()
  if (timer && timer.startedAt === null) save({ ...timer, startedAt: now }, now)
}
/** Temps pendant lequel ne pas déranger, en minutes : un minuteur tourne, l'étudiant est au travail. */
export function quietMinutes(now = Date.now()): number {
  const timer = loadFocus()
  if (!timer || timer.startedAt === null || isForgotten(timer, now)) return 0
  return timer.launch ? 6 : Math.max(20, timer.minutes ?? 30)
}
/** Marque les cinq minutes comme faites ; faux si c'était déjà noté. */
export function markLaunched(): boolean {
  const timer = loadFocus()
  if (!timer || timer.launched) return false
  save({ ...timer, launched: true })
  return true
}
/** L'exemple corrigé vient d'être ouvert. */
export function noteHint() {
  const timer = loadFocus()
  if (timer && !timer.hint) save({ ...timer, hint: true })
}
/** Le corrigé de l'exercice vient d'être ouvert. */
export function noteCorrected() {
  const timer = loadFocus()
  if (timer && !timer.corrected) save({ ...timer, corrected: true })
}
/** Réponse au rappel de l'Accès guidé. */
export function answerGuard(done: boolean) {
  if (done) noteBlocked()
  const timer = loadFocus()
  if (timer?.guard) save({ ...timer, guard: false })
}
/** Le même minuteur continue, sans compte à rebours. */
export function endLaunch() {
  const timer = loadFocus()
  if (timer) save({ ...timer, launch: false })
}
export const clearFocus = () => save(null)

const subscribe = (callback: () => void) => {
  window.addEventListener(CHANGE, callback)
  window.addEventListener('storage', callback)
  return () => {
    window.removeEventListener(CHANGE, callback)
    window.removeEventListener('storage', callback)
  }
}
export const useFocus = () => useSyncExternalStore(subscribe, loadFocus, () => null)
