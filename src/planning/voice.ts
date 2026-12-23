/**
 * Les mots de Jarvis écrits par Claude, et le moment d'en demander de nouveaux.
 * Sans relais, hors ligne ou sans réponse, les phrases préparées de `word.ts` les remplacent. Fonctions pures.
 */
import { addDays, type ISODate } from '../domain/dates'
import type { RelayWords } from '../domain/relay'
import type { DayForm, Workspace } from '../domain/schema'
import { repeats } from '../domain/voice'
import { aboutOf, formOn } from '../pedagogy/acquaintance'
import type { Demand } from './drive'
import { quoteFor } from './quotes'

/** Aujourd'hui et les deux jours suivants : Jarvis a encore ses mots le matin, avant le premier réveil de Claude. */
const VOICE_DAYS = 3
/** Chaque demande consomme l'abonnement de l'étudiant. */
const MAX_PER_DAY = 3
const RETRY_MS = 30 * 60_000

/** Le ton demandé à Claude : le changer fait réécrire les mots déjà rangés. */
const STYLE = 'exigeant'
/** Moments d'une journée : avant le travail, commencé mais trop court, objectif tenu, envie d'arrêter. */
export type Moment = 'morning' | 'afternoon' | 'evening' | 'more' | 'done' | 'quit'

export interface Voice {
  /** Jour de l'écriture et forme connue ce jour-là. */
  date: ISODate
  form: DayForm | null
  days: RelayWords
  quotes: Record<ISODate, string>
}

/** Ce que Jarvis sait de l'étudiant ce jour-là. Si cela change, ses mots sont à réécrire. */
export function basisOf(ws: Workspace, today: ISODate, demand: Demand = 2): string {
  const about = aboutOf(ws)
  return JSON.stringify([STYLE, demand, about.name, about.facts.map((f) => [f.id, f.text]), formOn(about, today), about.holidayUntil, about.portrait?.date, about.refused?.length])
}

/** Une demande par jour, et une de plus quand l'étudiant se confie. */
export function shouldAsk(state: { basis: string; date: ISODate; count: number; failedAt: string | null; pending: { at: string } | null }, ws: Workspace, today: ISODate, now: Date, demand: Demand = 2): boolean {
  const since = (at: string) => now.getTime() - Date.parse(at)
  if ((state.failedAt && since(state.failedAt) < RETRY_MS) || (state.pending && since(state.pending.at) < RETRY_MS)) return false
  if (state.date !== today) return true
  return state.count < MAX_PER_DAY && (state.pending !== null || state.basis !== basisOf(ws, today, demand))
}

/** Demande adressée à Claude : les jours à écrire et la citation prévue pour chacun. Le reste est dans le dossier. */
export function voiceRequest(ws: Workspace, today: ISODate): { text: string; quotes: Record<ISODate, string> } {
  const days = Array.from({ length: VOICE_DAYS }, (_, i) => addDays(today, i)).map((date) => ({ date, ...quoteFor(ws, date) }))
  return {
    text: JSON.stringify({ jours: days.map(({ date, texte, auteur }) => ({ date, citation: texte, auteur })) }),
    quotes: Object.fromEntries(days.map((d) => [d.date, d.texte])),
  }
}

const usable = (text: string | undefined, ws: Workspace) => (text && !repeats(text, aboutOf(ws).facts.map((f) => f.text)) ? text : null)

/** Mot écrit par Claude pour ce moment, ou null. Une mauvaise journée annoncée après l'écriture l'annule. */
export function writtenWord(voice: Voice | null, ws: Workspace, date: ISODate, moment: Moment): string | null {
  const day = voice?.days.find((d) => d.date === date)
  // Sans « more », ces mots datent d'avant l'exigence : ils invitaient à s'arrêter.
  if (!voice || !day?.more) return null
  const form = formOn(aboutOf(ws), date)
  if ((form === 'a_plat' || form === 'stress') && !(voice.date === date && voice.form === form)) return null
  return usable(day[moment], ws)
}

/** Phrase écrite sous la citation du jour, si la citation est bien celle que Claude avait sous les yeux. */
export function writtenQuoteLine(voice: Voice | null, ws: Workspace, date: ISODate, quote: string): string | null {
  return voice?.quotes[date] === quote ? usable(voice.days.find((d) => d.date === date)?.quote, ws) : null
}
