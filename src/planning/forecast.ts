/**
 * Prévision des prochains jours : le travail déjà connu, réparti selon le temps disponible.
 * Fonctions pures. Rien n'est enregistré : tout est recalculé à chaque changement.
 */
import { addDays, clockToMinutes, minutesOfDay, toISODate, type ISODate } from '../domain/dates'
import type { Slot, Workspace } from '../domain/schema'
import { buildDayPlan, type WorkItem } from './engine'
import { slotsOn } from './timetable'

export interface DayForecast {
  date: ISODate
  items: WorkItem[]
  minutes: number
  capacityMinutes: number
}

/** Chaque activité est placée une seule fois, le premier jour où elle tient. */
export function forecast(ws: Workspace, now: Date, days = 7): DayForecast[] {
  const today = toISODate(now)
  const placed = new Set<string>()
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(today, i)
    const [year = 0, month = 1, day = 1] = date.split('-').map(Number)
    const plan = buildDayPlan(ws, i === 0 ? now : new Date(year, month - 1, day), placed)
    for (const item of plan.today) placed.add(item.key)
    return { date, items: plan.today, minutes: plan.plannedMinutes, capacityMinutes: plan.capacityMinutes }
  })
}

/** Range les activités dans les créneaux de travail du jour ; ce qui déborde reste à part. */
export function placeInSlots(ws: Workspace, { date, items }: DayForecast, now: Date): { bySlot: Map<string, WorkItem[]>; rest: WorkItem[] } {
  const minutes = date === toISODate(now) ? minutesOfDay(now) : 0
  const room = slotsOn(date, ws.slots, ws.settings.weekAReference)
    .filter((s) => s.kind === 'etude')
    .map((slot: Slot) => ({ id: slot.id, left: clockToMinutes(slot.end) - Math.max(minutes, clockToMinutes(slot.start)) }))
  const bySlot = new Map<string, WorkItem[]>()
  const rest: WorkItem[] = []
  for (const item of items) {
    const slot = room.find((r) => r.left >= item.minutes)
    if (!slot) {
      rest.push(item)
      continue
    }
    slot.left -= item.minutes
    bySlot.set(slot.id, [...(bySlot.get(slot.id) ?? []), item])
  }
  return { bySlot, rest }
}
