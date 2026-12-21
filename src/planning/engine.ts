/**
 * Moteur de planification : transforme l'espace de travail en une liste ordonnée
 * de choses à faire. Fonctions pures et déterministes ; chaque élément porte la
 * raison de son rang, affichée telle quelle à l'étudiant.
 */
import { daysBetween, formatDueDate, minutesOfDay, toISODate, weekdayOf, type ISODate } from '../domain/dates'
import type { AttemptStage, Deadline, Task, Workspace } from '../domain/schema'
import type { Recommendation } from '../pedagogy/choice'
import { errorCycle } from '../pedagogy/error-cycle'
import { isWeakChapter } from '../pedagogy/mastery'
import { chapterProgress } from '../pedagogy/progress'
import { ERROR_REVIEW_MINUTES } from '../pedagogy/spaced-repetition'
import { remainingStudyMinutes, slotsOn } from './timetable'

export type WorkSource = 'task' | 'chapter-review' | 'error-review' | 'deadline-prep' | 'practice'

export interface WorkItem {
  key: string
  source: WorkSource
  /** Identifiant de la tâche, du chapitre ou de l'échéance ; vide pour les erreurs groupées. */
  refId: string
  /** Compétence à travailler en séance guidée (source « practice »). */
  skillId?: string
  title: string
  subjectId: string | null
  minutes: number
  score: number
  reason: string
  dueDate: ISODate | null
  inProgress: boolean
  /** À faire aujourd'hui quel que soit le temps disponible. */
  mandatory: boolean
}

export interface DayPlan {
  today: WorkItem[]
  later: WorkItem[]
  /** Temps de travail encore disponible aujourd'hui. */
  capacityMinutes: number
  plannedMinutes: number
  doneMinutes: number
}

/** Jours d'avance avec lesquels une échéance sans tâche associée est signalée. */
const PREPARATION: Record<Deadline['kind'], { days: number; minutes: number }> = {
  ds: { days: 7, minutes: 90 },
  concours: { days: 21, minutes: 120 },
  dm: { days: 7, minutes: 90 },
  colle: { days: 3, minutes: 45 },
  autre: { days: 2, minutes: 30 },
}

/** Durée d'un exercice sans durée visée, selon l'étape. */
const STAGE_MINUTES: Record<AttemptStage, number> = { theorie: 10, comprehension: 10, application: 15, intermediaire: 25, difficile: 40, transversal: 45 }
/** Exercices recommandés par jour : assez pour avancer, sans noyer le travail demandé. */
const DAILY_PRACTICE = 3
const EXAM_HORIZON_DAYS = 7
/** Au programme d'une évaluation proche. */
const EXAM_BONUS = 22

const activityMinutes = (next: Recommendation) =>
  next.type === 'exercice' ? (next.exercise.targetMinutes ?? STAGE_MINUTES[next.exercise.stage]) : next.type === 'connaissance' ? STAGE_MINUTES.theorie : 0

function urgency(days: number): number {
  if (days < 0) return 100 + Math.min(30, -days * 3)
  if (days === 0) return 90
  if (days === 1) return 75
  if (days <= 3) return 55
  if (days <= 7) return 35
  if (days <= 14) return 20
  return 8
}

export function buildWorkItems(ws: Workspace, today: ISODate): WorkItem[] {
  const weights = new Map(ws.subjects.map((s) => [s.id, s.weight]))
  const deadlines = new Map(ws.deadlines.map((d) => [d.id, d]))
  const chapters = new Map(ws.chapters.map((c) => [c.id, c]))
  const importance = (subjectId: string | null) => ((subjectId && weights.get(subjectId)) || 3) * 4 - 12
  const items: WorkItem[] = []

  const taskItem = (task: Task): WorkItem | null => {
    const deadline = task.deadlineId ? deadlines.get(task.deadlineId) : undefined
    // Une échéance déjà passée ne rend plus sa préparation urgente.
    const deadlineDate = deadline && deadline.date >= today ? deadline.date : null
    const due = [task.dueDate, deadlineDate].filter((d): d is string => d !== null).sort()[0] ?? null
    const days = due ? daysBetween(today, due) : null
    const mandatory = days !== null && days <= 0
    if (task.plannedFor && task.plannedFor > today && !mandatory) return null

    let score = days === null ? 10 : urgency(days)
    const plannedToday = task.plannedFor !== null && task.plannedFor <= today
    if (plannedToday) score += 45
    if (task.priority === 'haute') score += 20
    if (task.priority === 'basse') score -= 10
    if (task.status === 'en_cours') score += 15
    const weak = task.chapterId !== null && isWeakChapter(task.chapterId, ws.skills, ws.attempts)
    if (weak) score += 8

    let reason = 'Sans date limite'
    if (due && deadline && due === deadline.date && due !== task.dueDate) {
      reason = `${deadline.title} : ${formatDueDate(due, today).toLowerCase()}`
    } else if (days !== null && due) {
      const when = formatDueDate(due, today)
      reason = days < 0 ? when : `${task.kind === 'dm' ? 'À rendre :' : 'Pour'} ${when.toLowerCase()}`
    } else if (plannedToday) {
      reason = 'Prévu aujourd’hui'
    } else if (weak) {
      reason = 'Chapitre fragile'
    }

    return {
      key: `task:${task.id}`,
      source: 'task',
      refId: task.id,
      title: task.title,
      subjectId: task.subjectId,
      minutes: task.estimatedMinutes,
      score: score + importance(task.subjectId),
      reason,
      dueDate: due,
      inProgress: task.status === 'en_cours',
      mandatory: mandatory || plannedToday,
    }
  }

  for (const task of ws.tasks) {
    if (task.status === 'termine') continue
    const item = taskItem(task)
    if (item) items.push(item)
  }

  const examOn = (chapterId: string) =>
    ws.deadlines.find((d) => d.chapterIds.includes(chapterId) && d.date >= today && daysBetween(today, d.date) <= EXAM_HORIZON_DAYS)

  for (const chapter of chapters.values()) {
    if (!chapter.nextReviewOn || chapter.nextReviewOn > today) continue
    const late = daysBetween(chapter.nextReviewOn, today)
    const exam = examOn(chapter.id)
    items.push({
      key: `chapter:${chapter.id}`,
      source: 'chapter-review',
      refId: chapter.id,
      title: `Réviser : ${chapter.title}`,
      subjectId: chapter.subjectId,
      minutes: 20,
      score: 40 + Math.min(20, late * 3) + (exam ? 25 : 0) + importance(chapter.subjectId),
      reason: exam
        ? `Au programme : ${exam.title}, ${formatDueDate(exam.date, today).toLowerCase()}`
        : late > 0 ? `Révision en retard de ${late} j` : 'Révision espacée',
      dueDate: chapter.nextReviewOn,
      inProgress: false,
      mandatory: false,
    })
  }

  const dueErrors = ws.errors.filter((e) => e.nextReviewOn !== null && e.nextReviewOn <= today)
  if (dueErrors.length > 0) {
    // Un même exercice peut vérifier plusieurs erreurs : il ne compte qu'une fois.
    const work = new Map<string, number>()
    for (const error of dueErrors) {
      const { next } = errorCycle(ws, error, today)
      if (next?.type === 'exercice') work.set(next.exercise.id, activityMinutes(next))
      else work.set(error.id, ERROR_REVIEW_MINUTES)
    }
    const sameSubject = dueErrors.every((e) => e.subjectId === dueErrors[0]!.subjectId)
    items.push({
      key: 'errors',
      source: 'error-review',
      refId: '',
      title: dueErrors.length === 1 ? 'Revoir 1 erreur' : `Revoir ${dueErrors.length} erreurs`,
      subjectId: sameSubject ? dueErrors[0]!.subjectId : null,
      minutes: [...work.values()].reduce((sum, minutes) => sum + minutes, 0),
      score: 42 + (dueErrors.some((e) => e.chapterId !== null && examOn(e.chapterId)) ? EXAM_BONUS : 0),
      reason: 'Carnet d’erreurs',
      dueDate: null,
      inProgress: false,
      mandatory: false,
    })
  }

  items.push(...practiceItems())

  const prepared = new Set(ws.tasks.map((t) => t.deadlineId))
  for (const deadline of ws.deadlines) {
    const days = daysBetween(today, deadline.date)
    const rule = PREPARATION[deadline.kind]
    if (days < 0 || days > rule.days || prepared.has(deadline.id)) continue
    items.push({
      key: `deadline:${deadline.id}`,
      source: 'deadline-prep',
      refId: deadline.id,
      title: `Préparer : ${deadline.title}`,
      subjectId: deadline.subjectId,
      minutes: rule.minutes,
      score: urgency(days) + 5 + importance(deadline.subjectId),
      reason: `${formatDueDate(deadline.date, today)}, aucune tâche prévue`,
      dueDate: deadline.date,
      inProgress: false,
      mandatory: false,
    })
  }

  return items.sort(byScore)

  /** Prochaine activité des chapitres commencés, un par chapitre et par jour, les plus utiles seulement. */
  function practiceItems(): WorkItem[] {
    const practised = new Set(ws.attempts.filter((a) => a.date === today).map((a) => a.chapterId))
    const candidates: WorkItem[] = []
    for (const chapter of ws.chapters) {
      if (chapter.status === 'a_venir' || practised.has(chapter.id)) continue
      const progress = chapterProgress(ws, chapter.id, today)
      const { next } = progress
      // Une erreur due a déjà sa ligne ; un exercice qui manque n'est pas un travail à planifier.
      if (!next || next.type === 'a_ajouter' || (next.error?.nextReviewOn && next.error.nextReviewOn <= today)) continue
      const skill = next.type === 'exercice' ? next.skill : null
      const exam = examOn(chapter.id)
      const failed = progress.skills.some((s) => s.skill.id === skill?.id && s.mastery.failedStage !== null)
      candidates.push({
        key: `practice:${chapter.id}`,
        source: 'practice',
        refId: chapter.id,
        ...(skill && { skillId: skill.id }),
        title: next.type === 'connaissance' ? `Réciter : ${next.item.title}` : `S’exercer : ${skill?.label ?? next.exercise.title}`,
        subjectId: chapter.subjectId,
        minutes: activityMinutes(next),
        score: 24 + (exam ? EXAM_BONUS : 0) + (failed ? 8 : 0) + (chapter.status === 'en_cours' ? 4 : 0) + importance(chapter.subjectId),
        reason: exam ? `Au programme : ${exam.title}, ${formatDueDate(exam.date, today).toLowerCase()}` : failed ? 'Échec à rattraper' : chapter.title,
        dueDate: null,
        inProgress: false,
        mandatory: false,
      })
    }
    return candidates.sort(byScore).slice(0, Math.max(0, DAILY_PRACTICE - practised.size))
  }
}

const byScore = (a: WorkItem, b: WorkItem) => b.score - a.score || a.minutes - b.minutes || a.key.localeCompare(b.key)

export function doneMinutesOn(ws: Workspace, today: ISODate): number {
  const tasks = ws.tasks.filter((t) => t.completedAt !== null && toISODate(new Date(t.completedAt)) === today)
  const reviews = ws.reviews.filter((r) => r.date === today)
  const attempts = ws.attempts.filter((a) => a.date === today)
  return (
    tasks.reduce((s, t) => s + t.estimatedMinutes, 0) +
    reviews.reduce((s, r) => s + r.minutes, 0) +
    attempts.reduce((s, a) => s + (a.minutes ?? 0), 0)
  )
}

/**
 * Remplit la journée par ordre de priorité jusqu'au temps disponible.
 * Le travail obligatoire (retard, échéance du jour, prévu aujourd'hui) y figure
 * toujours : une journée surchargée doit se voir, pas se cacher.
 */
export function buildDayPlan(ws: Workspace, now: Date): DayPlan {
  const today = toISODate(now)
  const items = buildWorkItems(ws, today)
  const doneMinutes = doneMinutesOn(ws, today)
  const study = remainingStudyMinutes(slotsOn(today, ws.slots, ws.settings.weekAReference), minutesOfDay(now))
  const target = weekdayOf(today) >= 6 ? ws.settings.weekendMinutes : ws.settings.weekdayMinutes
  const capacityMinutes = study ?? Math.max(0, target - doneMinutes)

  let plannedMinutes = items.filter((i) => i.mandatory).reduce((sum, i) => sum + i.minutes, 0)
  const chosen = new Set(items.filter((i) => i.mandatory))
  for (const item of items) {
    if (chosen.has(item) || plannedMinutes + item.minutes > capacityMinutes) continue
    chosen.add(item)
    plannedMinutes += item.minutes
  }
  return {
    today: items.filter((i) => chosen.has(i)),
    later: items.filter((i) => !chosen.has(i)),
    capacityMinutes,
    plannedMinutes,
    doneMinutes,
  }
}
