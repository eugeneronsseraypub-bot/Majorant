/** Jours où du travail est noté, en semaines complètes. Un jour vide n'est pas forcément un jour sans travail. */
import { addDays, mondayOf, toISODate, type ISODate } from '../domain/dates'
import type { Workspace } from '../domain/schema'

export interface ActivityDay {
  date: ISODate
  /** Essais et tâches terminées ce jour-là. */
  count: number
  future: boolean
}

export function activityWeeks(ws: Workspace, today: ISODate, weeks: number): ActivityDay[][] {
  const counts = new Map<ISODate, number>()
  const add = (date: ISODate) => counts.set(date, (counts.get(date) ?? 0) + 1)
  for (const a of ws.attempts) add(a.date)
  for (const t of ws.tasks) if (t.completedAt) add(toISODate(new Date(t.completedAt)))
  const first = addDays(mondayOf(today), -7 * (weeks - 1))
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const date = addDays(first, w * 7 + d)
      return { date, count: counts.get(date) ?? 0, future: date > today }
    }),
  )
}
