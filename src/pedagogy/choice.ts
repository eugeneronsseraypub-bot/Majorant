/** Choix d'un exercice parmi ceux enregistrés. Fonctions pures, partagées par le bilan, la séance et les erreurs. */
import { daysBetween, type ISODate } from '../domain/dates'
import type { ErrorEntry, Exercise, Knowledge, Skill, Workspace } from '../domain/schema'
import { attemptsOn, isProof, skillMastery, SOLID_LEVEL, STAGE_RANK } from './mastery'
import { isSpent, rankOf } from './priority'
import { placeInSheet, sourceRank } from './source'
import { familyAttempts, readyVariant } from './variants'

/** Ce qu'il faut faire ensuite, et pourquoi. `error` : l'erreur que l'activité sert à corriger. */
export type Recommendation = { reason: string; error?: ErrorEntry } & (
  | { type: 'connaissance'; item: Knowledge }
  | { type: 'exercice'; exercise: Exercise; skill: Skill | null }
  /** Aucun exercice enregistré ne convient : dire lequel chercher plutôt que d'en inventer un. `spent` : tous ceux qui restaient ont été ratés deux fois. */
  | { type: 'a_ajouter'; stage: Exercise['stage']; skill: Skill | null; spent?: boolean }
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
 * Exercice neuf d'abord, puis exercice raté un autre jour. À égalité, celui d'un TD, d'un DM ou d'un DS
 * passe devant, puis celui du cours, puis celui écrit par Claude. Dans une même feuille, la fin est plus
 * dure que le début : dès le niveau intermédiaire, le dernier exercice passe d'abord. Un exercice déjà
 * réussi n'est proposé que si `redo` l'autorise, et seulement après une semaine. Une variante réussie vaut pour
 * l'original, et une variante qui attend passe à sa place.
 *
 * Dans un chapitre trié, un énoncé raté deux fois ne revient plus, et ce qui est tombé à un
 * devoir passe devant, puis ce qui travaille le plus de méthodes pas encore solides : moins d'exercices pour
 * tenir le chapitre. L'épreuve finale ne se choisit jamais ici.
 */
export function pick(ws: Workspace, exercises: Exercise[], stage: Exercise['stage'], today: ISODate, redo = false): Exercise | null {
  const sorted = new Map(ws.skills.filter((s) => s.rank).map((s) => [s.id, rankOf(s)]))
  const weak = new Map([...new Set(exercises.flatMap((e) => e.skillIds))].flatMap((id) => (sorted.has(id) && skillMastery(id, ws.attempts).level < SOLID_LEVEL ? [[id, sorted.get(id)!] as const] : [])))
  /** Seules comptent les méthodes du rang en cours : tant qu'il reste de l'essentiel, un bonus en plus n'avance à rien. */
  const current = Math.min(...weak.values())
  const fromTheEnd = STAGE_RANK[stage] >= STAGE_RANK.intermediaire
  const ranked = exercises.flatMap((exercise) => {
    if (exercise.final || (exercise.skillIds.some((id) => sorted.has(id)) && isSpent(exercise.id, ws.attempts))) return []
    if (readyVariant(exercise, ws) && (!exercise.variantOf || attemptsOn(exercise.id, ws.attempts).length > 0)) return []
    const last = familyAttempts(exercise, ws).at(-1)
    if (last?.date === today) return []
    const solved = last !== undefined && isProof(last)
    if (solved && (!redo || daysBetween(last.date, today) < REDO_AFTER_DAYS)) return []
    const source = sourceRank(exercise, ws.documents)
    return [{ exercise, order: solved ? 2 : last ? 1 : 0, distance: Math.abs(STAGE_RANK[exercise.stage] - STAGE_RANK[stage]), useless: Number(!exercise.serves), gain: exercise.skillIds.filter((id) => weak.get(id) === current).length, source, place: fromTheEnd && source === 0 ? placeInSheet(exercise) : 0 }]
  })
  return ranked.sort((a, b) => a.order - b.order || Number(a.source > 0) - Number(b.source > 0) || a.distance - b.distance || a.useless - b.useless || b.gain - a.gain || a.source - b.source || b.place - a.place)[0]?.exercise ?? null
}
