/**
 * Maîtrise au fil du temps, rejouée à partir des essais datés : aucune valeur n'est estimée.
 * Le calcul porte sur les compétences d'aujourd'hui, pour qu'un cours ajouté ne fasse pas chuter la courbe.
 */
import { addDays, type ISODate } from '../domain/dates'
import type { Skill, Workspace } from '../domain/schema'
import { masteryOf, skillMastery, SOLID_LEVEL } from './mastery'

export type Period = 'semaine' | 'mois' | 'annee'
export interface HistoryPoint {
  date: ISODate
  /** Entre 0 et 1, null avant le premier essai. */
  value: number | null
}
export interface MasteryHistory {
  points: HistoryPoint[]
  value: number | null
  /** Écart avec le début de la période, null s'il n'y avait encore aucun essai. */
  delta: number | null
}
type Source = Pick<Workspace, 'chapters' | 'skills' | 'attempts'>

/** Maîtrise de toutes les compétences vues en classe, d'après les essais faits jusqu'à cette date. */
export function masteryAt(ws: Source, date: ISODate): number | null {
  const open = new Set(ws.chapters.filter((c) => c.status !== 'a_venir').map((c) => c.id))
  return masteryOf(ws.skills.filter((s) => open.has(s.chapterId)), ws.attempts.filter((a) => a.date <= date))
}

/** Fin de chaque mois depuis la rentrée de septembre, puis aujourd'hui. */
function schoolYear(today: ISODate): ISODate[] {
  const [year, month] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))]
  const passed = month >= 9 ? month - 9 : month + 3
  const start = month >= 9 ? year : year - 1
  const ends = Array.from({ length: passed }, (_, i) => {
    const next = 9 + i + 1
    const first = `${start + Math.floor((next - 1) / 12)}-${String(((next - 1) % 12) + 1).padStart(2, '0')}-01`
    return addDays(first, -1)
  })
  return [...ends, today]
}

export function periodDates(period: Period, today: ISODate): ISODate[] {
  if (period === 'annee') return schoolYear(today)
  const [count, step] = period === 'semaine' ? [7, 1] : [8, 4]
  return Array.from({ length: count }, (_, i) => addDays(today, (i - count + 1) * step))
}

export function masteryHistory(ws: Source, today: ISODate, period: Period): MasteryHistory {
  const points = periodDates(period, today).map((date) => ({ date, value: masteryAt(ws, date) }))
  const [first, last] = [points[0]!.value, points.at(-1)!.value]
  return { points, value: last, delta: first === null || last === null || points.length < 2 ? null : last - first }
}

/** Compétences solides, preuves à l'appui, les mieux établies d'abord. */
export function strengths(ws: Pick<Workspace, 'skills' | 'attempts'>): { skill: Skill; level: number }[] {
  return ws.skills
    .map((skill) => ({ skill, level: skillMastery(skill.id, ws.attempts).level }))
    .filter(({ level }) => level >= SOLID_LEVEL)
    .sort((a, b) => b.level - a.level)
}
