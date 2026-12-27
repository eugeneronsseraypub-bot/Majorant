/** Durées estimées quand rien n'est mesuré. */
import type { AttemptStage, Knowledge } from '../domain/schema'

/** Durée d'un exercice sans durée visée, selon l'étape. */
export const STAGE_MINUTES: Record<AttemptStage, number> = { theorie: 10, comprehension: 10, application: 15, intermediaire: 25, difficile: 40, transversal: 45 }
/** Une autre explication, puis un petit exemple. */
export const EXPLAIN_MINUTES = 10
/** Temps pour réciter par écrit, puis comparer. */
export const RECALL_MINUTES: Record<Knowledge['kind'], number> = { notion: 2, definition: 2, theoreme: 3, methode: 4, demonstration: 8, erreur_classique: 1 }
