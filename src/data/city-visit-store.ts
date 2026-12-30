/** Visites de la ville, propres à cet appareil : temps passé aujourd'hui, et dernière nuit déjà racontée. */
import type { ISODate } from '../domain/dates'

const KEY = 'majorant-ville'

interface Visits {
  date: ISODate | null
  seconds: number
  /** Dernier rapport de nuit lu. */
  report: ISODate | null
  /** Rappel des dix minutes déjà montré ce jour-là. */
  told: ISODate | null
  /** Dernier niveau de la ville déjà fêté. */
  rank: number
}
const none: Visits = { date: null, seconds: 0, report: null, told: null, rank: 1 }

function load(): Visits {
  try {
    return { ...none, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Visits>) }
  } catch {
    return none
  }
}
function save(change: Partial<Visits>) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...load(), ...change }))
  } catch {
    // Stockage interdit : le rapport de la nuit reviendra, rien de plus.
  }
}

export const VISIT_SECONDS = 10 * 60

/** Ajoute du temps passé ; vrai une seule fois par jour, quand les dix minutes sont atteintes. */
export function spendTime(today: ISODate, seconds: number): boolean {
  const seen = load()
  const total = (seen.date === today ? seen.seconds : 0) + seconds
  const reached = total >= VISIT_SECONDS && seen.told !== today
  save({ date: today, seconds: total, ...(reached && { told: today }) })
  return reached
}
export const reportSeen = (date: ISODate) => load().report === date
export const markReport = (date: ISODate) => save({ report: date })
export const rankSeen = () => load().rank
export const markRank = (rank: number) => save({ rank })
