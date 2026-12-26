/** Enregistre le résultat des révisions et des évaluations de compétences. */
import { db } from '../data/db'
import { chapters, errors, reviews, skills } from '../data/repositories'
import type { ISODate } from '../domain/dates'
import type { Chapter, ErrorEntry, ReviewOutcome } from '../domain/schema'
import { pathwayChanges, type PathwayRange } from '../planning/pathway'
import { CHAPTER_REVIEW_MINUTES, ERROR_RESOLVED_STAGE, ERROR_REVIEW_MINUTES, nextReview, startReviews } from './spaced-repetition'

export async function reviewChapter(chapter: Chapter, outcome: ReviewOutcome, today: ISODate): Promise<void> {
  await db.transaction('rw', db.chapters, db.reviews, async () => {
    await chapters.update(chapter.id, nextReview(chapter.reviewStage, outcome, today))
    await reviews.create({
      targetType: 'chapitre',
      targetId: chapter.id,
      subjectId: chapter.subjectId,
      outcome,
      minutes: CHAPTER_REVIEW_MINUTES,
      date: today,
    })
  })
}

export async function reviewError(error: ErrorEntry, outcome: ReviewOutcome, today: ISODate): Promise<void> {
  const next = nextReview(error.reviewStage, outcome, today)
  // Reliée à une compétence, une erreur ne se corrige que par des exercices (voir error-cycle.ts).
  const resolved = outcome === 'acquis' && next.reviewStage >= ERROR_RESOLVED_STAGE && error.skillIds.length === 0
  await db.transaction('rw', db.errors, db.reviews, async () => {
    await errors.update(error.id, { reviewStage: next.reviewStage, nextReviewOn: resolved ? null : next.nextReviewOn })
    await reviews.create({
      targetType: 'erreur',
      targetId: error.id,
      subjectId: error.subjectId,
      outcome,
      minutes: ERROR_REVIEW_MINUTES,
      date: today,
    })
  })
}

/**
 * Terminer un chapitre programme sa première révision ; le rouvrir ne perd rien. Le dire « connu »
 * remplace ses révisions par un exercice difficile de temps en temps (voir planning/pathway.ts).
 */
export async function setChapterStatus(chapter: Chapter, status: Chapter['status'], today: ISODate): Promise<void> {
  const starts = status === 'termine' && chapter.nextReviewOn === null
  await chapters.update(chapter.id, { status, ...(starts ? startReviews(today) : status === 'connu' ? { nextReviewOn: null } : {}) })
}

/**
 * Point de départ d'une matière, dit par l'étudiant. Aucun essai ni niveau n'est touché.
 * `before` : demande passée par le relais ; un chapitre modifié depuis garde le choix le plus récent.
 */
export async function setPathway(subjectId: string, range: PathwayRange, today: ISODate, before?: string): Promise<number> {
  return db.transaction('rw', db.chapters, async () => {
    const own = await db.chapters.where('subjectId').equals(subjectId).toArray()
    const changes = pathwayChanges(own, range).filter(({ chapter }) => !before || chapter.updatedAt < before)
    for (const { chapter, status } of changes) await setChapterStatus(chapter, status, today)
    return changes.length
  })
}

/** Auto-évaluation : un ressenti, conservé à titre indicatif. La maîtrise vient des essais. */
export async function assessSkill(id: string, level: number): Promise<void> {
  await skills.update(id, { level, assessedAt: level > 0 ? new Date().toISOString() : null })
}
