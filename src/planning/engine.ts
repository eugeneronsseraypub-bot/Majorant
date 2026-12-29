/**
 * Moteur de planification : transforme l'espace de travail en une liste ordonnée
 * de choses à faire. Fonctions pures et déterministes ; chaque élément porte la
 * raison de son rang, affichée telle quelle à l'étudiant.
 */
import { addDays, clockToMinutes, daysBetween, formatDueDate, minutesOfDay, toISODate, weekdayOf, type ISODate } from '../domain/dates'
import type { Deadline, Exercise, Task, Workspace } from '../domain/schema'
import { errorCycle } from '../pedagogy/error-cycle'
import { isWeakChapter } from '../pedagogy/mastery'
import { CHAPTER_METHOD, ERROR_METHOD, practiceMethod, taskMethods } from '../pedagogy/method'
import { pickedExercises, pickedReason } from '../pedagogy/picked'
import { STAGE_MINUTES } from '../pedagogy/durations'
import { ERROR_REVIEW_MINUTES } from '../pedagogy/spaced-repetition'
import { remainingStudyMinutes, slotsOn } from './timetable'
import { examOf } from './pathway'
import { activityMinutes, EXAM_BONUS, trainingOf, type Training } from './training'

export type WorkSource = 'task' | 'chapter-review' | 'error-review' | 'deadline-prep' | 'practice' | 'recall'

export interface WorkItem {
  key: string
  source: WorkSource
  /** Identifiant de la tâche, du chapitre ou de l'échéance ; vide pour les erreurs groupées. */
  refId: string
  /** Chapitre concerné, quand `refId` ne le dit pas et qu'il n'y en a qu'un (récitation). */
  chapterId?: string
  /** Compétence travaillée (source « practice »). Sans exercice précis, elle se travaille en séance guidée. */
  skillId?: string
  /** Exercice précis à faire. L'activité porte alors son titre exact, le même que dans le chapitre et le chat. */
  exerciseId?: string
  /** Mis dans la liste par l'étudiant ou par Claude, et non par le calcul. */
  picked?: 'etudiant' | 'claude'
  title: string
  /** Compétence travaillée, en toutes lettres, quand le titre est celui d'un exercice. */
  detail?: string
  subjectId: string | null
  minutes: number
  score: number
  reason: string
  /** Comment s'y prendre, en une phrase. */
  method: string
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

/** Un choix passe devant tout, sauf ce qui est en retard ou à rendre le jour même. */
const PICKED_SCORE = 88

function urgency(days: number): number {
  if (days < 0) return 100 + Math.min(30, -days * 3)
  if (days === 0) return 90
  if (days === 1) return 75
  if (days <= 3) return 55
  if (days <= 7) return 35
  if (days <= 14) return 20
  return 8
}

export const buildWorkItems = (ws: Workspace, today: ISODate): WorkItem[] => gather(ws, today).items

function pickedItem(ws: Workspace, exercise: Exercise, rank: number): WorkItem {
  const chapter = ws.chapters.find((c) => c.id === exercise.chapterId)
  const skill = ws.skills.find((s) => s.id === exercise.skillIds[0])
  return {
    key: `picked:${exercise.id}`,
    source: 'practice',
    refId: exercise.chapterId,
    // Un chapitre connu n'a pas de séance en cours : l'exercice s'y discute seul.
    ...(skill && chapter?.status !== 'connu' && { skillId: skill.id }),
    exerciseId: exercise.id,
    picked: exercise.picked!.by,
    title: exercise.title,
    ...(skill && { detail: skill.label }),
    subjectId: chapter?.subjectId ?? null,
    minutes: exercise.targetMinutes ?? STAGE_MINUTES[exercise.stage],
    // Les rangs ne servent qu'à garder l'ordre des choix.
    score: PICKED_SCORE - Math.min(rank, 90) / 100,
    reason: [pickedReason(exercise), chapter?.title].filter(Boolean).join(', '),
    method: practiceMethod(exercise.stage),
    dueDate: null,
    inProgress: false,
    mandatory: true,
  }
}

function gather(ws: Workspace, today: ISODate): { items: WorkItem[]; ahead: Training['ahead'] } {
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
      method: taskMethods[task.kind],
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

  const examOn = (chapterId: string) => examOf(ws, chapterId, today)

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
      method: CHAPTER_METHOD,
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
      method: ERROR_METHOD,
      dueDate: null,
      inProgress: false,
      mandatory: false,
    })
  }

  const picks = pickedExercises(ws)
  items.push(...picks.map((e, i) => pickedItem(ws, e, i)))
  /** Déjà travaillé par un exercice choisi : le proposer une deuxième fois, sous un autre nom, ferait doublon. */
  const claimed = new Set(picks.flatMap((e) => e.skillIds.map((id) => `skill:${id}`)))
  const picked = new Set(picks.map((e) => e.id))
  const program = trainingOf(ws, today, importance)
  const training = program.items.filter((i) => !claimed.has(i.key) && !(i.exerciseId && picked.has(i.exerciseId)))
  items.push(...training)
  /** Chapitres déjà travaillés compétence par compétence, aujourd'hui ou ce soir. */
  const trained = new Set([...training.map((i) => i.refId), ...ws.attempts.filter((a) => a.date === today).map((a) => a.chapterId)])

  const prepared = new Set(ws.tasks.map((t) => t.deadlineId))
  for (const deadline of ws.deadlines) {
    const days = daysBetween(today, deadline.date)
    const rule = PREPARATION[deadline.kind]
    if (days < 0 || days > rule.days || prepared.has(deadline.id)) continue
    // Des exercices précis préparent mieux qu'un rappel général.
    if (deadline.chapterIds.some((id) => trained.has(id))) continue
    items.push({
      key: `deadline:${deadline.id}`,
      source: 'deadline-prep',
      refId: deadline.id,
      title: `Préparer : ${deadline.title}`,
      subjectId: deadline.subjectId,
      minutes: rule.minutes,
      score: urgency(days) + 5 + importance(deadline.subjectId),
      reason: `${formatDueDate(deadline.date, today)}, aucune tâche prévue`,
      method: 'Découpe la préparation en tâches courtes, une par chapitre.',
      dueDate: deadline.date,
      inProgress: false,
      mandatory: false,
    })
  }

  return { items: items.sort(byScore), ahead: (minutes, skip, only) => program.ahead(minutes, new Set([...skip, ...claimed]), only) }
}

/** Assez pour proposer une séance, quelle que soit sa durée. */
const NEXT_MINUTES = 180

/** Première chose à faire dans une matière, même quand la liste du jour n'en contient plus. `done` : exercice à ne pas reproposer. */
export function firstIn(ws: Workspace, now: Date, subjectId: string, done?: string): WorkItem | null {
  const { items, ahead } = gather(ws, toISODate(now))
  const fits = (i: WorkItem) => i.subjectId === subjectId && (done === undefined || i.exerciseId !== done)
  return items.find(fits) ?? ahead(NEXT_MINUTES, new Set(), (id) => id === subjectId).find(fits) ?? null
}

const byScore = (a: WorkItem, b: WorkItem) => b.score - a.score || a.minutes - b.minutes || a.key.localeCompare(b.key)

/** Temps noté un jour donné : durée du minuteur si elle existe, sinon durée prévue de la tâche. */
export function doneMinutesOn(ws: Workspace, today: ISODate): number {
  const tasks = ws.tasks.filter((t) => t.completedAt !== null && toISODate(new Date(t.completedAt)) === today)
  const reviews = ws.reviews.filter((r) => r.date === today)
  const attempts = ws.attempts.filter((a) => a.date === today)
  return (
    tasks.reduce((s, t) => s + (t.spentMinutes ?? t.estimatedMinutes), 0) +
    reviews.reduce((s, r) => s + r.minutes, 0) +
    attempts.reduce((s, a) => s + (a.minutes ?? 0), 0)
  )
}

export function doneMinutesBetween(ws: Workspace, from: ISODate, to: ISODate): number {
  let total = 0
  for (let day = from; day <= to; day = addDays(day, 1)) total += doneMinutesOn(ws, day)
  return total
}

/** Matière choisie par l'étudiant pour ce jour. Le lendemain, l'ordre de l'application reprend. */
export function focusOf({ settings: { focus }, subjects }: Pick<Workspace, 'settings' | 'subjects'>, today: ISODate): string | null {
  return focus?.date === today && subjects.some((s) => s.id === focus.subjectId) ? focus.subjectId : null
}

/**
 * Remplit la journée par ordre de priorité jusqu'au temps disponible.
 * Le travail obligatoire (retard, échéance du jour, prévu aujourd'hui) y figure
 * toujours : une journée surchargée doit se voir, pas se cacher. L'annale du jour garde aussi sa place, s'il reste
 * du temps : sinon le reste la repousserait chaque jour, parce qu'elle est longue.
 * S'il reste du temps avant l'objectif, les chapitres ouverts avancent plus vite que leur rythme minimal.
 * La matière choisie pour ce jour passe devant : elle remplit la journée, les autres prennent le temps qui reste.
 * `skip` : activités déjà placées un autre jour, voir forecast.ts.
 */
export function buildDayPlan(ws: Workspace, now: Date, skip: ReadonlySet<string> = new Set()): DayPlan {
  const today = toISODate(now)
  // Une épreuve du jour déjà commencée ne se prépare plus. Sans heure notée, on ne sait pas : elle reste.
  const started = new Set(ws.deadlines.filter((d) => d.date === today && d.time !== null && clockToMinutes(d.time) <= minutesOfDay(now)).map((d) => d.id))
  const work = gather(ws, today)
  const items = work.items.filter((i) => !skip.has(i.key) && !(i.source === 'deadline-prep' && started.has(i.refId)))
  const doneMinutes = doneMinutesOn(ws, today)
  const study = remainingStudyMinutes(slotsOn(today, ws.slots, ws.settings.weekAReference), minutesOfDay(now))
  const target = weekdayOf(today) >= 6 ? ws.settings.weekendMinutes : ws.settings.weekdayMinutes
  const capacityMinutes = study ?? Math.max(0, target - doneMinutes)

  const focus = focusOf(ws, today)
  const isKept = (i: WorkItem) => i.mandatory || (i.key.startsWith('challenge:') && capacityMinutes > 0 && (focus === null || i.subjectId === focus))
  let plannedMinutes = items.filter(isKept).reduce((sum, i) => sum + i.minutes, 0)
  const chosen = new Set(items.filter(isKept))
  const ahead: WorkItem[] = []
  const placed = new Set([...skip, ...items.map((i) => i.key)])
  const fill = (isWanted: (subjectId: string | null) => boolean) => {
    for (const item of items) {
      if (chosen.has(item) || !isWanted(item.subjectId) || plannedMinutes + item.minutes > capacityMinutes) continue
      chosen.add(item)
      plannedMinutes += item.minutes
    }
    const added = work.ahead(capacityMinutes - plannedMinutes, placed, isWanted)
    ahead.push(...added)
    plannedMinutes += added.reduce((sum, i) => sum + i.minutes, 0)
  }
  if (focus !== null) fill((id) => id === focus)
  fill((id) => focus === null || id !== focus)
  /** La matière choisie d'abord, sans changer l'ordre à l'intérieur de chaque groupe. */
  const ordered = (list: WorkItem[]) => (focus === null ? list : [...list.filter((i) => i.subjectId === focus), ...list.filter((i) => i.subjectId !== focus)])
  return {
    today: ordered([...items.filter((i) => chosen.has(i)), ...ahead]),
    later: ordered(items.filter((i) => !chosen.has(i))),
    capacityMinutes,
    plannedMinutes,
    doneMinutes,
  }
}
