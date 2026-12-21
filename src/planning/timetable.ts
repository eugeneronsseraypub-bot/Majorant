/** Lecture de l'emploi du temps. Fonctions pures. */
import { clockToMinutes, weekdayOf, weekLetter, type ISODate } from '../domain/dates'
import type { Slot } from '../domain/schema'

/** Créneaux d'un jour. Sans alternance configurée, les créneaux A et B sont tous montrés. */
export function slotsOn(date: ISODate, slots: Slot[], weekAReference: ISODate | null): Slot[] {
  const letter = weekLetter(date, weekAReference)
  return slots
    .filter((s) => s.weekday === weekdayOf(date) && (s.week === 'toutes' || letter === null || s.week === letter))
    .sort((a, b) => a.start.localeCompare(b.start))
}

export interface SlotPosition {
  current: Slot | null
  next: Slot | null
}

export function currentAndNext(daySlots: Slot[], minutes: number): SlotPosition {
  return {
    current: daySlots.find((s) => clockToMinutes(s.start) <= minutes && minutes < clockToMinutes(s.end)) ?? null,
    next: daySlots.find((s) => clockToMinutes(s.start) > minutes) ?? null,
  }
}

/** Minutes d'étude restantes dans la journée, ou null si aucun créneau d'étude n'est prévu. */
export function remainingStudyMinutes(daySlots: Slot[], minutes: number): number | null {
  const study = daySlots.filter((s) => s.kind === 'etude')
  if (study.length === 0) return null
  return study.reduce((sum, s) => sum + Math.max(0, clockToMinutes(s.end) - Math.max(minutes, clockToMinutes(s.start))), 0)
}
