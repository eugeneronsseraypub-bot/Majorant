/**
 * Ce que les widgets de l'iPhone montrent aujourd'hui et les deux jours suivants.
 * Un widget ne calcule rien : sans cette avance, il serait vide chaque matin avant l'ouverture de Majorant.
 */
import { addDays, bindPunctuation, toISODate, type ISODate } from '../domain/dates'
import type { Workspace } from '../domain/schema'
import { masteryOf } from '../pedagogy/mastery'
import { buildDayPlan } from './engine'
import { quoteFor, type DayQuote } from './quotes'
import { writtenQuoteLine, type Voice } from './voice'

const DAYS_AHEAD = 2

export interface WidgetDay {
  date: ISODate
  /** Première mission du plan ; null : rien à faire ce jour-là. */
  mission: { quoi: string; minutes: number; matiere: string | null } | null
  minutes_faites: number
  /** Travail restant du plan, mission comprise. */
  minutes_restantes: number
  /** Rien de ce qu'il a confié : l'écran peut être vu par d'autres. */
  citation: DayQuote
  /** La même citation, pour les scripts collés avant l'arrivée de `citation`. */
  mots: string[]
}

export function widgetDays(ws: Workspace, now: Date, voice: Voice | null = null): WidgetDay[] {
  const today = toISODate(now)
  return Array.from({ length: DAYS_AHEAD + 1 }, (_, i) => {
    const date = addDays(today, i)
    const at = i === 0 ? now : new Date(`${date}T07:00:00`)
    const plan = buildDayPlan(ws, at)
    const first = plan.today[0]
    const { texte, auteur, jarvis } = quoteFor(ws, date)
    const citation = { texte: bindPunctuation(texte), auteur, jarvis: bindPunctuation(writtenQuoteLine(voice, ws, date, texte) ?? jarvis) }
    return {
      date,
      mission: first ? { quoi: first.title, minutes: first.minutes, matiere: ws.subjects.find((s) => s.id === first.subjectId)?.name ?? null } : null,
      minutes_faites: plan.doneMinutes,
      minutes_restantes: plan.plannedMinutes,
      citation,
      mots: Array.from({ length: 3 }, () => `${citation.texte} (${citation.auteur})`),
    }
  })
}

/** Maîtrise des chapitres commencés, en %, et points gagnés ou perdus sur sept jours. Null sans aucun essai. */
export function overallProgress(ws: Workspace, today: ISODate): { pct: number; semaine: number } | null {
  const started = new Set(ws.chapters.filter((c) => c.status !== 'a_venir').map((c) => c.id))
  const skills = ws.skills.filter((s) => started.has(s.chapterId))
  const percent = (value: number | null) => (value === null ? null : Math.round(value * 100))
  const pct = percent(masteryOf(skills, ws.attempts))
  if (pct === null) return null
  const before = percent(masteryOf(skills, ws.attempts.filter((a) => a.date < addDays(today, -6)))) ?? 0
  return { pct, semaine: pct - before }
}
