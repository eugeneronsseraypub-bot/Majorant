/**
 * Exercices mis dans la liste à faire, par l'étudiant ou par Claude. Fonctions pures.
 * Un exercice choisi passe devant ce que l'application aurait proposé, partout : accueil, chapitre, séance.
 */
import { toISODate } from '../domain/dates'
import type { Attempt, Exercise, Workspace } from '../domain/schema'
import { attemptsOn, isProof, STAGE_RANK } from './mastery'
import { isSpent } from './priority'

/** Dans la liste tant qu'aucun essai n'a suivi le choix. Un choix de l'étudiant tient toujours jusque-là. */
export const isPicked = (exercise: Exercise, { attempts }: Pick<Workspace, 'attempts'>): boolean => {
  const { id, picked } = exercise
  return picked !== undefined && !picked.removed && !attemptsOn(id, attempts).some((a) => a.createdAt > picked.at) && !isOutgrown(exercise, picked, attempts)
}

/** Application directe proposée par Claude, alors que l'étudiant a réussi seul, depuis, un autre exercice du chapitre : elle n'apprendrait plus rien. */
const isOutgrown = (e: Exercise, picked: NonNullable<Exercise['picked']>, attempts: Attempt[]): boolean =>
  picked.by === 'claude' && STAGE_RANK[e.stage] < STAGE_RANK.intermediaire &&
  attempts.some((a) => a.chapterId === e.chapterId && a.targetType === 'exercice' && a.createdAt > picked.at && isProof(a) && STAGE_RANK[a.stage] >= STAGE_RANK.application)

/** Le jour le plus récent d'abord, puis dans l'ordre des choix : un vieux choix ne passe pas devant celui d'aujourd'hui. */
export function pickedExercises(ws: Pick<Workspace, 'exercises' | 'attempts'>): Exercise[] {
  const day = (e: Exercise) => toISODate(new Date(e.picked!.at))
  return ws.exercises.filter((e) => isPicked(e, ws)).sort((a, b) => day(b).localeCompare(day(a)) || a.picked!.at.localeCompare(b.picked!.at))
}

export const pickedReason = ({ picked }: Exercise) => (picked?.by === 'claude' ? 'Proposé par Jarvis' : 'Choisi par toi')

/** Où en est un exercice, d'après son dernier essai. */
export function exerciseState({ id }: Exercise, { attempts }: Pick<Workspace, 'attempts'>): string {
  const last = attemptsOn(id, attempts).at(-1)
  if (!last) return 'Pas encore fait'
  if (isSpent(id, attempts)) return 'Raté deux fois'
  if (last.result === 'reussi') return last.autonomy === 'seul' ? 'Réussi seul' : 'Réussi avec aide'
  return last.result === 'partiel' ? 'Partiel' : 'Échoué'
}
