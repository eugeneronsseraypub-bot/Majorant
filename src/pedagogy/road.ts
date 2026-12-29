/**
 * Chemin jusqu'à l'épreuve finale d'un chapitre trié : combien d'exercices, combien de temps. Fonctions pures.
 * Rien n'est promis : c'est ce que le programme proposerait si chaque exercice était réussi seul. Un raté l'allonge.
 */
import { addDays, type ISODate } from '../domain/dates'
import type { Attempt, Exercise, Workspace } from '../domain/schema'
import { STAGE_MINUTES } from './durations'
import { attemptsForSkill } from './mastery'
import { chapterFocus, settledTest } from './priority'
import { nextExercise } from './session'

/** Garde-fou : au-delà, il manque des exercices et le calcul ne dirait plus rien. */
const MAX_DAYS = 21
/** Derniers exercices chronométrés qui donnent le rythme réel, et le nombre qu'il en faut pour s'y fier. */
const PACE_SAMPLE = 20
const PACE_MIN = 3

export interface Road {
  exercises: number
  minutes: number
}

/** Temps réel rapporté au temps visé, d'après ses derniers exercices chronométrés. 1 tant qu'il y en a trop peu. */
export function realPace(attempts: Attempt[]): number {
  const ratios = attempts.flatMap((a) => (a.targetType === 'exercice' && a.minutes && a.targetMinutes ? [a.minutes / a.targetMinutes] : [])).slice(-PACE_SAMPLE).sort((a, b) => a - b)
  return ratios.length < PACE_MIN ? 1 : Math.min(2, Math.max(0.5, ratios[Math.floor(ratios.length / 2)]!))
}

const solved = (e: Exercise, date: ISODate): Attempt => ({
  id: `prevu:${e.id}:${date}`, createdAt: `${date}T12:00:00.000Z`, updatedAt: `${date}T12:00:00.000Z`, date, chapterId: e.chapterId, targetType: 'exercice', targetId: e.id, label: e.title,
  skillIds: e.skillIds, stage: e.stage, result: 'reussi', autonomy: 'seul', writing: null, minutes: null, targetMinutes: e.targetMinutes, cause: null, errorId: null,
})

/** Null : chapitre non trié, connu, ou dont l'essentiel est déjà solide. */
export function roadToFinal(ws: Workspace, chapterId: string, today: ISODate): Road | null {
  const focus = chapterFocus(ws, chapterId)
  if (!focus || ws.chapters.some((c) => c.id === chapterId && c.status === 'connu')) return null
  const skills = new Set(focus.essentials.map((s) => s.id))
  let own: Workspace = { ...ws, exercises: ws.exercises.filter((e) => e.skillIds.some((id) => skills.has(id))) }
  const left = () => {
    const isSettled = settledTest(own)
    return focus.essentials.filter((s) => !isSettled(s))
  }
  const done: Exercise[] = []
  for (let day = 0; day < MAX_DAYS && left().length > 0; day++) {
    const date = addDays(today, day)
    for (const skill of left()) {
      if (attemptsForSkill(skill.id, own.attempts).some((a) => a.date === date)) continue
      const next = nextExercise(own, skill, date)
      if (next?.type !== 'exercice') continue
      done.push(next.exercise)
      own = { ...own, attempts: [...own.attempts, solved(next.exercise, date)] }
    }
  }
  if (done.length === 0) return null
  const minutes = done.reduce((sum, e) => sum + (e.targetMinutes ?? STAGE_MINUTES[e.stage]), 0) * realPace(ws.attempts)
  return { exercises: done.length, minutes: Math.max(5, Math.round(minutes / 5) * 5) }
}
