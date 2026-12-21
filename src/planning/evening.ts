/** Message du soir : le programme de la journée, résumé pour une notification. Fonctions pures. */
import { addDays, daysBetween, formatMinutes, toISODate, type ISODate } from '../domain/dates'
import type { Workspace } from '../domain/schema'
import { buildDayPlan, type DayPlan } from './engine'

export interface EveningMessage {
  date: ISODate
  title: string
  text: string
}

/** Jours préparés d'avance : la notification part même si l'application reste fermée. */
export const EVENING_DAYS = 7
const SHOWN = 4
/** Soir sans temps de travail prévu : deux activités proposées, sans obligation. */
const OPTIONAL = 2
const EXAM_DAYS = 7
const MAX_TITLE = 70

const shorten = (text: string) => (text.length > MAX_TITLE ? `${text.slice(0, MAX_TITLE - 1).trimEnd()}…` : text)

function nextExam(ws: Workspace, date: ISODate): string | null {
  const exam = ws.deadlines.find((d) => d.kind !== 'autre' && d.date > date && daysBetween(date, d.date) <= EXAM_DAYS)
  if (!exam) return null
  const days = daysBetween(date, exam.date)
  return `${shorten(exam.title)} ${days === 1 ? 'demain' : `dans ${days} jours`}.`
}

/** Null s'il n'y a rien à faire : mieux vaut aucune notification qu'une notification vide. */
export function eveningMessage(ws: Workspace, plan: DayPlan, date: ISODate): EveningMessage | null {
  const planned = plan.today.length > 0
  const items = planned ? plan.today : plan.later.slice(0, OPTIONAL)
  if (items.length === 0) return null
  const lines = items.slice(0, SHOWN).map((item) => `• ${shorten(item.title)} (${formatMinutes(item.minutes)})`)
  const hidden = items.length - SHOWN
  if (hidden > 0) lines.push(hidden === 1 ? 'et 1 autre' : `et ${hidden} autres`)
  const exam = nextExam(ws, date)
  if (exam) lines.push(exam)
  return { date, title: planned ? `Ce soir : ${formatMinutes(plan.plannedMinutes)} de travail` : 'Ce soir, si tu veux avancer', text: lines.join('\n') }
}

/** Messages des prochains soirs, calculés à l'heure d'envoi, comme si rien n'était fait d'ici là. */
export function eveningMessages(ws: Workspace, now: Date, time: string): EveningMessage[] {
  const today = toISODate(now)
  const [hours = 18, minutes = 0] = time.split(':').map(Number)
  return Array.from({ length: EVENING_DAYS }, (_, i) => addDays(today, i)).flatMap((date) => {
    const [year = 0, month = 1, day = 1] = date.split('-').map(Number)
    const at = new Date(year, month - 1, day, hours, minutes)
    return at < now ? [] : [eveningMessage(ws, buildDayPlan(ws, at), date)].filter((m) => m !== null)
  })
}
