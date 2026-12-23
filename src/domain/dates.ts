/**
 * Dates civiles au format AAAA-MM-JJ, toujours en heure locale.
 * Les calculs passent par UTC pour ignorer les changements d'heure.
 */
export type ISODate = string

const pad = (n: number) => String(n).padStart(2, '0')

export function toISODate(date: Date): ISODate {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

const toUTC = (iso: ISODate) => Date.parse(`${iso}T00:00:00Z`)

export function addDays(iso: ISODate, days: number): ISODate {
  return new Date(toUTC(iso) + days * 86_400_000).toISOString().slice(0, 10)
}

/** Nombre de jours de `from` à `to` (négatif si `to` est passé). */
export function daysBetween(from: ISODate, to: ISODate): number {
  return Math.round((toUTC(to) - toUTC(from)) / 86_400_000)
}

/** 1 = lundi … 7 = dimanche. */
export function weekdayOf(iso: ISODate): number {
  return new Date(toUTC(iso)).getUTCDay() || 7
}

export function mondayOf(iso: ISODate): ISODate {
  return addDays(iso, 1 - weekdayOf(iso))
}

/** Semaine A ou B, ou null si l'alternance n'est pas configurée. */
export function weekLetter(iso: ISODate, weekAReference: ISODate | null): 'A' | 'B' | null {
  if (!weekAReference) return null
  const weeks = daysBetween(mondayOf(weekAReference), mondayOf(iso)) / 7
  return weeks % 2 === 0 ? 'A' : 'B'
}

export function clockToMinutes(clock: string): number {
  const [h = 0, m = 0] = clock.split(':').map(Number)
  return h * 60 + m
}

export function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes()
}

// Créer un formateur coûte bien plus cher que s'en servir : le plan du jour écrit des centaines de dates.
const formatter = (options: Intl.DateTimeFormatOptions) => {
  const { format } = new Intl.DateTimeFormat('fr-FR', { ...options, timeZone: 'UTC' })
  return (iso: ISODate) => format(toUTC(iso))
}
const longDate = formatter({ weekday: 'long', day: 'numeric', month: 'long' })
const shortDate = formatter({ day: 'numeric', month: 'short' })
const weekdayName = formatter({ weekday: 'long' })

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export const formatLongDate = (iso: ISODate) => capitalize(longDate(iso))
export const formatShortDate = (iso: ISODate) => shortDate(iso)

/** « Aujourd'hui », « Demain », « Jeudi », « 12 janv. », « En retard de 2 j ». */
export function formatDueDate(iso: ISODate, today: ISODate): string {
  const days = daysBetween(today, iso)
  if (days < 0) return `En retard de ${-days} j`
  if (days === 0) return 'Aujourd’hui'
  if (days === 1) return 'Demain'
  if (days < 7) return capitalize(weekdayName(iso))
  return formatShortDate(iso)
}

/** Typographie française : le deux-points et ses semblables restent attachés au mot qui précède. */
export const bindPunctuation = (text: string) => text.replace(/ ([:;?!»])/g, '\u00a0$1').replace(/« /g, '«\u00a0')

export function formatMinutes(total: number): string {
  const minutes = Math.round(total)
  if (minutes < 60) return `${minutes} min`
  const rest = minutes % 60
  return rest === 0 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 60)} h ${pad(rest)}`
}

/** Le soir venu, plus rien ne pousse au travail : le sommeil passe d'abord. Avant 5 h, la nuit appartient encore à la veille. */
export const isLate = (now: Date) => minutesOfDay(now) >= 22 * 60 + 30 || now.getHours() < 5
