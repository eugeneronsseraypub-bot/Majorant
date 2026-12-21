/** Répétition espacée à paliers : simple, prévisible, explicable. Fonctions pures. */
import { addDays, type ISODate } from '../domain/dates'
import type { ReviewOutcome } from '../domain/schema'

/** Intervalle en jours avant la prochaine révision, selon le palier. */
export const INTERVALS = [1, 3, 7, 14, 30, 60] as const

export const CHAPTER_REVIEW_MINUTES = 20
export const ERROR_REVIEW_MINUTES = 5

export interface ReviewState {
  reviewStage: number
  nextReviewOn: ISODate
}

/** Premier rendez-vous de révision, le lendemain. */
export function startReviews(today: ISODate): ReviewState {
  return { reviewStage: 0, nextReviewOn: addDays(today, INTERVALS[0]) }
}

/**
 * Oublié → retour au premier palier. Difficile → même palier. Acquis → palier suivant.
 * Le nouvel intervalle part d'aujourd'hui, même si la révision était en retard.
 */
export function nextReview(stage: number, outcome: ReviewOutcome, today: ISODate): ReviewState {
  const last = INTERVALS.length - 1
  const target = outcome === 'oublie' ? 0 : outcome === 'difficile' ? stage : stage + 1
  const reviewStage = Math.max(0, Math.min(last, target))
  return { reviewStage, nextReviewOn: addDays(today, INTERVALS[reviewStage]!) }
}

/** Une erreur sans compétence est corrigée une fois « acquise » au palier de 14 jours. */
export const ERROR_RESOLVED_STAGE = 3
