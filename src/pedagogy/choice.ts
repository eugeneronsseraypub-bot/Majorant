/** Choix d'un exercice parmi ceux enregistrés. Fonctions pures, partagées par le bilan, la séance et les erreurs. */
import { daysBetween, type ISODate } from '../domain/dates'
import type { ErrorEntry, Exercise, Knowledge, Skill, Workspace } from '../domain/schema'
import { attemptsOn, isProof, STAGE_RANK } from './mastery'

/** Ce qu'il faut faire ensuite, et pourquoi. `error` : l'erreur que l'activité sert à corriger. */
export type Recommendation = { reason: string; error?: ErrorEntry } & (
  | { type: 'connaissance'; item: Knowledge }
  | { type: 'exercice'; exercise: Exercise; skill: Skill | null }
  /** Aucun exercice enregistré ne convient : dire lequel chercher plutôt que d'en inventer un. */
  | { type: 'a_ajouter'; stage: Exercise['stage']; skill: Skill | null }
)

/** Un exercice déjà réussi peut servir de nouveau après ce délai, faute de mieux. */
const REDO_AFTER_DAYS = 7

export const triedOn = (ws: Workspace, targetId: string, day: ISODate) => attemptsOn(targetId, ws.attempts).some((a) => a.date === day)

/**
 * Un exercice convient à une étape s'il n'est ni plus facile (il ne prouverait rien de
 * neuf) ni plus dur ; « transversal » et « difficile » sont interchangeables.
 */
export const fits = (e: Exercise, stage: Exercise['stage']) =>
  e.stage === stage || (STAGE_RANK[stage] >= STAGE_RANK.difficile && STAGE_RANK[e.stage] >= STAGE_RANK.difficile)

/**
 * Exercice neuf d'abord, puis exercice raté un autre jour. À égalité, celui du cours ou du TD
 * passe avant un exercice écrit par Claude. Un exercice déjà réussi n'est
 * proposé que si `redo` l'autorise, et seulement après une semaine.
 */
export function pick(ws: Workspace, exercises: Exercise[], stage: Exercise['stage'], today: ISODate, redo = false): Exercise | null {
  const ranked = exercises.flatMap((exercise) => {
    const last = attemptsOn(exercise.id, ws.attempts).at(-1)
    if (last?.date === today) return []
    const solved = last !== undefined && isProof(last)
    if (solved && (!redo || daysBetween(last.date, today) < REDO_AFTER_DAYS)) return []
    return [{ exercise, order: solved ? 2 : last ? 1 : 0, distance: Math.abs(STAGE_RANK[exercise.stage] - STAGE_RANK[stage]), written: Number(exercise.origin === 'genere' && !exercise.transcribed) }]
  })
  return ranked.sort((a, b) => a.order - b.order || a.distance - b.distance || a.written - b.written)[0]?.exercise ?? null
}
