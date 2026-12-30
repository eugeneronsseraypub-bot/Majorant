/** Enregistre les essais sur les connaissances et les exercices. */
import { db } from '../data/db'
import { attempts, errors } from '../data/repositories'
import { addDays, toISODate, type ISODate } from '../domain/dates'
import type { Attempt, Chapter, ErrorEntry, Exercise, Knowledge, NewEntity } from '../domain/schema'
import { errorLevel, errorState } from './error-cycle'
import { STAGE_RANK } from './mastery'
import { ERROR_RESOLVED_STAGE, startReviews } from './spaced-repetition'

export interface ExerciseReport {
  result: Attempt['result'] | null
  autonomy: Attempt['autonomy'] | null
  writing: Attempt['writing']
  minutes: number | null
  cause: Attempt['cause']
  /** Ce qui n'a pas marché et ce qu'il fallait faire : devient une entrée du carnet d'erreurs. */
  mistake: string
  correction: string
  /** Compétences en cause, si l'exercice en mobilise plusieurs. Par défaut : toutes. */
  errorSkillIds?: string[]
}

/** Une erreur est à analyser si l'exercice n'est pas réussi ou si la rédaction ne tient pas. */
export const needsAnalysis = (report: Pick<ExerciseReport, 'result' | 'writing'>) =>
  report.result === 'echec' || report.result === 'partiel' || report.writing === 'insuffisante'

/** `filled` : fiche remplie par Claude. Son identifiant empêche de la noter deux fois. `errorId` : erreur déjà au carnet, que cet essai n'a pas encore corrigée. */
export async function recordExercise(exercise: Exercise, chapter: Chapter, report: ExerciseReport, today: ISODate, filled?: { id: string; errorId?: string | null }): Promise<Attempt> {
  const { result, autonomy, writing, minutes } = report
  if (!result) throw new Error('Indique le résultat obtenu.')
  if (!autonomy) throw new Error('Indique si tu as travaillé seul.')
  const analysed = needsAnalysis(report)
  if (analysed && !report.cause) throw new Error('Identifie la cause principale de l’erreur.')
  const mistake = report.mistake.trim()
  if (analysed && !mistake) throw new Error('Décris précisément ce qui n’a pas marché.')
  const cause = analysed ? report.cause : null
  const errorSkillIds = report.errorSkillIds ?? exercise.skillIds
  if (cause && exercise.skillIds.length > 0 && errorSkillIds.length === 0) throw new Error('Indique au moins une compétence en cause.')

  const origin = filled && { origin: 'genere' as const }
  return db.transaction('rw', trackedTables, async () => {
    const known = filled && (await db.attempts.get(filled.id))
    if (known) return known
    const error =
      cause &&
      ((filled?.errorId && (await db.errors.get(filled.errorId))) ||
      (await errors.create({
        subjectId: chapter.subjectId,
        chapterId: chapter.id,
        category: cause,
        skillIds: errorSkillIds,
        stage: exercise.stage,
        source: exercise.title,
        description: mistake,
        correction: report.correction.trim(),
        ...startReviews(today),
        ...origin,
      })))
    const attempt = await attempts.create({
      ...origin,
      chapterId: chapter.id,
      targetType: 'exercice',
      targetId: exercise.id,
      ...(exercise.variantOf && { variantOf: exercise.variantOf }),
      label: exercise.title,
      skillIds: exercise.skillIds,
      stage: exercise.stage,
      result,
      autonomy,
      writing,
      minutes,
      targetMinutes: exercise.targetMinutes,
      cause,
      errorId: error ? error.id : null,
      date: today,
    }, filled?.id)
    // Un exercice trop facile et réussi ne change rien à une erreur commise plus haut.
    await followErrors(attempt.skillIds, today, (e) => result !== 'reussi' || STAGE_RANK[exercise.stage] >= STAGE_RANK[errorLevel(e)])
    return attempt
  })
}

/** Il a lu le corrigé avant d'avoir trouvé : noté tel quel, sans rien au carnet. La preuve viendra de la variante, refaite seul. */
export async function recordCorrected({ id, title, variantOf, chapterId, skillIds, stage, targetMinutes }: Exercise, minutes: number | null, today: ISODate): Promise<void> {
  await db.transaction('rw', trackedTables, async () => {
    await attempts.create({
      chapterId, targetType: 'exercice', targetId: id, ...(variantOf && { variantOf }), label: title, skillIds, stage,
      result: 'partiel', autonomy: 'corrige', writing: null, minutes, targetMinutes, cause: null, errorId: null, date: today,
    })
    await followErrors(skillIds, today, () => false)
  })
}

const trackedTables = [db.attempts, db.errors, db.skills, db.knowledge]

const loadCycleData = async () => {
  const [all, skills, knowledge] = await Promise.all([db.attempts.toArray(), db.skills.toArray(), db.knowledge.toArray()])
  return { attempts: all.sort((a, b) => `${a.date}${a.createdAt}`.localeCompare(`${b.date}${b.createdAt}`)), skills, knowledge }
}

/**
 * Remet à jour l'échéance des erreurs ouvertes de ces compétences d'après les essais :
 * corrigée, à vérifier plus tard, ou à reprendre demain si `retry` le demande. À appeler
 * dans une transaction couvrant `trackedTables`. `reopened` : erreurs à rouvrir si besoin.
 */
async function followErrors(skillIds: string[], today: ISODate, retry: (error: ErrorEntry) => boolean, reopened: string[] = []): Promise<void> {
  const concerned = await db.errors.filter((e) => (e.nextReviewOn !== null || reopened.includes(e.id)) && e.skillIds.some((id) => skillIds.includes(id))).toArray()
  if (concerned.length === 0) return
  const data = await loadCycleData()
  for (const error of concerned) {
    const { phase, verifyOn } = errorState(error, data)
    const patch =
      phase === 'corrigee' ? { nextReviewOn: null, reviewStage: ERROR_RESOLVED_STAGE }
      : phase === 'verification' ? { nextReviewOn: verifyOn, reviewStage: 1 }
      : retry(error) ? { nextReviewOn: addDays(today, 1), reviewStage: 0 }
      : null
    if (patch && (patch.nextReviewOn !== error.nextReviewOn || patch.reviewStage !== error.reviewStage)) await errors.update(error.id, patch)
  }
}

/** Retire un essai saisi par erreur. Une correction qui reposait sur lui n'est plus prouvée. */
export async function removeAttempt(attempt: Attempt, today: ISODate): Promise<void> {
  await db.transaction('rw', trackedTables, async () => {
    const before = await loadCycleData()
    const closed = await db.errors.filter((e) => e.nextReviewOn === null && e.skillIds.some((id) => attempt.skillIds.includes(id))).toArray()
    await db.attempts.delete(attempt.id)
    const after = await loadCycleData()
    const unproven = closed.filter((e) => errorState(e, before).phase === 'corrigee' && errorState(e, after).phase !== 'corrigee')
    // Seules reculent les erreurs dont la preuve vient de disparaître.
    const weakened = new Set<string>(unproven.map((e) => e.id))
    for (const e of await db.errors.filter((x) => x.nextReviewOn !== null && x.skillIds.some((id) => attempt.skillIds.includes(id))).toArray()) {
      if (errorState(e, before).phase === 'verification' && errorState(e, after).phase !== 'verification') weakened.add(e.id)
    }
    await followErrors(attempt.skillIds, today, (e) => weakened.has(e.id), [...weakened])
  })
}

/** Retire un essai et l'erreur qu'il avait mise dans le carnet, sauf si un autre envoi du même exercice s'y rapporte. */
export async function discardExercise(attempt: Attempt, today: ISODate): Promise<void> {
  await db.transaction('rw', trackedTables, async () => {
    await removeAttempt(attempt, today)
    if (attempt.errorId && (await db.attempts.filter((a) => a.errorId === attempt.errorId).count()) === 0) await db.errors.delete(attempt.errorId)
  })
}

/** Corrige une fiche déjà notée : l'essai et son erreur sont refaits d'après ce que l'étudiant a changé. */
export async function reviseExercise(attempt: Attempt, exercise: Exercise, chapter: Chapter, report: ExerciseReport): Promise<Attempt> {
  return db.transaction('rw', trackedTables, async () => {
    await discardExercise(attempt, attempt.date)
    return recordExercise(exercise, chapter, report, attempt.date, { id: attempt.id })
  })
}

/** Note ou corrige une erreur. La relier à une compétence peut suffire à la dire déjà prouvée. */
export async function saveError(input: NewEntity<ErrorEntry>, existing?: ErrorEntry): Promise<void> {
  if (!input.description.trim()) throw new Error('Décris l’erreur commise.')
  const entry = { ...input, description: input.description.trim(), correction: input.correction.trim(), source: input.source.trim() }
  await db.transaction('rw', trackedTables, async () => {
    if (!existing) {
      await errors.create(entry)
      return
    }
    await errors.update(existing.id, entry)
    const relinked = entry.category !== existing.category || entry.stage !== existing.stage || entry.skillIds.join() !== existing.skillIds.join()
    if (relinked) await followErrors(entry.skillIds, toISODate(new Date()), () => false)
  })
}

export function recordRecall(item: Knowledge, result: Attempt['result'], today: ISODate): Promise<Attempt> {
  return attempts.create({
    chapterId: item.chapterId,
    targetType: 'connaissance',
    targetId: item.id,
    label: item.title,
    skillIds: [],
    stage: 'theorie',
    result,
    autonomy: 'seul',
    writing: null,
    minutes: null,
    targetMinutes: null,
    cause: null,
    errorId: null,
    date: today,
  })
}
