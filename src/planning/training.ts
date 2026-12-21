/**
 * Programme d'entraînement : quelles compétences et quels points de cours travailler aujourd'hui.
 * Fonctions pures. Quatre principes d'apprentissage, dans cet ordre :
 *
 * 1. rappel actif : réciter sans support, à intervalles croissants ;
 * 2. couverture : chaque compétence d'un chapitre commencé reçoit assez d'exercices pour
 *    devenir solide avant l'échéance, à un rythme calculé ;
 * 3. espacement : une compétence ne revient pas deux fois le même jour ;
 * 4. alternance : les chapitres se mélangent au lieu de se suivre.
 */
import { addDays, daysBetween, formatDueDate, type ISODate } from '../domain/dates'
import type { AttemptStage, Chapter, Deadline, Knowledge, Skill, Workspace } from '../domain/schema'
import type { Recommendation } from '../pedagogy/choice'
import { attemptsForSkill, attemptsOn, isProof, isRecallable, knowledgeState, skillMastery, SOLID_LEVEL } from '../pedagogy/mastery'
import { practiceMethod, RECALL_METHOD } from '../pedagogy/method'
import { chapterProgress } from '../pedagogy/progress'
import { courseOf, nextExercise, skillSession } from '../pedagogy/session'
import { INTERVALS } from '../pedagogy/spaced-repetition'
import type { WorkItem } from './engine'

/** Durée d'un exercice sans durée visée, selon l'étape. */
const STAGE_MINUTES: Record<AttemptStage, number> = { theorie: 10, comprehension: 10, application: 15, intermediaire: 25, difficile: 40, transversal: 45 }
/** Temps pour réciter par écrit, puis comparer. */
const RECALL_MINUTES: Record<Knowledge['kind'], number> = { notion: 2, definition: 2, theoreme: 3, methode: 4, demonstration: 8, erreur_classique: 1 }
/** Au-delà, réciter fatigue plus qu'il n'apprend. */
const RECALL_BLOCK_MINUTES = 20
/** Durée visée pour rendre solide un chapitre sans évaluation annoncée. */
const DEFAULT_DAYS = 10
const MAX_PER_CHAPTER = 5
const MAX_ITEMS = 8
const EXAM_HORIZON_DAYS = 7
/** Au programme d'une évaluation proche. */
export const EXAM_BONUS = 22
/** Pénalité du deuxième exercice d'un même chapitre, du troisième… : les autres chapitres s'intercalent. */
const INTERLEAVING = 5

export const activityMinutes = (next: Recommendation): number =>
  next.type === 'exercice' ? (next.exercise.targetMinutes ?? STAGE_MINUTES[next.exercise.stage]) : next.type === 'connaissance' ? RECALL_MINUTES[next.item.kind] : 0

/** Prochaine évaluation, dans l'horizon donné, qui porte sur ce chapitre. */
export const examOf = (ws: Pick<Workspace, 'deadlines'>, chapterId: string, today: ISODate, days = EXAM_HORIZON_DAYS): Deadline | undefined =>
  ws.deadlines.find((d) => d.chapterIds.includes(chapterId) && d.date >= today && daysBetween(today, d.date) <= days)

/** Prochaine récitation : demain après un oubli, puis de plus en plus tard. Null si jamais récité. */
export function recallDueOn(id: string, ws: Pick<Workspace, 'attempts'>): ISODate | null {
  const own = attemptsOn(id, ws.attempts)
  const last = own.at(-1)
  if (!last) return null
  if (!isProof(last)) return addDays(last.date, INTERVALS[0])
  const streak = new Set(own.slice(own.findLastIndex((a) => !isProof(a)) + 1).map((a) => a.date)).size
  return addDays(last.date, INTERVALS[Math.min(streak, INTERVALS.length - 1)]!)
}

/** Exercices réussis qui manquent, au moins, pour qu'une compétence soit solide. */
const exercisesNeeded = (level: number) => (level >= SOLID_LEVEL ? 0 : level === 2 ? 1 : 2)

export interface ChapterPace {
  chapter: Chapter
  skills: number
  solid: number
  /** Exercices à réussir pour que tout le chapitre soit solide. */
  remaining: number
  /** Évaluation qui fixe l'échéance, si elle est dans les trois semaines. */
  exam: Deadline | undefined
  perDay: number
  /** Compétences impossibles à travailler : aucun exercice adapté n'est enregistré. */
  blocked: Skill[]
}

const PACE_HORIZON_DAYS = 21

function paceOf(ws: Workspace, chapter: Chapter, skills: Skill[], today: ISODate): Omit<ChapterPace, 'blocked'> {
  const levels = skills.map((s) => skillMastery(s.id, ws.attempts).level)
  const remaining = levels.reduce((sum, level) => sum + exercisesNeeded(level), 0)
  const exam = examOf(ws, chapter.id, today, PACE_HORIZON_DAYS)
  const days = exam ? Math.max(1, daysBetween(today, exam.date)) : chapter.status === 'en_cours' ? DEFAULT_DAYS : Infinity
  return {
    chapter,
    skills: skills.length,
    solid: levels.filter((level) => level >= SOLID_LEVEL).length,
    remaining,
    exam,
    perDay: Math.min(MAX_PER_CHAPTER, Math.max(1, Math.ceil(remaining / days))),
  }
}

/** Couverture des chapitres commencés, pour l'afficher : ce qui est solide, le rythme, ce qui bloque. */
export function chapterPaces(ws: Workspace, today: ISODate): ChapterPace[] {
  const exercisesOf = group(ws.exercises, (e) => e.skillIds)
  const isBlocked = (skill: Skill) => {
    if (skillMastery(skill.id, ws.attempts).level >= SOLID_LEVEL || workedOn(skill, ws, today)) return false
    return nextExercise({ ...ws, exercises: exercisesOf.get(skill.id) ?? [] }, skill, today)?.type === 'a_ajouter'
  }
  return ws.chapters.flatMap((chapter) => {
    if (chapter.status === 'a_venir') return []
    const skills = ws.skills.filter((s) => s.chapterId === chapter.id)
    if (skills.length === 0) return []
    return [{ ...paceOf(ws, chapter, skills, today), blocked: skills.filter(isBlocked) }]
  })
}

const workedOn = (skill: Skill, ws: Workspace, today: ISODate) => attemptsForSkill(skill.id, ws.attempts).some((a) => a.date === today)

/** Ordre de passage dans un chapitre : échec, compétence à confirmer, nouvelle compétence, puis le reste. */
function turn(skill: Skill, ws: Workspace, today: ISODate): number {
  const { level, failedStage, attempts } = skillMastery(skill.id, ws.attempts)
  const last = attempts.at(-1)
  if (failedStage !== null) return 0
  if (!last) return 2
  const wait = daysBetween(last.date, today)
  if (level >= SOLID_LEVEL) return wait >= INTERVALS[1] ? 4 : Infinity
  return wait >= 2 ? 1 : 3
}

export interface Training {
  items: WorkItem[]
  /** Points de cours à réciter aujourd'hui, dans l'ordre. */
  recall: Knowledge[]
}

export function trainingOf(ws: Workspace, today: ISODate, importance: (subjectId: string | null) => number): Training {
  const started = ws.chapters.filter((c) => c.status !== 'a_venir')
  const skillsOf = group(ws.skills, (s) => [s.chapterId])
  const knowledgeIn = group(ws.knowledge, (k) => [k.chapterId])
  const exercisesOf = group(ws.exercises, (e) => e.skillIds)
  const errorsOf = group(ws.errors, (e) => e.skillIds)
  /** Chapitres qui ont des exercices sans compétence reconnue. */
  const loose = new Set(ws.exercises.filter((e) => e.skillIds.length === 0 || !skillsOf.has(e.chapterId)).map((e) => e.chapterId))

  const items: WorkItem[] = []
  /** Points récités pendant la séance d'une compétence : inutile de les demander deux fois. */
  const covered = new Set<string>()
  for (const chapter of started) {
    const own = skillItems(chapter, skillsOf.get(chapter.id) ?? [])
    items.push(...(own.length === 0 && loose.has(chapter.id) ? looseExercise(chapter) : own))
  }
  const recall = recallBlock()
  const chosen = items.sort(byScore).slice(0, MAX_ITEMS)
  if (recall.length > 0) chosen.push(recallItem(recall))
  return { items: chosen, recall }

  function describe(chapter: Chapter, failed: boolean, fresh: boolean) {
    const exam = examOf(ws, chapter.id, today)
    return {
      score: 24 + (exam ? EXAM_BONUS : 0) + (failed ? 8 : 0) + (chapter.status === 'en_cours' ? 4 : 0) + importance(chapter.subjectId),
      reason: exam ? `Au programme : ${exam.title}, ${formatDueDate(exam.date, today).toLowerCase()}` : failed ? 'Échec à rattraper' : `${chapter.title}, ${fresh ? 'nouvelle compétence' : 'à confirmer'}`,
    }
  }

  function skillItems(chapter: Chapter, skills: Skill[]): WorkItem[] {
    const quota = paceOf(ws, chapter, skills, today).perDay - skills.filter((s) => workedOn(s, ws, today)).length
    const queue = skills
      .map((skill) => ({ skill, turn: workedOn(skill, ws, today) ? Infinity : turn(skill, ws, today) }))
      .filter((s) => s.turn !== Infinity)
      .sort((a, b) => a.turn - b.turn)
    const chosen: WorkItem[] = []
    for (const { skill, turn: rank } of queue) {
      if (chosen.length >= quota) break
      const work = sessionWork(skill)
      if (!work) continue
      const { score, reason } = describe(chapter, rank === 0, rank === 2)
      chosen.push({
        key: `skill:${skill.id}`, source: 'practice', refId: chapter.id, skillId: skill.id, title: `S’exercer : ${skill.label}`, subjectId: chapter.subjectId,
        ...work, score: score - chosen.length * INTERLEAVING, reason, dueDate: null, inProgress: false, mandatory: false,
      })
    }
    return chosen
  }

  /** Données utiles à une seule compétence : relire toute la bibliothèque pour chacune serait trop lent. */
  function focus(skill: Skill): Workspace {
    const errors = errorsOf.get(skill.id) ?? []
    const course = knowledgeIn.get(skill.chapterId) ?? []
    const isLocal = errors.every((e) => e.skillIds.length === 1) && skill.knowledgeIds.every((id) => course.some((k) => k.id === id))
    return isLocal ? { ...ws, errors, skills: [skill], knowledge: course, exercises: exercisesOf.get(skill.id) ?? [] } : ws
  }

  /** Cours nécessaire puis exercice. Null si rien n'est faisable, ou si le carnet d'erreurs s'en charge déjà. */
  function sessionWork(skill: Skill): Pick<WorkItem, 'minutes' | 'method'> | null {
    const own = focus(skill)
    const { next } = skillSession(own, skill, today)
    if (!next || next.type === 'a_ajouter' || (next.error?.nextReviewOn && next.error.nextReviewOn <= today)) return null
    if (next.type === 'exercice') return { minutes: activityMinutes(next), method: practiceMethod(next.exercise.stage) }
    const { items: course, linked } = courseOf(own, skill)
    // Le cours de tout un chapitre passe par le bloc de récitation, pas par chaque compétence.
    if (!linked) return null
    const exercise = nextExercise(own, skill, today)
    const unknown = course.filter((k) => ['a_revoir', 'non_verifiee'].includes(knowledgeState(k.id, ws.attempts)))
    for (const k of unknown) covered.add(k.id)
    return { minutes: unknown.reduce((sum, k) => sum + RECALL_MINUTES[k.kind], 0) + (exercise ? activityMinutes(exercise) : 0), method: practiceMethod('theorie') }
  }

  /** Exercices sans compétence : ils restent proposés, un par chapitre et par jour. */
  function looseExercise(chapter: Chapter): WorkItem[] {
    if (ws.attempts.some((a) => a.chapterId === chapter.id && a.date === today && a.targetType === 'exercice')) return []
    const { next } = chapterProgress(ws, chapter.id, today)
    if (next?.type !== 'exercice' || next.skill || next.error) return []
    const { score, reason } = describe(chapter, false, false)
    return [{
      key: `practice:${chapter.id}`, source: 'practice', refId: chapter.id, method: practiceMethod(next.exercise.stage), title: `S’exercer : ${next.exercise.title}`, subjectId: chapter.subjectId,
      minutes: activityMinutes(next), score, reason, dueDate: null, inProgress: false, mandatory: false,
    }]
  }

  /** D'abord ce qui risque d'être oublié, puis le cours jamais vérifié ; les chapitres alternent. */
  function recallBlock(): Knowledge[] {
    const active = new Map(started.map((c) => [c.id, c]))
    const candidates = ws.knowledge
      .filter((k) => active.has(k.chapterId) && isRecallable(k) && !covered.has(k.id))
      .map((item) => ({ item, due: recallDueOn(item.id, ws), exam: examOf(ws, item.chapterId, today) !== undefined }))
      .filter((k) => k.due === null || k.due <= today)
      .sort((a, b) => Number(b.exam) - Number(a.exam) || Number(a.due === null) - Number(b.due === null) || (a.due ?? '').localeCompare(b.due ?? ''))
    // Le cours d'un chapitre se récite au fil des compétences qui l'utilisent ; ici, seulement ce qu'aucune n'utilise.
    const linked = new Set(ws.skills.flatMap((s) => s.knowledgeIds))
    const useful = candidates.filter((k) => k.due !== null || !linked.has(k.item.id)).map((k) => k.item)
    const chosen: Knowledge[] = []
    // Ce qui est déjà récité aujourd'hui compte : le bloc se vide, il ne se remplit pas à nouveau.
    let minutes = ws.knowledge.reduce((sum, k) => (attemptsOn(k.id, ws.attempts).at(-1)?.date === today ? sum + RECALL_MINUTES[k.kind] : sum), 0)
    for (const item of useful) {
      if (minutes + RECALL_MINUTES[item.kind] > RECALL_BLOCK_MINUTES) continue
      chosen.push(item)
      minutes += RECALL_MINUTES[item.kind]
    }
    return alternate(chosen)
  }

  function recallItem(recalled: Knowledge[]): WorkItem {
    const chapters = [...new Set(recalled.map((k) => k.chapterId))].map((id) => started.find((c) => c.id === id)!)
    const exam = chapters.map((c) => examOf(ws, c.id, today)).find((d) => d !== undefined)
    const [only] = chapters
    const count = recalled.length > 1 ? `${recalled.length} points de cours` : recalled[0]!.title
    return {
      key: 'recall', source: 'recall', refId: '', method: RECALL_METHOD, title: `Réciter : ${count}`,
      subjectId: chapters.every((c) => c.subjectId === only!.subjectId) ? only!.subjectId : null,
      minutes: recalled.reduce((sum, k) => sum + RECALL_MINUTES[k.kind], 0),
      score: 43 + (exam ? 15 : 0),
      reason: exam ? `Au programme : ${exam.title}, ${formatDueDate(exam.date, today).toLowerCase()}` : chapters.length > 1 ? `${chapters.length} chapitres mélangés, sans support` : `${only!.title}, sans support`,
      dueDate: null, inProgress: false, mandatory: false,
    }
  }
}

function group<T>(items: T[], keysOf: (item: T) => string[]): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    for (const key of keysOf(item)) {
      const list = groups.get(key)
      if (list) list.push(item)
      else groups.set(key, [item])
    }
  }
  return groups
}

/** Mélange les chapitres : un point de chacun, à tour de rôle. */
function alternate(items: Knowledge[]): Knowledge[] {
  const queues = [...group(items, (k) => [k.chapterId]).values()]
  const result: Knowledge[] = []
  for (let i = 0; result.length < items.length; i++) for (const queue of queues) if (queue[i]) result.push(queue[i]!)
  return result
}

const byScore = (a: WorkItem, b: WorkItem) => b.score - a.score || a.minutes - b.minutes || a.key.localeCompare(b.key)
