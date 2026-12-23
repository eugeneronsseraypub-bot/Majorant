/**
 * Ce que Jarvis apprend de ce que l'étudiant fait : quand il commence, quand il lâche, ce qu'il évite,
 * et quelles phrases l'ont vraiment remis au travail. Rien n'est affirmé sans assez d'exemples.
 * Ce qui n'est pas noté est inconnu : « sans suite » veut dire « rien de noté dans la demi-heure ». Fonctions pures.
 */
import { addDays, minutesOfDay, toISODate, type ISODate } from '../domain/dates'
import type { Signal, StopReason, Workspace } from '../domain/schema'
import { isDayOff } from '../pedagogy/acquaintance'
import { isProof } from '../pedagogy/mastery'

/** Six semaines : assez pour une habitude, assez court pour qu'elle puisse changer. */
const WINDOW_DAYS = 42
const FOLLOW_MS = 30 * 60_000
/** Avant 5 h, la nuit appartient encore à la veille. */
const DAWN = 5 * 60

export type HabitId = 'debut_cours' | 'debut_libre' | 'arret' | 'raison' | 'evite' | 'creneau' | 'durees' | 'messages' | 'retenue'
export interface Habit {
  id: HabitId
  text: string
  /** Sur quoi cela repose : toujours montré à côté. */
  basis: string
}

const times = (n: number) => `${n} fois`
/** Espaces insécables : une heure ne se coupe pas en fin de ligne. */
const clock = (minutes: number) => `${Math.floor(minutes / 60)}\u00a0h\u00a0${String(Math.round(minutes) % 60).padStart(2, '0')}`
const round5 = (n: number) => Math.round(n / 5) * 5
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const half = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2
}
/** Valeur la plus fréquente, et son nombre. */
function most<T>(values: T[]): [T, number] | null {
  const counts = new Map<T, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0] ?? null
}

/** Débuts de travail connus, en millisecondes : minuteurs lancés, essais et tâches, moins leur durée. */
function startsOf(ws: Workspace): number[] {
  return [
    ...ws.signals.filter((s) => s.kind === 'depart').map((s) => Date.parse(s.createdAt)),
    ...ws.attempts.map((a) => Date.parse(a.createdAt) - (a.minutes ?? 0) * 60_000),
    ...ws.tasks.flatMap((t) => (t.completedAt ? [Date.parse(t.completedAt) - (t.spentMinutes ?? 0) * 60_000] : [])),
  ].filter((t) => !Number.isNaN(t))
}

/** Première heure de travail de chaque jour passé, en minutes. Le jour en cours n'est pas fini : il ne compte pas encore. */
function firstStarts(ws: Workspace, today: ISODate): Map<ISODate, number> {
  const first = new Map<ISODate, number>()
  for (const start of startsOf(ws)) {
    const at = new Date(start)
    const [date, minutes] = [toISODate(at), minutesOfDay(at)]
    if (date >= today || date <= addDays(today, -WINDOW_DAYS) || minutes < DAWN) continue
    first.set(date, Math.min(minutes, first.get(date) ?? Infinity))
  }
  return first
}

const MIN_DAYS = 5
/** Heure habituelle du premier travail, en minutes. Null tant que moins de cinq jours sont connus. */
export function usualStart(ws: Workspace, today: ISODate, dayOff: boolean): { minutes: number; days: number } | null {
  const starts = [...firstStarts(ws, today)].filter(([date]) => isDayOff(ws, date) === dayOff).map(([, minutes]) => minutes)
  return starts.length >= MIN_DAYS ? { minutes: round5(median(starts)), days: starts.length } : null
}

const recent = (ws: Workspace, today: ISODate) => ws.signals.filter((s) => s.date > addDays(today, -WINDOW_DAYS) && s.date <= today)

/** Durée au bout de laquelle il arrête d'habitude, en minutes. */
export function usualStop(ws: Workspace, today: ISODate): { minutes: number; stops: number } | null {
  const stops = recent(ws, today).filter((s) => s.kind === 'arret' && s.stayed === false && s.minutes !== null && s.minutes >= 1)
  return stops.length >= MIN_DAYS ? { minutes: Math.round(median(stops.map((s) => s.minutes!))), stops: stops.length } : null
}

export interface Tried {
  text: string
  /** Vrai : il est resté, ou du travail a commencé dans la demi-heure. */
  worked: boolean
  how: 'message' | 'retenue'
  at: string
  slot: Signal['slot']
}
const triedCache = new WeakMap<Workspace, Tried[]>()
/** Chaque phrase dite, avec ce qui a suivi. Un message trop récent n'est pas encore jugé. */
export function triedLines(ws: Workspace, now = Date.now()): Tried[] {
  const known = triedCache.get(ws)
  if (known) return known
  const starts = startsOf(ws)
  const tried = ws.signals.flatMap((s): Tried[] => {
    if ((s.kind === 'arret' || s.kind === 'report') && s.stayed !== null) return [{ text: s.text, worked: s.stayed, how: 'retenue', at: s.createdAt, slot: s.slot }]
    if (s.kind !== 'message') return []
    const at = Date.parse(s.createdAt)
    const worked = starts.some((t) => t > at && t <= at + FOLLOW_MS)
    return !worked && now - at < FOLLOW_MS ? [] : [{ text: s.text, worked, how: 'message', at: s.createdAt, slot: s.slot }]
  })
  triedCache.set(ws, tried)
  return tried
}

const MAX_FAILS = 3
/**
 * Phrases à dire, d'après leurs effets passés : celles qui ont marché reviennent deux fois plus,
 * celles restées trois fois sans effet se retirent. Il en reste toujours au moins deux.
 */
export function provenLines(ws: Workspace, lines: string[]): string[] {
  const tried = triedLines(ws)
  if (tried.length === 0) return lines
  const score = (line: string) => {
    const uses = tried.filter((t) => t.text === line)
    const wins = uses.filter((t) => t.worked).length
    return { wins, fails: uses.length - wins }
  }
  const scored = lines.map((line) => ({ line, ...score(line) }))
  const kept = scored.filter((s) => s.wins > 0 || s.fails < MAX_FAILS)
  const base = kept.length >= 2 ? kept : scored
  const result = base.map((s) => s.line)
  // La reprise se glisse loin de la première : deux fois de suite, elle s'userait.
  base.forEach((s, i) => {
    if (s.wins >= 2 && s.wins >= s.fails) result.splice((i - Math.floor(base.length / 2) + base.length) % base.length, 0, s.line)
  })
  return result
}

export const reasonLabels: Record<StopReason, string> = { fatigue: 'La fatigue', difficulte: 'C’était trop dur', ennui: 'L’ennui', telephone: 'Mon téléphone', imprevu: 'Un imprévu', fini: 'J’avais fini' }
const reasonHabits: Record<StopReason, string> = { fatigue: 'à cause de la fatigue', difficulte: 'quand ça devient difficile', ennui: 'parce que tu t’ennuies', telephone: 'à cause du téléphone', imprevu: 'à cause d’un imprévu', fini: 'parce que tu as fini' }
/** Une vraie réaction, pas un accusé de réception. */
export const reasonReplies: Record<StopReason, string> = {
  fatigue: 'D’accord. Une vraie fatigue, dis-le-moi avec « À plat ». Sinon, dix minutes de pause et on y retourne.',
  difficulte: 'Donc tu as arrêté pile au moment où tu apprenais quelque chose. On y retourne ?',
  ennui: 'Quand on s’ennuie, c’est souvent trop facile. Prends plus dur.',
  telephone: 'Au moins, c’est franc. Mets-le dans une autre pièce, et reprends.',
  imprevu: 'Ça arrive. Je ne le retiens pas contre toi.',
  fini: 'Alors note-le, que ça compte. Et la suite ?',
}

/** Dernier arrêt avant l'objectif resté sans explication, aujourd'hui ou hier. */
export function stopToExplain(ws: Workspace, today: ISODate): Signal | null {
  const stop = ws.signals.filter((s) => s.kind === 'arret' && s.stayed === false && s.date >= addDays(today, -1)).at(-1)
  return stop && !ws.signals.some((s) => s.kind === 'raison' && s.createdAt >= stop.createdAt) ? stop : null
}

const slotLabels: Partial<Record<NonNullable<Signal['slot']>, string>> = { visite: 'un passage en journée', seance: 'le programme du soir', relance: 'une relance du soir', retour: 'un rappel après un arrêt' }
/** Part des messages suivis d'un travail, par moment. */
export function messageEffects(ws: Workspace): { slot: NonNullable<Signal['slot']>; sent: number; followed: number }[] {
  const messages = triedLines(ws).filter((t) => t.how === 'message')
  return (['visite', 'seance', 'relance', 'retour'] as const)
    .map((slot) => ({ slot, sent: messages.filter((m) => m.slot === slot).length, followed: messages.filter((m) => m.slot === slot && m.worked).length }))
    .filter((e) => e.sent > 0)
}

const dayParts = [['le matin', DAWN, 12 * 60], ['l’après-midi', 12 * 60, 18 * 60], ['le soir', 18 * 60, 24 * 60]] as const

/** Habitudes constatées. Sous le seuil, rien : mieux vaut se taire que deviner. */
export function habitsOf(ws: Workspace, today: ISODate): Habit[] {
  const habits: Habit[] = []
  const signals = recent(ws, today)
  for (const [id, off, when] of [['debut_cours', false, 'Les jours de cours'], ['debut_libre', true, 'Les jours sans cours']] as const) {
    const usual = usualStart(ws, today, off)
    if (usual) habits.push({ id, text: `${when}, tu commences vers ${clock(usual.minutes)}.`, basis: `${usual.days} jours notés` })
  }
  const stop = usualStop(ws, today)
  if (stop) habits.push({ id: 'arret', text: `Quand tu arrêtes en route, c’est au bout de ${stop.minutes}\u00a0min environ.`, basis: `${stop.stops} arrêts` })

  const reasons = signals.flatMap((s) => (s.kind === 'raison' && s.reason && s.reason !== 'imprevu' && s.reason !== 'fini' ? [s.reason] : []))
  const reason = most(reasons)
  if (reason && reasons.length >= 4 && reason[1] * 2 >= reasons.length) habits.push({ id: 'raison', text: `Tu arrêtes surtout ${reasonHabits[reason[0]]}.`, basis: `${times(reason[1])} sur ${reasons.length}` })

  const avoided = signals.filter((s) => s.kind === 'evite' && s.text).map((s) => s.text)
  const subject = most(avoided)
  if (subject && avoided.length >= 4 && subject[1] * 2 >= avoided.length) habits.push({ id: 'evite', text: `Quand tu demandes « Autre chose », c’est surtout pour éviter : ${subject[0]}.`, basis: `${times(subject[1])} sur ${avoided.length}` })

  const attempts = ws.attempts.filter((a) => a.date > addDays(today, -WINDOW_DAYS) && a.date <= today)
  const parts = dayParts
    .map(([label, from, to]) => {
      const own = attempts.filter((a) => { const m = minutesOfDay(new Date(a.createdAt)); return a.targetType === 'exercice' && m >= from && m < to })
      return { label, total: own.length, alone: own.filter(isProof).length }
    })
    .filter((p) => p.total >= 8)
    .sort((a, b) => b.alone / b.total - a.alone / a.total)
  const [best, worst] = [parts[0], parts.at(-1)]
  if (best && worst && best.alone / best.total - worst.alone / worst.total >= 0.2) habits.push({ id: 'creneau', text: `Tu réussis plus d’exercices sans aide ${best.label} que ${worst.label}.`, basis: `${best.alone} sur ${best.total}, contre ${worst.alone} sur ${worst.total}` })

  const timed = attempts.filter((a) => a.minutes && a.targetMinutes)
  const ratio = timed.length >= 8 ? median(timed.map((a) => a.minutes! / a.targetMinutes!)) : 1
  if (ratio >= 1.2 || ratio <= 0.8) habits.push({ id: 'durees', text: `Un exercice te prend environ ${ratio.toFixed(1).replace('.', ',')} fois le temps prévu.`, basis: `${timed.length} exercices chronométrés` })

  const effects = messageEffects(ws).filter((e) => e.sent >= 5).sort((a, b) => b.followed / b.sent - a.followed / a.sent)
  const top = effects[0]
  if (top && top.followed > 0) habits.push({ id: 'messages', text: `Ce qui te met le plus souvent au travail, c’est ${slotLabels[top.slot]!}.`, basis: `suivi d’un départ ${times(top.followed)} sur ${top.sent}` })

  const held = triedLines(ws).filter((t) => t.how === 'retenue' && t.text)
  if (held.length >= 5) habits.push({ id: 'retenue', text: `Quand je te retiens, tu restes ${times(held.filter((t) => t.worked).length)} sur ${held.length}.`, basis: `${held.length} tentatives d’arrêt ou de report` })
  return habits
}

/** Juste avant le moment où il lâche d'habitude : une phrase pour passer devant. */
const beforeStopLines = [
  'C’est en général maintenant que ça lâche. Cette fois, tu passes devant.',
  'Je connais ce moment. C’est là que tu pars, d’habitude. Reste.',
  'Encore cinq minutes, et tu auras dépassé l’endroit où tu t’arrêtes toujours.',
]
/** `elapsed` : minutes au minuteur. Null en dehors des quelques minutes qui entourent ce moment. */
export function beforeStop(ws: Workspace, today: ISODate, elapsed: number): string | null {
  const stop = usualStop(ws, today)
  if (!stop || stop.minutes < 8 || Math.abs(elapsed - stop.minutes) > 3) return null
  return beforeStopLines[Number(today.slice(-2)) % beforeStopLines.length]!
}
