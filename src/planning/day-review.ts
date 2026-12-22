/**
 * Bilan d'une journée et préparation du lendemain. Fonctions pures : seulement des faits notés
 * dans Majorant. Une journée sans trace n'est pas une journée sans travail, et le bilan le dit.
 */
import { addDays, daysBetween, toISODate, type ISODate } from '../domain/dates'
import { errorCategoryLabels } from '../domain/labels'
import type { Deadline, ErrorEntry, Skill, Task, Workspace } from '../domain/schema'
import { errorState } from '../pedagogy/error-cycle'
import { masteryAt } from '../pedagogy/history'
import { isProof, raisedSkills } from '../pedagogy/mastery'
import { causeAdvice } from '../pedagogy/method'
import { pauseReason } from '../pedagogy/session'
import { doneMinutesOn, type WorkItem } from './engine'
import { forecast } from './forecast'
import { slotsOn } from './timetable'

export interface Advice {
  text: string
  to?: { path: string; label: string }
}

export interface DayReview {
  date: ISODate
  minutes: number
  attempts: number
  alone: number
  tasks: Task[]
  /** Compétences montées d'un niveau aujourd'hui. */
  improved: { skill: Skill; level: number }[]
  /** Erreurs du carnet corrigées aujourd'hui, preuves à l'appui. */
  fixed: number
  /** Écart de maîtrise avec la veille, null si rien n'était encore évalué. */
  gain: number | null
  /** Faux si rien n'est noté : on ne sait pas s'il y a eu du travail. */
  noted: boolean
  advice: Advice[]
}

const MAX_ADVICE = 3
const CAUSE_DAYS = 7

export function dayReview(ws: Workspace, today: ISODate): DayReview {
  const attempts = ws.attempts.filter((a) => a.date === today)
  const tasks = ws.tasks.filter((t) => t.completedAt !== null && toISODate(new Date(t.completedAt)) === today)
  const before = { ...ws, attempts: ws.attempts.filter((a) => a.date < today) }
  const improved = raisedSkills(ws, before.attempts)
  const corrected = (state: Workspace) => state.errors.filter((e) => e.skillIds.length > 0 && errorState(e, state).phase === 'corrigee').length
  const [now, yesterday] = [masteryAt(ws, today), masteryAt(ws, addDays(today, -1))]
  const noted = attempts.length + tasks.length > 0
  return {
    date: today, minutes: doneMinutesOn(ws, today), attempts: attempts.length, alone: attempts.filter(isProof).length, tasks, improved, noted,
    fixed: Math.max(0, corrected(ws) - corrected(before)), gain: now === null || yesterday === null ? null : now - yesterday,
    advice: adviceFor(ws, today, noted).slice(0, MAX_ADVICE),
  }
}

/** Conseils du plus précis au plus général, chacun tiré d'un fait noté. */
function adviceFor(ws: Workspace, today: ISODate, noted: boolean): Advice[] {
  const advice: Advice[] = []
  const exam = examTomorrow(ws, today)[0]
  if (exam) advice.push({ text: `${exam.title} demain${exam.time ? `, ${exam.time}` : ''} : revois tes points fragiles, sans rien commencer de nouveau.` })
  if (!noted) {
    advice.push({ text: 'Rien n’est noté aujourd’hui. Si tu as travaillé, note-le : ton programme de demain en tiendra compte.', to: { path: '/travail', label: 'Noter une tâche faite' } })
    return advice
  }
  const paused = ws.skills.filter((s) => pauseReason(s.id, ws.attempts, today) !== null)
  for (const skill of paused) advice.push({ text: `« ${skill.label} » a résisté deux fois : laisse reposer, reprends le cours, elle revient demain.`, to: { path: `/seance/${skill.id}`, label: 'Voir la séance' } })

  const causes = new Map<ErrorEntry['category'], number>()
  for (const a of ws.attempts) if (a.cause && daysBetween(a.date, today) < CAUSE_DAYS && a.date <= today) causes.set(a.cause, (causes.get(a.cause) ?? 0) + 1)
  const [cause, count] = [...causes].sort((a, b) => b[1] - a[1])[0] ?? []
  if (cause && count! >= 2) advice.push({ text: `${errorCategoryLabels[cause]} : ${count} erreurs de ce type en une semaine. La prochaine fois, ${causeAdvice[cause]}`, to: { path: '/progression/erreurs', label: 'Ouvrir le carnet' } })

  const helped = ws.attempts.find((a) => a.date === today && a.targetType === 'exercice' && a.result === 'reussi' && a.autonomy !== 'seul' && !a.skillIds.some((id) => paused.some((s) => s.id === id)))
  if (helped) advice.push({ text: `« ${helped.label} » a demandé de l’aide : refais-le seul dans quelques jours, c’est ce qui prouve que tu sais.` })
  return advice
}

const examTomorrow = (ws: Workspace, today: ISODate): Deadline[] => ws.deadlines.filter((d) => d.date === addDays(today, 1) && d.kind !== 'autre')

/** Tâches du jour que l'on peut repousser. Une tâche due aujourd'hui n'en est pas : elle serait en retard demain. */
export function movableTasks(ws: Workspace, items: WorkItem[], today: ISODate): WorkItem[] {
  const due = new Map(ws.tasks.map((t) => [t.id, t.dueDate]))
  const canWait = (date: ISODate | null | undefined) => !date || date > today
  return items.filter((i) => i.source === 'task' && canWait(due.get(i.refId)) && canWait(i.dueDate))
}

export interface Tomorrow {
  date: ISODate
  /** Premier et dernier cours, null sans cours prévu. */
  classes: { start: string; end: string } | null
  exams: Deadline[]
  items: WorkItem[]
  minutes: number
}

export function tomorrowOf(ws: Workspace, now: Date): Tomorrow {
  const day = forecast(ws, now, 2)[1]!
  const classes = slotsOn(day.date, ws.slots, ws.settings.weekAReference).filter((s) => s.kind !== 'etude')
  return {
    date: day.date,
    classes: classes.length > 0 ? { start: classes[0]!.start, end: classes.map((s) => s.end).sort().at(-1)! } : null,
    exams: examTomorrow(ws, toISODate(now)),
    items: day.items,
    minutes: day.minutes,
  }
}

/** Le soir venu, l'accueil cesse de proposer du travail. Avant 5 h, la nuit appartient encore à la veille. */
export const isLate = (now: Date) => now.getHours() * 60 + now.getMinutes() >= 22 * 60 + 30 || now.getHours() < 5
