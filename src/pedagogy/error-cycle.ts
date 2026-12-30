/**
 * Cycle d'une erreur : cause, cours à reprendre, exercice adapté, vérification plus tard.
 * Fonctions pures.
 *
 * Une erreur reliée à une compétence n'est corrigée que par deux exercices différents,
 * réussis seul au niveau où elle a été commise, à plusieurs jours d'écart. Relire la
 * correction ou se sentir à l'aise ne suffit pas. Sans compétence, aucun exercice ne peut
 * servir de preuve : l'erreur suit seulement les révisions espacées.
 */
import { addDays, daysBetween, toISODate, type ISODate } from '../domain/dates'
import { errorCategoryAdvice, stageLabels } from '../domain/labels'
import type { Attempt, ErrorEntry, Exercise, Knowledge, Workspace } from '../domain/schema'
import { fits, pick, type Recommendation } from './choice'
import { attemptsForSkill, attemptsOn, isProof, isRecallable, isSlow, sameExercise, STAGE_RANK } from './mastery'

/** Délai minimal entre l'exercice qui corrige et celui qui vérifie. */
export const VERIFY_AFTER_DAYS = 3

export type ErrorPhase = 'cours' | 'exercice' | 'verification' | 'corrigee' | 'revision'

/** Cours à réciter avant de s'exercer, selon la cause. Les autres causes ne viennent pas du cours. */
const coursePrerequisites: Partial<Record<ErrorEntry['category'], (item: Knowledge) => boolean>> = {
  cours: isRecallable,
  methode: (item) => item.kind === 'methode',
  comprehension: (item) => item.kind === 'notion' || item.kind === 'definition' || item.kind === 'theoreme',
}

type CycleData = Pick<Workspace, 'attempts' | 'skills' | 'knowledge'>

export interface ErrorState {
  phase: ErrorPhase
  /** Points de cours encore à réciter exactement. */
  course: Knowledge[]
  /** Date à partir de laquelle la vérification compte. */
  verifyOn: ISODate | null
  /** Exercice qui a déjà servi à corriger : la vérification en demande un autre. */
  usedId: string | null
}

export const errorLevel = (error: ErrorEntry): Exercise['stage'] => error.stage ?? 'application'

/** Une erreur de rédaction exige une copie relue, une erreur de temps une durée mesurée. */
function proves(error: ErrorEntry, a: Attempt): boolean {
  if (!isProof(a) || STAGE_RANK[a.stage] < STAGE_RANK[errorLevel(error)]) return false
  if (error.category === 'redaction') return a.writing !== null
  if (error.category === 'temps') return a.minutes !== null && a.targetMinutes !== null && !isSlow(a.minutes / a.targetMinutes)
  return true
}

/** Même cause, ou nouvel échec sans difficulté supplémentaire : tout est à reprouver. */
const relapses = (error: ErrorEntry, a: Attempt) =>
  a.cause === error.category || (a.result !== 'reussi' && STAGE_RANK[a.stage] <= STAGE_RANK[errorLevel(error)])

export function errorState(error: ErrorEntry, { attempts, skills, knowledge }: CycleData): ErrorState {
  const none = { course: [], verifyOn: null, usedId: null }
  if (error.skillIds.length === 0) return { ...none, phase: error.nextReviewOn === null ? 'corrigee' : 'revision' }

  const own = [...new Set(error.skillIds.flatMap((id) => attemptsForSkill(id, attempts)))]
  if (error.skillIds.length > 1) own.sort((a, b) => `${a.date}${a.createdAt}`.localeCompare(`${b.date}${b.createdAt}`))
  const origin = own.find((a) => a.errorId === error.id)
  const from = origin?.date ?? toISODate(new Date(error.createdAt))
  const isSince = (a: Attempt) => a !== origin && a.date >= from && a.createdAt >= error.createdAt
  const practice = own.filter(isSince)
  const lastRelapse = practice.findLast((a) => relapses(error, a))
  const proofs = practice.slice(lastRelapse ? practice.indexOf(lastRelapse) + 1 : 0).filter((a) => proves(error, a))

  const [first] = proofs
  if (first) {
    const verified = proofs.some((a, i) => proofs.slice(i + 1).some((b) => sameExercise(b) !== sameExercise(a) && daysBetween(a.date, b.date) >= VERIFY_AFTER_DAYS))
    if (verified) return { ...none, phase: 'corrigee' }
    return { ...none, phase: 'verification', verifyOn: addDays(first.date, VERIFY_AFTER_DAYS), usedId: first.targetId }
  }

  const needed = coursePrerequisites[error.category]
  const linked = new Set(skills.filter((s) => error.skillIds.includes(s.id)).flatMap((s) => s.knowledgeIds))
  const course = needed
    ? knowledge.filter((k) => {
        if (!linked.has(k.id) || !needed(k)) return false
        const last = attemptsOn(k.id, attempts).findLast(isSince)
        return !last || !isProof(last) || (lastRelapse !== undefined && last.createdAt < lastRelapse.createdAt)
      })
    : []
  return { ...none, phase: course.length > 0 ? 'cours' : 'exercice', course }
}

export interface ErrorCycle extends ErrorState {
  error: ErrorEntry
  /** À faire maintenant : échéance atteinte. */
  due: boolean
  /** Rang de cette erreur parmi celles de même cause sur les mêmes compétences. */
  occurrence: number
  next: Recommendation | null
}

/** `ws.errors` va de la plus récente à la plus ancienne. */
export function errorCycle(ws: Workspace, error: ErrorEntry, today: ISODate): ErrorCycle {
  const state = errorState(error, ws)
  const same = ws.errors.filter((e) => e.category === error.category && e.skillIds.some((id) => error.skillIds.includes(id)) && e.createdAt <= error.createdAt)
  return {
    ...state,
    error,
    due: error.nextReviewOn !== null && error.nextReviewOn <= today,
    occurrence: Math.max(1, same.length),
    next: error.nextReviewOn === null ? null : nextActivity(ws, error, state, today),
  }
}

function nextActivity(ws: Workspace, error: ErrorEntry, { phase, course, usedId }: ErrorState, today: ISODate): Recommendation | null {
  const skill = ws.skills.find((s) => error.skillIds.includes(s.id)) ?? null
  // Chapitre trié : seul un énoncé manquant renvoie au cours. Une méthode se reprend sur un exercice, pas en récitant.
  const recites = phase === 'cours' && (!skill?.rank || error.category === 'cours')
  if (recites) return { type: 'connaissance', item: course[0]!, error, reason: 'L’erreur vient de là : récite ce point avant de t’exercer.' }
  if (phase === 'corrigee' || phase === 'revision') return null

  const stage = errorLevel(error)
  const related = ws.exercises.filter((e) => e.id !== usedId && e.skillIds.some((id) => error.skillIds.includes(id)))
  const exercise =
    pick(ws, related.filter((e) => fits(e, stage)), stage, today, true) ??
    // Une fois l'erreur corrigée une première fois, plus difficile vérifie aussi bien.
    (phase === 'verification' ? pick(ws, related.filter((e) => STAGE_RANK[e.stage] > STAGE_RANK[stage]), stage, today) : null)
  const goal = phase === 'verification' ? 'Vérifie que l’erreur est vraiment corrigée.' : 'Même niveau que l’erreur commise.'
  if (exercise) return { type: 'exercice', exercise, skill, error, reason: `${goal} ${errorCategoryAdvice[error.category]}` }
  return {
    type: 'a_ajouter',
    stage,
    skill,
    error,
    reason: `Il faut un ${phase === 'verification' ? 'autre ' : ''}exercice «\u00a0${stageLabels[stage].toLowerCase()}\u00a0» pour prouver que l’erreur est corrigée.`,
  }
}

/** Erreurs ouvertes de ces compétences, échéances atteintes d'abord, puis les plus anciennes. */
export function openCycles(ws: Workspace, skillIds: string[], today: ISODate): ErrorCycle[] {
  return ws.errors
    .filter((e) => e.nextReviewOn !== null && e.skillIds.some((id) => skillIds.includes(id)))
    .map((e) => errorCycle(ws, e, today))
    .sort((a, b) => Number(b.due) - Number(a.due) || a.error.createdAt.localeCompare(b.error.createdAt))
}

/** Première erreur à traiter : une correction se fait tout de suite, une vérification à sa date. */
export const correctionStep = (cycles: ErrorCycle[]): Recommendation | null =>
  cycles.find((c) => (c.due || c.phase !== 'verification') && c.next !== null && c.next.type !== 'a_ajouter')?.next ?? null
