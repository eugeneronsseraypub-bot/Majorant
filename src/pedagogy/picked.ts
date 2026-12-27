/**
 * Exercices mis dans la liste à faire, par l'étudiant ou par Claude. Fonctions pures.
 * Un exercice choisi passe devant ce que l'application aurait proposé, partout : accueil, chapitre, séance.
 */
import { toISODate } from '../domain/dates'
import type { Exercise, Workspace } from '../domain/schema'
import { attemptsOn } from './mastery'
import { isSpent } from './priority'

/** Dans la liste tant qu'aucun essai n'a suivi le choix. */
export const isPicked = ({ id, picked }: Exercise, { attempts }: Pick<Workspace, 'attempts'>): boolean =>
  picked !== undefined && !picked.removed && !attemptsOn(id, attempts).some((a) => a.createdAt > picked.at)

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
