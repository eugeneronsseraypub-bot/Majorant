/**
 * Équilibre entre le cours et les exercices sur sept jours, d'après ce qui est noté.
 * Le programme s'en sert pour corriger la trajectoire : ce qui a pris trop de place passe après.
 */
import { addDays, daysBetween, toISODate, type ISODate } from '../domain/dates'
import type { Workspace } from '../domain/schema'
import { RECALL_MINUTES, STAGE_MINUTES } from '../pedagogy/durations'

const DAYS = 7
/** En dessous, la semaine est trop courte pour en tirer une tendance. */
const ENOUGH_MINUTES = 60
const TOLERANCE = 0.15
/** Un tiers de cours, deux tiers d'exercices ; moitié-moitié juste avant une khôlle. */
const COURSE_SHARE = 1 / 3
const KHOLLE_SHARE = 1 / 2
export const KHOLLE_SOON_DAYS = 3

export interface Balance {
  course: number
  practice: number
  /** Part du cours, entre 0 et 1 ; null si trop peu de travail est noté. */
  share: number | null
  target: number
  state: 'equilibre' | 'trop_de_cours' | 'trop_d_exercices' | 'inconnu'
}

export const kholleSoon = (ws: Pick<Workspace, 'deadlines'>, today: ISODate) =>
  ws.deadlines.find((d) => d.kind === 'colle' && d.date >= today && daysBetween(today, d.date) <= KHOLLE_SOON_DAYS)

export function balanceOf(ws: Workspace, today: ISODate): Balance {
  const from = addDays(today, 1 - DAYS)
  const recent = (date: ISODate) => date >= from && date <= today
  let course = 0
  let practice = 0
  const kinds = new Map(ws.knowledge.map((k) => [k.id, k.kind]))
  for (const a of ws.attempts) {
    if (!recent(a.date)) continue
    if (a.targetType === 'connaissance') course += a.minutes ?? RECALL_MINUTES[kinds.get(a.targetId) ?? 'definition']
    else practice += a.minutes ?? a.targetMinutes ?? STAGE_MINUTES[a.stage]
  }
  for (const t of ws.tasks) {
    if (t.completedAt === null || !recent(toISODate(new Date(t.completedAt)))) continue
    const minutes = t.spentMinutes ?? t.estimatedMinutes
    if (t.kind === 'cours' || t.kind === 'colle') course += minutes
    else if (t.kind === 'td' || t.kind === 'dm' || t.kind === 'ds') practice += minutes
  }
  const total = course + practice
  const target = kholleSoon(ws, today) ? KHOLLE_SHARE : COURSE_SHARE
  if (total < ENOUGH_MINUTES) return { course, practice, share: null, target, state: 'inconnu' }
  const share = course / total
  return { course, practice, share, target, state: share > target + TOLERANCE ? 'trop_de_cours' : share < target - TOLERANCE ? 'trop_d_exercices' : 'equilibre' }
}

export const balanceAdvice: Record<Balance['state'], string> = {
  equilibre: 'Bon dosage : on garde ce rythme.',
  trop_de_cours: 'Le cours a pris beaucoup de place : les exercices passent devant.',
  trop_d_exercices: 'Peu de cours récité : quelques énoncés reviennent dans ton programme.',
  inconnu: 'Pas encore assez de travail noté pour juger.',
}
