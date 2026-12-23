/** Message du soir : le programme de la journée, résumé pour une notification. Fonctions pures. */
import { addDays, daysBetween, formatMinutes, toISODate, type ISODate } from '../domain/dates'
import type { Workspace } from '../domain/schema'
import { closing, moodOf, type Humor } from './cheer'
import { aboutOf } from '../pedagogy/acquaintance'
import type { Demand } from './drive'
import { buildDayPlan, type DayPlan } from './engine'
import type { Voice } from './voice'
import { cheerFor, whySentence } from './word'

export interface EveningMessage {
  date: ISODate
  title: string
  text: string
  slot: 'seance'
  /** Phrase de Jarvis dans ce message, s'il y en a une. */
  said?: string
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
export function eveningMessage(ws: Workspace, plan: DayPlan, date: ISODate, humor: Humor = 1, voice: Voice | null = null, demand: Demand = 2): EveningMessage | null {
  const planned = plan.today.length > 0
  const items = planned ? plan.today : plan.later.slice(0, OPTIONAL)
  if (items.length === 0) return null
  const lines = items.slice(0, SHOWN).map((item) => `• ${shorten(item.title)} (${formatMinutes(item.minutes)})`)
  const hidden = items.length - SHOWN
  if (hidden > 0) lines.push(hidden === 1 ? 'et 1 autre' : `et ${hidden} autres`)
  const exam = nextExam(ws, date)
  const mood = moodOf(ws, date)
  const why = exam ?? whySentence(ws, items[0])
  if (why) lines.push(why)
  const said = planned && mood === 'normal' ? cheerFor(ws, date, 2, true, undefined, voice, demand) : null
  if (said) lines.push(said)
  lines.push(closing('soir', date, humor, mood))
  const { name } = aboutOf(ws)
  const title = planned ? `e soir : ${formatMinutes(plan.plannedMinutes)} de travail` : demand > 1 ? 'e soir, prends de l’avance' : 'e soir, si tu veux avancer'
  return { date, title: `${planned ? '📚' : '🌿'} ${name ? `${name}, c` : 'C'}${title}`, text: lines.join('\n'), slot: 'seance', ...(said && { said }) }
}

/** Le soir même, l'application vient d'être ouverte. Ensuite, elle ignore ce qui a été fait. */
const outdated = (days: number) => (days === 0 ? null : `Programme calculé ${days === 1 ? 'hier' : `il y a ${days} jours`} : ouvre Majorant pour noter ce que tu as déjà fait.`)

/**
 * Messages des prochains soirs, calculés à l'heure d'envoi, comme si rien n'était fait d'ici là.
 * Chaque ouverture de l'application les remplace : un message d'un autre jour que le premier
 * ne part que si elle est restée fermée, et il le dit.
 */
export function eveningMessages(ws: Workspace, now: Date, time: string, humor: Humor = 1, voice: Voice | null = null, demand: Demand = 2): EveningMessage[] {
  const today = toISODate(now)
  const [hours = 18, minutes = 0] = time.split(':').map(Number)
  return Array.from({ length: EVENING_DAYS }, (_, i) => addDays(today, i)).flatMap((date, i) => {
    const [year = 0, month = 1, day = 1] = date.split('-').map(Number)
    const at = new Date(year, month - 1, day, hours, minutes)
    const message = at < now ? null : eveningMessage(ws, buildDayPlan(ws, at), date, humor, voice, demand)
    return message ? [{ ...message, text: [message.text, outdated(i)].filter(Boolean).join('\n') }] : []
  })
}
