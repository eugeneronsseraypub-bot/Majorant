/**
 * Temps de travail d'une journée. Fonctions pures.
 *
 * Additionner les durées des exercices oublie tout le reste : la correction qu'on relit, la question qu'on pose, le
 * cours qu'on rouvre, l'exercice repris sans minuteur. On place donc sur la journée tout ce qui est connu (minuteur,
 * écrans de travail, copies envoyées, durées notées) et on mesure les moments couverts, sans rien compter deux fois.
 *
 * Trois règles comblent les trous, et aucune autre :
 * 1. une coupure de dix minutes au plus fait partie du travail ;
 * 2. une copie ou une question envoyée dit ce qui l'a précédée : jusqu'à vingt-cinq minutes sur papier, écran éteint ;
 * 3. lire sans rien noter ne compte qu'à partir de dix minutes.
 *
 * Un trou plus long reste inconnu : il n'est ni compté, ni pris pour une absence de travail.
 */
import { addDays, toISODate, type ISODate } from '../domain/dates'
import type { Span, Workspace } from '../domain/schema'

const MINUTE = 60_000
export const BREAK_MINUTES = 10
export const PAPER_MINUTES = 25
const READING_MINUTES = 10
/** Rouvrir l'appli, photographier, envoyer : au-delà, on sait déjà ce qui se passait avant l'envoi. */
const SENDING_MINUTES = 5

/** Titre d'une séance ajoutée à la main : elle s'ajoute à ce qui est mesuré, elle ne le recouvre pas. */
export const FORGOTTEN_TITLE = 'Travail noté après coup'

export interface WorkBlock {
  start: number
  end: number
}
export interface WorkDay {
  minutes: number
  /** Moments de travail, du plus ancien au plus récent. Le travail ajouté à la main n'a pas d'heure sûre : il n'y est pas. */
  blocks: WorkBlock[]
  /** Minutes ajoutées à la main. */
  added: number
}

interface Note {
  at: number
  /** Durée notée, en millisecondes ; zéro si elle est inconnue. */
  length: number
  key: string
}
interface Day {
  spans: Span[]
  notes: Note[]
  added: { at: number; minutes: number }[]
  closed: number
}

const clampTo = (date: ISODate, at: number) => Math.min(Date.parse(`${date}T23:59:59.999`), Math.max(Date.parse(`${date}T00:00:00`), at))

type Source = Pick<Workspace, 'attempts' | 'reviews' | 'tasks' | 'spans'>
const known = new WeakMap<Source, Map<ISODate, Day>>()
function daysOf(ws: Source): Map<ISODate, Day> {
  const before = known.get(ws)
  if (before) return before
  const days = new Map<ISODate, Day>()
  const on = (date: ISODate): Day => {
    const day = days.get(date) ?? { spans: [], notes: [], added: [], closed: 0 }
    days.set(date, day)
    return day
  }
  // Noté le lendemain, le travail compte pour le soir du jour où il a été fait.
  const note = (date: ISODate, stamp: string, minutes: number, key: string) => on(date).notes.push({ at: clampTo(date, Date.parse(stamp)), length: minutes * MINUTE, key })
  for (const a of ws.attempts) note(a.date, a.createdAt, a.minutes ?? 0, `exercise:${a.targetId}`)
  for (const r of ws.reviews) note(r.date, r.createdAt, r.minutes, '')
  for (const t of ws.tasks) {
    if (t.completedAt === null) continue
    const date = toISODate(new Date(t.completedAt))
    const minutes = t.spentMinutes ?? t.estimatedMinutes
    if (t.title === FORGOTTEN_TITLE) on(date).added.push({ at: Date.parse(t.completedAt), minutes })
    else note(date, t.completedAt, minutes, `task:${t.id}`)
  }
  for (const s of ws.spans) {
    if (s.kind === 'jour') on(s.date).closed = Math.max(on(s.date).closed, s.minutes ?? 0)
    else on(s.date).spans.push(s)
  }
  known.set(ws, days)
  return days
}

interface Trace extends WorkBlock {
  /** Du travail certain : minuteur, envoi ou durée notée. Un écran ouvert ne suffit pas. */
  worked: boolean
  sent: boolean
}
interface Building extends WorkBlock {
  worked: boolean
  /** Heure du premier envoi ; infinie s'il n'y en a pas. */
  sent: number
}

function measure(spans: Span[], notes: Note[]): { length: number; blocks: WorkBlock[] } {
  const traces: Trace[] = spans.map((s) => ({ start: Date.parse(s.start), end: Date.parse(s.end), worked: s.kind !== 'ecran', sent: s.kind === 'envoi' }))
  const timed = new Map<string, number>()
  for (const s of spans) if (s.kind === 'chrono') timed.set(s.key, (timed.get(s.key) ?? 0) + Date.parse(s.end) - Date.parse(s.start))
  // Ce que le minuteur a déjà mesuré ne se compte pas une deuxième fois. Deux durées notées ne se superposent pas non plus :
  // trois copies notées à la suite occupent trois moments.
  let before = Infinity
  for (const { at, length, key } of [...notes].sort((a, b) => b.at - a.at)) {
    const covered = Math.min(length, timed.get(key) ?? 0)
    timed.set(key, (timed.get(key) ?? 0) - covered)
    // Une durée notée est arrondie à la minute.
    const left = length - covered > MINUTE ? length - covered : 0
    const end = left > 0 ? Math.min(at, before) : at
    if (left > 0) before = end - left
    traces.push({ start: end - left, end, worked: true, sent: left === 0 })
  }
  const close: Building[] = []
  for (const t of traces.sort((a, b) => a.start - b.start)) {
    const last = close.at(-1)
    const sent = t.sent ? t.end : Infinity
    if (last && t.start - last.end <= BREAK_MINUTES * MINUTE) Object.assign(last, { end: Math.max(last.end, t.end), worked: last.worked || t.worked, sent: Math.min(last.sent, sent) })
    else close.push({ start: t.start, end: t.end, worked: t.worked, sent })
  }
  const blocks: Building[] = []
  for (const b of close) {
    const last = blocks.at(-1)
    if (last && b.sent - b.start <= SENDING_MINUTES * MINUTE && b.start - last.end <= PAPER_MINUTES * MINUTE) Object.assign(last, { end: b.end, worked: true })
    else blocks.push({ ...b })
  }
  const kept = blocks.filter((b) => b.end > b.start && (b.worked || b.end - b.start >= READING_MINUTES * MINUTE)).map(({ start, end }) => ({ start, end }))
  // Les durées notées à la main sont un minimum, même quand leur heure est mal connue.
  return { length: Math.max(kept.reduce((sum, b) => sum + b.end - b.start, 0), notes.reduce((sum, n) => sum + n.length, 0)), blocks: kept }
}

export function workOn(ws: Source, date: ISODate): WorkDay {
  const day = daysOf(ws).get(date)
  if (!day) return { minutes: 0, blocks: [], added: 0 }
  const { length, blocks } = measure(day.spans, day.notes)
  const added = day.added.reduce((sum, a) => sum + a.minutes, 0)
  return { minutes: Math.max(day.closed, Math.round(length / MINUTE) + added), blocks, added }
}

export const doneMinutesOn = (ws: Source, date: ISODate): number => workOn(ws, date).minutes
export function doneMinutesBetween(ws: Source, from: ISODate, to: ISODate): number {
  let total = 0
  for (let day = from; day <= to; day = addDays(day, 1)) total += doneMinutesOn(ws, day)
  return total
}
/** Plus long moment sans coupure, en minutes. */
export const longestOn = (ws: Source, date: ISODate): number => Math.round(Math.max(0, ...workOn(ws, date).blocks.map((b) => b.end - b.start)) / MINUTE)

/** Exercice rendu sans durée connue. */
const UNTIMED_MINUTES = 20
/** Minutes passées sur des exercices, réussis ou ratés. */
export const practiceMinutesOn = (ws: Pick<Workspace, 'attempts'>, date: ISODate): number =>
  ws.attempts.filter((a) => a.date === date && a.targetType === 'exercice').reduce((sum, a) => sum + (a.minutes ?? a.targetMinutes ?? UNTIMED_MINUTES), 0)

/** La même journée, au fil de l'eau : minutes ajoutées par chaque trace, à l'heure où elle est arrivée. */
export function growthOn(ws: Source, date: ISODate): { at: number; minutes: number }[] {
  const day = daysOf(ws).get(date)
  if (!day) return []
  const arrivals = [...new Set([...day.spans.map((s) => Date.parse(s.end)), ...day.notes.map((n) => n.at)])].sort((a, b) => a - b)
  let total = 0
  const steps = arrivals.map((at) => {
    const { length } = measure(day.spans.filter((s) => Date.parse(s.end) <= at), day.notes.filter((n) => n.at <= at))
    const minutes = Math.max(0, length / MINUTE - total)
    total += minutes
    return { at, minutes }
  })
  if (day.closed > total) steps.push({ at: clampTo(date, Infinity), minutes: day.closed - total })
  return [...steps, ...day.added].filter((s) => s.minutes > 0).sort((a, b) => a.at - b.at)
}

/** Jours dont le détail ne sert plus : seul leur total est gardé, l'application reste rapide toute l'année. */
const DETAIL_DAYS = 21
export function daysToClose(ws: Source, today: ISODate): { date: ISODate; minutes: number; ids: string[] }[] {
  const limit = addDays(today, -DETAIL_DAYS)
  return [...daysOf(ws)].filter(([date, day]) => date < limit && day.spans.length > 0).map(([date, day]) => ({ date, minutes: doneMinutesOn(ws, date), ids: day.spans.map((s) => s.id) }))
}
