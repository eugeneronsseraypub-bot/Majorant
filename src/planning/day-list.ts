/**
 * La liste du jour : un seul endroit pour ce qui reste à faire et ce qui est fait.
 * Les autres écrans la relisent au lieu de proposer autre chose. Fonctions pures.
 */
import { toISODate, type ISODate } from '../domain/dates'
import type { Attempt, Exercise, Subject, Task, Workspace } from '../domain/schema'
import type { Recommendation } from '../pedagogy/choice'
import { isPicked } from '../pedagogy/picked'
import { isHidden } from '../pedagogy/priority'
import { chapterProgress } from '../pedagogy/progress'
import { skillSession } from '../pedagogy/session'
import { buildDayPlan, firstIn, focusOf, type DayPlan, type WorkItem } from './engine'
import { isUnplaced, openChapters, pathwayOf } from './pathway'

/** Prochain exercice d'un chapitre : celui de la liste du jour s'il y en a un, sinon la suite du chapitre. */
export function chapterNext(ws: Workspace, chapterId: string, now: Date): { next: Recommendation | null; listed: boolean } {
  const today = toISODate(now)
  const { next } = chapterProgress(ws, chapterId, today)
  // Une erreur à corriger garde sa place : la liste la compte dans le carnet d'erreurs.
  if (next?.error) return { next, listed: false }
  const { today: planned, later } = buildDayPlan(ws, now)
  const item = [...planned, ...later].find((i) => i.source === 'practice' && i.refId === chapterId)
  if (!item) return { next, listed: false }
  const skill = ws.skills.find((s) => s.id === item.skillId) ?? null
  const step = skill && skillSession(ws, skill, today).next
  const exercise = ws.exercises.find((e) => e.id === item.exerciseId)
  if (exercise && !(step?.type === 'exercice' && step.exercise.id === exercise.id)) return { next: { type: 'exercice', exercise, skill, reason: `${item.reason}.` }, listed: true }
  return step ? { next: step, listed: true } : { next, listed: false }
}

/** Matières que l'étudiant peut faire passer en premier : celles où il reste quelque chose à faire, dans leur ordre habituel. */
export function subjectChoices(ws: Workspace, plan: Pick<DayPlan, 'today' | 'later'>, today: ISODate): Subject[] {
  const open = openChapters(ws, today)
  const taught = new Set(ws.skills.map((s) => s.chapterId))
  const useful = new Set<string | null>([
    focusOf(ws, today),
    ...[...plan.today, ...plan.later].map((i) => i.subjectId),
    ...ws.chapters.filter((c) => open.has(c.id) && taught.has(c.id)).map((c) => c.subjectId),
  ])
  return ws.subjects.filter((s) => useful.has(s.id))
}

export interface HomeCard {
  subject: Subject | null
  /** À faire dans cette matière, dans l'ordre de la liste. Vide : rien pour l'instant. */
  items: WorkItem[]
  /** L'étudiant n'a pas dit où il en est dans cette matière. */
  unplaced: boolean
  /** Exercices essayés aujourd'hui dans cette matière. */
  done: number
}

/** Sans aucun cours enregistré, l'accueil montre au plus autant de matières. */
const MAX_CARDS = 3

/**
 * L'accueil : une seule chose à faire par matière travaillée dans Majorant, tirée de la liste du jour et dans
 * son ordre. Le reste attend dans « Toute ma liste ». Une autre matière n'apparaît que si quelque chose y est dû.
 */
export function homeCards(ws: Workspace, now: Date): HomeCard[] {
  const today = toISODate(now)
  const plan = buildDayPlan(ws, now)
  const queue = [...plan.today, ...plan.later]
  const taught = new Set(ws.skills.map((s) => s.chapterId))
  const studied = new Set(ws.chapters.filter((c) => taught.has(c.id)).map((c) => c.subjectId))
  const subjects = new Map<string | null, Subject | null>(ws.subjects.map((s) => [s.id, s]))
  const keys = new Set<string | null>([...studied, ...queue.filter((i) => studied.size === 0 || i.mandatory).map((i) => i.subjectId)])
  const tried = ws.attempts.filter((a) => a.date === today && a.targetType === 'exercice')
  const owner = new Map(ws.chapters.map((c) => [c.id, c.subjectId]))
  const rank = (card: HomeCard) => (card.items[0] ? (queue.includes(card.items[0]) ? queue.indexOf(card.items[0]) : queue.length) : Infinity)

  const cards = [...keys].map((key): HomeCard => {
    const subject = (key && subjects.get(key)) || null
    const listed = queue.filter((i) => i.subjectId === key)
    const next = listed.length === 0 && subject ? firstIn(ws, now, subject.id) : null
    return {
      subject, items: next ? [next] : listed,
      unplaced: subject !== null && isUnplaced(pathwayOf(ws, subject, today), ws),
      done: tried.filter((a) => owner.get(a.chapterId) === key).length,
    }
  })
  const sorted = cards.sort((a, b) => rank(a) - rank(b) || ws.subjects.indexOf(a.subject!) - ws.subjects.indexOf(b.subject!))
  return studied.size === 0 ? sorted.slice(0, MAX_CARDS) : sorted
}

/**
 * Ce qui suit l'exercice qu'il vient de rendre : la suite de la même liste, un exercice de préférence. Ce qui est
 * dû passe avant. Une fois la liste vidée, le chapitre continue, dans la même matière d'abord. Jamais l'exercice
 * rendu, même raté : sa fiche a déjà le bouton pour le reprendre.
 */
export function nextUp(ws: Workspace, now: Date, done: string): WorkItem | null {
  const plan = buildDayPlan(ws, now)
  const queue = [...plan.today, ...plan.later].filter((i) => i.exerciseId !== done)
  const listed = queue[0]?.mandatory ? queue[0] : queue.find((i) => i.source === 'practice')
  if (listed) return listed
  const chapterId = ws.exercises.find((e) => e.id === done)?.chapterId
  const own = ws.chapters.find((c) => c.id === chapterId)?.subjectId
  for (const { id } of [...ws.subjects].sort((a, b) => Number(b.id === own) - Number(a.id === own))) {
    const item = firstIn(ws, now, id, done)
    if (item?.source === 'practice') return item
  }
  return queue[0] ?? null
}

export interface DoneToday {
  tasks: Task[]
  /** Exercices essayés, le plus récent d'abord. */
  exercises: Attempt[]
  /** Points de cours récités. */
  recited: number
}

export function doneToday(ws: Workspace, today: ISODate): DoneToday {
  const attempts = ws.attempts.filter((a) => a.date === today)
  return {
    tasks: ws.tasks.filter((t) => t.completedAt !== null && toISODate(new Date(t.completedAt)) === today),
    exercises: attempts.filter((a) => a.targetType === 'exercice').reverse(),
    recited: new Set(attempts.filter((a) => a.targetType === 'connaissance').map((a) => a.targetId)).size,
  }
}

/** Exercices déjà dans la liste du jour, choisis ou proposés par l'application. */
export const listedToday = (plan: Pick<DayPlan, 'today'>): Set<string> => new Set(plan.today.flatMap((i: WorkItem) => i.exerciseId ?? []))

export interface ExerciseGroup {
  /** Chapitre ouvert en ce moment : montré avant les autres. */
  current: boolean
  chapterId: string
  title: string
  subjectId: string
  exercises: Exercise[]
}

/** Tous les exercices enregistrés, chapitre par chapitre, matière par matière. `matches` filtre sur le titre de l'exercice, du chapitre ou de la compétence. */
export function exerciseGroups(ws: Workspace, today: ISODate, subjectId: string | null, matches: (text: string) => boolean): ExerciseGroup[] {
  const open = openChapters(ws, today)
  const rank = new Map(ws.subjects.map((s, i) => [s.id, i]))
  const labels = new Map(ws.skills.map((s) => [s.id, s.label]))
  return ws.chapters
    .filter((c) => subjectId === null || c.subjectId === subjectId)
    .sort((a, b) => (rank.get(a.subjectId) ?? 0) - (rank.get(b.subjectId) ?? 0) || a.order - b.order)
    .map((chapter) => ({
      current: open.has(chapter.id),
      chapterId: chapter.id, title: chapter.title, subjectId: chapter.subjectId,
      exercises: ws.exercises.filter((e) => e.chapterId === chapter.id && !isHidden(e, ws) && matches([e.title, chapter.title, ...e.skillIds.map((id) => labels.get(id) ?? '')].join(' '))),
    }))
    .filter((g) => g.exercises.length > 0)
}

/** Exercices écrits ou rappelés par Claude dans une réponse du chat. */
export const proposedIn = (ws: Pick<Workspace, 'exercises' | 'attempts'>, question: string): { exercise: Exercise; waiting: boolean }[] =>
  ws.exercises.filter((e) => e.picked?.question === question).map((exercise) => ({ exercise, waiting: isPicked(exercise, ws) }))
