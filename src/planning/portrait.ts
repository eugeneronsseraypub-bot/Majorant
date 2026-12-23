/**
 * Portrait de l'étudiant par Claude : quand le demander, comment le ranger, comment l'étudiant le corrige.
 * Claude n'est pas entraîné sur lui : il relit chaque semaine un dossier plus riche, avec ce qui a été confirmé ou refusé. Fonctions pures.
 */
import { daysBetween, type ISODate } from '../domain/dates'
import type { RelayPortrait } from '../domain/relay'
import type { About, Portrait, Workspace } from '../domain/schema'
import { aboutOf } from '../pedagogy/acquaintance'
import { notedDays } from '../pedagogy/mascot'

/** En dessous, Claude devinerait. */
const FIRST_DAYS = 3
const EVERY_DAYS = 7
/** Sans rien de nouveau, un portrait ne ferait que se répéter, sur l'abonnement de l'étudiant. */
const NEW_DAYS = 2
const RETRY_MS = 30 * 60_000
const LOST_MS = 24 * 60 * 60_000
const KEPT = 30

export interface PortraitState {
  pending: { id: string; at: string } | null
  failedAt: string | null
  /** Jour de la dernière demande : une par jour au plus, même redemandée à la main. */
  askedOn: ISODate
}
export const emptyPortraitState: PortraitState = { pending: null, failedAt: null, askedOn: '' }

const realDays = (ws: Workspace, today: ISODate) => [...notedDays({ ...ws, attempts: ws.attempts.filter((a) => !a.demo), tasks: ws.tasks.filter((t) => !t.demo) })].filter((d) => d <= today)

/** Ce qui manque avant le prochain portrait, dit à l'étudiant. Null : il peut être écrit. */
export function portraitWait(ws: Workspace, today: ISODate): string | null {
  const about = aboutOf(ws)
  if (!about.name) return 'Dis-lui d’abord comment t’appeler.'
  const days = realDays(ws, today)
  if (!about.portrait) {
    const missing = FIRST_DAYS - days.length
    return missing > 0 ? `Encore ${missing} jour${missing > 1 ? 's' : ''} de travail noté${missing > 1 ? 's' : ''}, et il pourra écrire le premier.` : null
  }
  const { date } = about.portrait
  const left = EVERY_DAYS - daysBetween(date, today)
  if (left > 0) return `Le prochain dans ${left} jour${left > 1 ? 's' : ''}.`
  const fresh = days.filter((d) => d > date).length + about.facts.filter((f) => f.date > date).length
  return fresh >= NEW_DAYS ? null : 'Rien de nouveau depuis le dernier : il attend d’en savoir plus.'
}

/** \`wanted\` : l'étudiant le redemande lui-même, sans attendre la semaine. */
export function shouldDraw(state: PortraitState, ws: Workspace, today: ISODate, now: Date, wanted = false): boolean {
  const since = (at: string) => now.getTime() - Date.parse(at)
  if (state.failedAt && since(state.failedAt) < RETRY_MS && !wanted) return false
  if (state.pending && since(state.pending.at) < LOST_MS) return false
  if (state.askedOn === today) return false
  return wanted ? canRedraw(ws, today) : portraitWait(ws, today) === null
}
/** À la main, il suffit d'avoir de quoi écrire. */
export const canRedraw = (ws: Workspace, today: ISODate) => aboutOf(ws).name !== '' && realDays(ws, today).length >= FIRST_DAYS

/** La demande dit seulement de quand date le précédent : le reste est dans le dossier. */
export const portraitRequest = (ws: Workspace, today: ISODate) => JSON.stringify({ aujourdhui: today, portrait_precedent_du: aboutOf(ws).portrait?.date ?? null })

/** Range un portrait reçu. Un trait déjà refusé n'y revient pas ; un trait confirmé et inchangé le reste. */
export function withPortrait(about: About, written: RelayPortrait, today: ISODate): About {
  const refused = new Set((about.refused ?? []).map((r) => r.text))
  const confirmed = new Set((about.portrait?.traits ?? []).filter((t) => t.confirmed).map((t) => t.text))
  const portrait: Portrait = {
    date: today,
    traits: written.traits.filter((t) => !refused.has(t.text)).map((t) => ({ ...t, confirmed: confirmed.has(t.text) })),
    evolution: written.evolution,
    talk: written.talk,
    questions: written.questions.map((q, i) => ({ id: `claude-${today}-${i + 1}`, ...q })),
  }
  const path = written.evolution ? [...(about.path ?? []).filter((p) => p.date !== today), { date: today, text: written.evolution }].slice(-KEPT) : about.path
  return { ...about, portrait, ...(path && { path }) }
}

/** L'étudiant tranche : « c'est vrai » garde le trait, « c'est faux » le retire pour de bon, avec sa correction s'il en donne une. */
export function judged(about: About, text: string, isTrue: boolean, today: ISODate, truth = ''): About {
  if (!about.portrait) return about
  const { traits } = about.portrait
  if (isTrue) return { ...about, portrait: { ...about.portrait, traits: traits.map((t) => (t.text === text ? { ...t, confirmed: true } : t)) } }
  return {
    ...about,
    portrait: { ...about.portrait, traits: traits.filter((t) => t.text !== text) },
    refused: [...(about.refused ?? []).filter((r) => r.text !== text), { text, truth: truth.trim().replace(/\s+/g, ' ').slice(0, 300), date: today }].slice(-KEPT),
  }
}

/** Efface le portrait, ses questions, son histoire et les traits refusés. Ce que l'étudiant a raconté reste. */
export function withoutPortrait(about: About): About {
  const { portrait: _portrait, refused: _refused, path: _path, ...rest } = about
  return rest
}
