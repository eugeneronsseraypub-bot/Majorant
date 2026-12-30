/**
 * Programme d'entraînement : quelles compétences et quels points de cours travailler aujourd'hui.
 * Fonctions pures. Quatre principes d'apprentissage, dans cet ordre :
 *
 * 1. rappel actif : réciter sans support, à intervalles croissants ;
 * 2. couverture : chaque compétence d'un chapitre commencé reçoit assez d'exercices pour
 *    devenir solide avant l'échéance, à un rythme calculé ;
 * 3. espacement : une compétence ne revient pas deux fois le même jour, ni après un exercice qui la travaille déjà ;
 * 4. alternance : les chapitres se mélangent au lieu de se suivre.
 *
 * Les chapitres s'ouvrent dans l'ordre du cours, et ceux que l'étudiant connaît ne se réapprennent
 * pas : un exercice difficile y revient de temps en temps (voir pathway.ts). Une annale de DS ou un hors
 * programme s'ajoute tous les deux jours aux chapitres en cours.
 *
 * Dans un chapitre trié, seul l'essentiel est au programme jusqu'à ce qu'il soit solide, puis l'épreuve
 * finale du chapitre (voir pedagogy/priority.ts). Le chapitre est alors tenu : ses méthodes essentielles reviennent
 * de plus en plus tard, et le reste remplit le temps libre sans retarder les chapitres suivants.
 *
 * Les exercices des TD, DM et DS passent devant ceux du cours, puis ceux de Claude (voir pedagogy/source.ts).
 *
 * Tout savoir par cœur est impossible : seuls se récitent le programme de khôlle et les énoncés
 * qu'aucun exercice réussi n'a encore utilisés (voir pedagogy/course-role.ts).
 */
import { addDays, daysBetween, formatDueDate, type ISODate } from '../domain/dates'
import type { Chapter, Deadline, Exercise, Knowledge, Skill, Workspace } from '../domain/schema'
import type { Recommendation } from '../pedagogy/choice'
import { isToLearn, isUsedWell, kholleOf } from '../pedagogy/course-role'
import { EXPLAIN_MINUTES, RECALL_MINUTES, STAGE_MINUTES } from '../pedagogy/durations'
import { attemptsForSkill, attemptsOn, isFluent, isProof, knowledgeState, skillMastery, SOLID_LEVEL } from '../pedagogy/mastery'
import { EXPLAIN_METHOD, FINAL_METHOD, practiceMethod, RECALL_METHOD } from '../pedagogy/method'
import { chapterFocus, heldBack, rankOf, servesOf, steadyAttempts } from '../pedagogy/priority'
import { chapterProgress } from '../pedagogy/progress'
import { courseOf, missingCourse, nextExercise, sheetsLeft, skillSession, unknownCourse } from '../pedagogy/session'
import { INTERVALS } from '../pedagogy/spaced-repetition'
import { balanceOf, KHOLLE_SOON_DAYS, type Balance } from './balance'
import type { WorkItem } from './engine'
import { challengeOf, type Challenge, examOf, openChapters, PACE_HORIZON_DAYS, reminderOf } from './pathway'

/** Au-delà, réciter fatigue plus qu'il n'apprend. */
const RECALL_BLOCK_MINUTES = 20
/** Les trois jours avant une khôlle, ses questions de cours prennent plus de place. */
const KHOLLE_BLOCK_MINUTES = 30
const KHOLLE_BONUS = 25
/** Correction de trajectoire quand la semaine penche trop d'un côté. */
const BALANCE_SHIFT: Record<Balance['state'], number> = { equilibre: 0, inconnu: 0, trop_de_cours: -20, trop_d_exercices: 8 }
/** Durée visée pour rendre solide un chapitre sans évaluation annoncée. */
const DEFAULT_DAYS = 10
const MAX_PER_CHAPTER = 5
const MAX_ITEMS = 8
/** Au programme d'une évaluation proche. */
export const EXAM_BONUS = 22
/** Pénalité du deuxième exercice d'un même chapitre, du troisième… : les autres chapitres s'intercalent. */
const INTERLEAVING = 5
/** Et du deuxième chapitre d'une même matière : aucune matière n'attend que les autres soient finies. */
const SUBJECT_STEP = 5
/** « Comprendre autrement » demande Claude et du temps : la ligne reste dans la liste, sans barrer la route aux exercices. */
const EXPLAIN_PENALTY = 25
/** L'épreuve finale d'un chapitre passe devant ses autres exercices. */
const FINAL_BONUS = 12
/** Un rappel passe après le premier exercice du chapitre en tête, avant le deuxième. */
const REMINDER_SCORE = 27
/** Une annale aussi, juste avant le rappel : elle porte sur le chapitre du moment. */
const CHALLENGE_SCORE = 27.5

export const activityMinutes = (next: Recommendation): number =>
  next.type === 'exercice' ? (next.exercise.targetMinutes ?? STAGE_MINUTES[next.exercise.stage]) : next.type === 'connaissance' ? RECALL_MINUTES[next.item.kind] : 0

/** Prochaine récitation : demain après un oubli, puis de plus en plus tard. Null si jamais récité. */
export function recallDueOn(id: string, ws: Pick<Workspace, 'attempts'>): ISODate | null {
  const own = attemptsOn(id, ws.attempts)
  const last = own.at(-1)
  if (!last) return null
  if (!isProof(last)) return addDays(last.date, INTERVALS[0])
  const streak = new Set(own.slice(own.findLastIndex((a) => !isProof(a)) + 1).map((a) => a.date)).size
  return addDays(last.date, INTERVALS[Math.min(streak, INTERVALS.length - 1)]!)
}

/** Solide, ou réussie vite et seul dans un chapitre trié : le programme passe à la suite. */
const isHeld = (skill: Skill, attempts: Workspace['attempts'], level = skillMastery(skill.id, attempts).level) => level >= SOLID_LEVEL || (skill.rank !== undefined && isFluent(skill.id, attempts))
/** Exercices réussis qui manquent, au moins, pour qu'une compétence soit tenue. */
const exercisesNeeded = (skill: Skill, attempts: Workspace['attempts']) => {
  const { level } = skillMastery(skill.id, attempts)
  return isHeld(skill, attempts, level) ? 0 : level === 2 ? 1 : 2
}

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
  /** Attend son tour : les chapitres précédents ne sont pas encore entamés jusqu'au bout. */
  waiting: boolean
  /** Chapitre trié : les nombres ne comptent que ce qui est au programme maintenant. */
  sorted: boolean
}

function paceOf(ws: Workspace, chapter: Chapter, skills: Skill[], today: ISODate): Omit<ChapterPace, 'blocked' | 'waiting' | 'sorted'> {
  const remaining = skills.reduce((sum, s) => sum + exercisesNeeded(s, ws.attempts), 0)
  const exam = examOf(ws, chapter.id, today, PACE_HORIZON_DAYS)
  const days = exam ? Math.max(1, daysBetween(today, exam.date)) : chapter.status === 'en_cours' ? DEFAULT_DAYS : Infinity
  return {
    chapter,
    skills: skills.length,
    solid: skills.filter((s) => isHeld(s, ws.attempts)).length,
    remaining,
    exam,
    perDay: Math.min(MAX_PER_CHAPTER, Math.max(1, Math.ceil(remaining / days))),
  }
}

/** Couverture des chapitres commencés, pour l'afficher : ce qui est solide, le rythme, ce qui bloque. */
export function chapterPaces(ws: Workspace, today: ISODate): ChapterPace[] {
  const exercisesOf = group(ws.exercises, (e) => e.skillIds)
  const isBlocked = (skill: Skill) => {
    if (isHeld(skill, ws.attempts) || workedOn(skill, ws, today)) return false
    return nextExercise({ ...ws, exercises: exercisesOf.get(skill.id) ?? [] }, skill, today)?.type === 'a_ajouter'
  }
  const open = openChapters(ws, today)
  const held = heldBack(ws)
  return ws.chapters.flatMap((chapter) => {
    if (chapter.status === 'a_venir' || chapter.status === 'connu') return []
    const skills = ws.skills.filter((s) => s.chapterId === chapter.id && !held.has(s.id))
    if (skills.length === 0) return []
    return [{ ...paceOf(ws, chapter, skills, today), blocked: skills.filter(isBlocked), waiting: !open.has(chapter.id), sorted: skills.some((s) => s.rank) }]
  })
}

const workedOn = (skill: Skill, ws: Workspace, today: ISODate) => attemptsForSkill(skill.id, ws.attempts).some((a) => a.date === today)

/** Ordre de passage dans un chapitre : échec, compétence à confirmer, nouvelle compétence, puis le reste. */
function turn(skill: Skill, ws: Workspace, today: ISODate): number {
  // Chapitre trié : une annale ratée se corrige dans le carnet d'erreurs, elle ne fait pas revenir la méthode tous les jours.
  const { level, failedStage, attempts } = skillMastery(skill.id, skill.rank ? steadyAttempts(ws) : ws.attempts)
  const last = attemptsForSkill(skill.id, ws.attempts).at(-1)
  if (!last) return 2
  const wait = daysBetween(last.date, today)
  // Un exercice plus facile réussi depuis l'échec : la méthode revient, mais elle ne passe plus devant tout le reste.
  if (failedStage !== null) return !skill.rank || !isProof(last) ? 0 : wait >= 2 ? 1 : 3
  // Chapitre trié : l'essentiel solide revient devant les nouvelles méthodes après une semaine, puis deux, puis un mois.
  const held = isHeld(skill, ws.attempts, level)
  if (held && skill.rank === 'essentiel' && wait >= INTERVALS[Math.min(Math.max(2, new Set(attempts.filter(isProof).map((a) => a.date)).size), INTERVALS.length - 1)]!) return 1
  // Méthode solide : le reste du TD vient un jour sur deux, plus souvent qu'une simple confirmation.
  if (held) return wait >= (sheetsLeft(ws, skill).length > 0 ? 2 : INTERVALS[1]) ? 4 : Infinity
  // Utile ou bonus : tout avoir vu une fois passe avant de confirmer.
  if (skill.rank && skill.rank !== 'essentiel') return 3
  return wait >= 2 ? 1 : 3
}

/**
 * Chapitre trié : après un exercice raté ou fait avec aide, un exercice proche suit le même jour, seul cette fois.
 * Un seul : au deuxième, la compétence attend demain. Pas après une annale ni un hors programme : ils sont faits pour coincer.
 */
function isToRedo(skill: Skill, ws: Workspace, today: ISODate): boolean {
  const done = attemptsForSkill(skill.id, ws.attempts).filter((a) => a.date === today)
  return skill.rank !== undefined && done.length === 1 && !isProof(done[0]!) && done[0]!.stage !== 'transversal'
}

type SessionWork = Pick<WorkItem, 'title' | 'detail' | 'exerciseId' | 'minutes' | 'method'>

const isExplaining = ({ method }: Pick<WorkItem, 'method'>) => method === EXPLAIN_METHOD

export interface Training {
  items: WorkItem[]
  /** Points de cours à réciter aujourd'hui, dans l'ordre. */
  recall: Knowledge[]
  /** Pour remplir le temps qu'il reste : la suite des chapitres ouverts, au-delà du rythme minimal. `skip` : clés déjà placées. `isWanted` : matières concernées. */
  ahead(minutes: number, skip: ReadonlySet<string>, isWanted?: (subjectId: string | null) => boolean): WorkItem[]
}

export function trainingOf(ws: Workspace, today: ISODate, importance: (subjectId: string | null) => number): Training {
  const started = ws.chapters.filter((c) => c.status !== 'a_venir')
  const open = openChapters(ws, today)
  const held = heldBack(ws)
  const secured = new Set(started.filter((c) => c.status !== 'connu' && chapterFocus(ws, c.id)?.secured).map((c) => c.id))
  const skillsOf = group(ws.skills.filter((s) => !held.has(s.id)), (s) => [s.chapterId])
  const knowledgeIn = group(ws.knowledge, (k) => [k.chapterId])
  const exercisesOf = group(ws.exercises, (e) => e.skillIds)
  const errorsOf = group(ws.errors, (e) => e.skillIds)
  const skillById = new Map(ws.skills.map((s) => [s.id, s]))
  /** Chapitres qui ont des exercices sans compétence reconnue. */
  const loose = new Set(ws.exercises.filter((e) => e.skillIds.length === 0 || !skillsOf.has(e.chapterId)).map((e) => e.chapterId))

  const items: WorkItem[] = []
  /** Points récités pendant la séance d'une compétence : inutile de les demander deux fois. */
  const covered = new Set<string>()
  for (const chapter of started) {
    const own = skillItems(chapter, skillsOf.get(chapter.id) ?? [])
    items.push(...(own.length === 0 && loose.has(chapter.id) && open.has(chapter.id) ? looseExercise(chapter) : own), ...finalItem(chapter))
  }
  const recall = recallBlock()
  const chosen = alternateSubjects(items, doneBySubject()).slice(0, MAX_ITEMS)
  const challenge = challengeOf(ws, today)
  // Une annale d'un chapitre connu tient lieu de rappel : pas deux retours en arrière le même jour.
  chosen.push(...(challenge ? challengeItem(challenge) : []), ...(challenge?.chapter.status === 'connu' ? [] : reminderItem()))
  if (recall.length > 0) chosen.push(recallItem(recall))
  return { items: chosen, recall, ahead }

  /** Exercices déjà faits aujourd'hui, par matière. */
  function doneBySubject(): Map<string | null, number> {
    const owner = new Map(ws.chapters.map((c) => [c.id, c.subjectId]))
    const done = new Map<string | null, number>()
    for (const a of ws.attempts) {
      const subjectId = owner.get(a.chapterId)
      if (a.date === today && a.targetType === 'exercice' && subjectId) done.set(subjectId, (done.get(subjectId) ?? 0) + 1)
    }
    return done
  }

  /** Rang parmi les chapitres ouverts de la matière : à égalité, l'ordre du cours l'emporte. Un chapitre tenu passe après. */
  function position(chapter: Chapter): number {
    if (secured.has(chapter.id)) return INTERLEAVING - 1
    const before = started.filter((c) => c.subjectId === chapter.subjectId && c.status === 'en_cours' && c.order < chapter.order && open.has(c.id) && !secured.has(c.id)).length
    return chapter.status === 'en_cours' ? Math.min(before, INTERLEAVING - 1) : 0
  }

  /**
   * La suite des chapitres ouverts, une compétence de chacun à tour de rôle, tant qu'elle tient dans ce temps.
   * Les chapitres tenus d'une matière n'ont qu'une place à eux tous : ce qui est neuf avance plus vite.
   */
  function ahead(minutes: number, skip: ReadonlySet<string>, isWanted: (subjectId: string | null) => boolean = () => true): WorkItem[] {
    const taken = new Set([...skip, ...chosen.map((i) => i.key)])
    const wanted = started
      .filter((c) => open.has(c.id) && isWanted(c.subjectId))
      .sort((a, b) => position(a) - position(b) || importance(b.subjectId) - importance(a.subjectId))
    const queueIn = (chapters: Chapter[]) => chapters
      .flatMap((chapter) => queueOf(skillsOf.get(chapter.id) ?? []).filter((s) => !taken.has(`skill:${s.skill.id}`)).map((s) => ({ chapter, ...s })))
      .sort((a, b) => a.turn - b.turn || rankOf(a.skill) - rankOf(b.skill))
    const queues = [...wanted.filter((c) => !secured.has(c.id)).map((c) => queueIn([c])), ...[...group(wanted.filter((c) => secured.has(c.id)), (c) => [c.subjectId]).values()].map(queueIn)]
    const added: WorkItem[] = []
    /** Méthodes déjà travaillées par un exercice du jour : elles attendent demain. */
    const busy = new Set(chosen.flatMap((i) => (i.exerciseId ? (ws.exercises.find((e) => e.id === i.exerciseId)?.skillIds ?? []) : [])))
    let left = minutes
    for (let round = 0; left > 0 && queues.some((q) => round < q.length); round++) {
      for (const queue of queues) {
        const own = queue[round]
        const work = own && !busy.has(own.skill.id) && sessionWork(own.skill)
        if (!work || work.minutes > left) continue
        left -= work.minutes
        for (const id of coveredBy(own.skill, work)) busy.add(id)
        added.push(skillItem(own.chapter, own.skill, own.turn, work, round))
      }
    }
    return added
  }

  function describe(chapter: Chapter, failed: boolean, fresh: boolean) {
    const exam = examOf(ws, chapter.id, today)
    return {
      score: 24 + (exam ? EXAM_BONUS : 0) + (failed && chapter.status !== 'connu' ? 8 : 0) + (chapter.status === 'en_cours' ? 4 : 0) - position(chapter) + importance(chapter.subjectId),
      reason: exam ? `Au programme : ${exam.title}, ${formatDueDate(exam.date, today).toLowerCase()}` : failed ? 'Échec à rattraper' : `${chapter.title}, ${fresh ? 'nouvelle compétence' : 'à confirmer'}`,
    }
  }

  /** Chapitre connu : seulement ce qui a été raté. Chapitre qui attend son tour : seulement ce qui est déjà entamé. */
  function isTeachable(chapter: Chapter, skill: Skill): boolean {
    if (chapter.status === 'connu') return skillMastery(skill.id, skill.rank ? steadyAttempts(ws) : ws.attempts).failedStage !== null
    return open.has(chapter.id) || attemptsForSkill(skill.id, ws.attempts).length > 0
  }

  /** Compétences à travailler aujourd'hui, la plus urgente d'abord. */
  function queueOf(skills: Skill[]): { skill: Skill; turn: number }[] {
    return skills
      .map((skill) => ({ skill, turn: isToRedo(skill, ws, today) ? 0 : workedOn(skill, ws, today) ? Infinity : turn(skill, ws, today) }))
      .filter((s) => s.turn !== Infinity)
      .sort((a, b) => a.turn - b.turn || rankOf(a.skill) - rankOf(b.skill))
  }

  /** Compétences travaillées par cette activité : un exercice qui en demande trois les fait avancer toutes. */
  function coveredBy(skill: Skill, work: SessionWork): string[] {
    return exercisesOf.get(skill.id)?.find((e) => e.id === work.exerciseId)?.skillIds ?? [skill.id]
  }

  /** `rank` : place de l'activité dans son chapitre, pour que les autres s'intercalent. */
  function skillItem(chapter: Chapter, skill: Skill, due: number, work: SessionWork, rank: number): WorkItem {
    const { score, reason: usual } = describe(chapter, due === 0, due === 2)
    const exercise = work.exerciseId ? exercisesOf.get(skill.id)?.find((e) => e.id === work.exerciseId) : undefined
    const reason = skill.rank ? sortedReason(chapter, skill, exercise, due, usual) : usual
    return {
      key: `skill:${skill.id}`, source: 'practice', refId: chapter.id, ...(!(chapter.status === 'connu' && work.exerciseId) && { skillId: skill.id }), subjectId: chapter.subjectId,
      ...work, score: score - rank * INTERLEAVING - (isExplaining(work) ? EXPLAIN_PENALTY : 0), reason, dueDate: null, inProgress: false, mandatory: false,
    }
  }

  /** Chapitre trié : à quoi sert l'exercice, plutôt que le nom du chapitre. */
  function sortedReason(chapter: Chapter, skill: Skill, exercise: Exercise | undefined, due: number, usual: string): string {
    if (examOf(ws, chapter.id, today)) return usual
    if (isToRedo(skill, ws, today)) return 'Un exercice proche, seul cette fois'
    if (due === 0) return usual
    return (exercise ? servesOf(exercise, ws.skills) : skill.serves) ?? usual
  }

  /** L'essentiel est solide : l'épreuve finale du chapitre, seule et chronométrée. */
  function finalItem(chapter: Chapter): WorkItem[] {
    if (!open.has(chapter.id)) return []
    const final = chapterFocus(ws, chapter.id)?.final
    if (final?.state !== 'ouverte') return []
    const { exercise } = final
    return [{
      key: `final:${exercise.id}`, source: 'practice', refId: chapter.id, exerciseId: exercise.id, method: FINAL_METHOD, title: exercise.title, subjectId: chapter.subjectId,
      minutes: exercise.targetMinutes ?? STAGE_MINUTES[exercise.stage], score: describe(chapter, false, false).score + FINAL_BONUS,
      reason: 'L’essentiel est tenu : vérifie-le', dueDate: null, inProgress: false, mandatory: false,
    }]
  }

  function skillItems(chapter: Chapter, all: Skill[]): WorkItem[] {
    const skills = all.filter((s) => isTeachable(chapter, s))
    if (skills.length === 0) return []
    const isSecured = secured.has(chapter.id)
    const quota = (isSecured ? 1 : paceOf(ws, chapter, skills, today).perDay) - skills.filter((s) => workedOn(s, ws, today) && !isToRedo(s, ws, today)).length
    const chosen: WorkItem[] = []
    /** Une méthode à comprendre autrement s'ajoute au compte du jour, une seule par chapitre : les autres avancent quand même. */
    const exercises = () => chosen.filter((i) => !isExplaining(i)).length
    const busy = new Set<string>()
    // Chapitre tenu : seulement ce qui se perd. Le reste vient avec le temps libre.
    for (const { skill, turn: due } of queueOf(skills).filter((s) => !isSecured || s.turn <= 1)) {
      if (exercises() >= quota) break
      const work = !busy.has(skill.id) && sessionWork(skill)
      if (!work || (isExplaining(work) && chosen.some(isExplaining))) continue
      chosen.push(skillItem(chapter, skill, due, work, exercises()))
      for (const id of coveredBy(skill, work)) busy.add(id)
    }
    return chosen
  }

  /** Données utiles à une seule compétence : relire toute la bibliothèque pour chacune serait trop lent. */
  function focus(skill: Skill): Workspace {
    const errors = errorsOf.get(skill.id) ?? []
    const course = knowledgeIn.get(skill.chapterId) ?? []
    const isLocal = errors.every((e) => e.skillIds.length === 1) && skill.knowledgeIds.every((id) => course.some((k) => k.id === id))
    if (!isLocal) return ws
    const exercises = exercisesOf.get(skill.id) ?? []
    // Les autres compétences de ces exercices servent à choisir celui qui en fait avancer le plus.
    const skills = [...new Set([skill.id, ...exercises.flatMap((e) => e.skillIds)])].flatMap((id) => skillById.get(id) ?? [])
    return { ...ws, errors, skills, knowledge: course, exercises }
  }

  /** Cours nécessaire puis exercice. Null si rien n'est faisable, ou si le carnet d'erreurs s'en charge déjà. */
  function sessionWork(skill: Skill): SessionWork | null {
    const own = focus(skill)
    const { next } = skillSession(own, skill, today)
    // Plus un seul énoncé utile : la séance propose de comprendre autrement, puis d'obtenir un autre exercice.
    if (next?.type === 'a_ajouter' && next.spent) return { title: `Comprendre autrement : ${skill.label}`, minutes: EXPLAIN_MINUTES, method: EXPLAIN_METHOD }
    if (!next || next.type === 'a_ajouter' || (next.error?.nextReviewOn && next.error.nextReviewOn <= today)) return null
    // L'activité porte le titre de l'exercice : c'est celui que l'étudiant retrouve dans le chapitre, la séance et le chat.
    if (next.type === 'exercice') return { title: next.exercise.title, detail: skill.label, exerciseId: next.exercise.id, minutes: activityMinutes(next), method: practiceMethod(next.exercise.stage) }
    // Chapitre trié : on cherche un exercice d'abord ; le cours ne se récite que si une erreur en vient.
    if (skill.rank && !next.error) return null
    const { items: course, linked } = courseOf(own, skill, today)
    // Le cours de tout un chapitre passe par le bloc de récitation, pas par chaque compétence.
    if (!linked) return null
    const exercise = nextExercise(own, skill, today)
    const missing = unknownCourse(own, skill, course)
    const unknown = missing.slice(0, missingCourse(course.length - missing.length, course.length))
    for (const k of unknown) covered.add(k.id)
    return { title: `${exercise?.type === 'exercice' ? 'Cours puis exercice' : 'Cours'} : ${skill.label}`, minutes: unknown.reduce((sum, k) => sum + RECALL_MINUTES[k.kind], 0) + (exercise ? activityMinutes(exercise) : 0), method: practiceMethod('theorie') }
  }

  /** Exercices sans compétence : ils restent proposés, un par chapitre et par jour. */
  function looseExercise(chapter: Chapter): WorkItem[] {
    if (ws.attempts.some((a) => a.chapterId === chapter.id && a.date === today && a.targetType === 'exercice')) return []
    const { next } = chapterProgress(ws, chapter.id, today)
    if (next?.type !== 'exercice' || next.skill || next.error) return []
    const { score, reason } = describe(chapter, false, false)
    return [{
      key: `practice:${chapter.id}`, source: 'practice', refId: chapter.id, exerciseId: next.exercise.id, method: practiceMethod(next.exercise.stage), title: next.exercise.title, subjectId: chapter.subjectId,
      minutes: activityMinutes(next), score, reason, dueDate: null, inProgress: false, mandatory: false,
    }]
  }

  /** Une annale ou un hors programme, plus dur que le TD, quand le chapitre s'y prête. */
  function challengeItem({ chapter, exercise, exam }: Challenge): WorkItem[] {
    if (chosen.some((i) => i.exerciseId === exercise.id)) return []
    return [{
      key: `challenge:${exercise.id}`, source: 'practice', refId: chapter.id, exerciseId: exercise.id, method: practiceMethod(exercise.stage), title: exercise.title, subjectId: chapter.subjectId,
      minutes: exercise.targetMinutes ?? STAGE_MINUTES[exercise.stage], score: CHALLENGE_SCORE + (exam ? EXAM_BONUS : 0) + importance(chapter.subjectId),
      reason: servesOf(exercise, ws.skills) ?? `Plus dur, maintenant : ${chapter.title}`, dueDate: null, inProgress: false, mandatory: false,
    }]
  }

  /** Un exercice difficile d'un chapitre connu, de temps en temps. Raté, il rouvre sa compétence, et elle seule. */
  function reminderItem(): WorkItem[] {
    const reminder = reminderOf(ws, today)
    if (!reminder) return []
    const { chapter, exercise, exam } = reminder
    return [{
      key: `reminder:${exercise.id}`, source: 'practice', refId: chapter.id, exerciseId: exercise.id, method: practiceMethod(exercise.stage), title: exercise.title, subjectId: chapter.subjectId,
      minutes: exercise.targetMinutes ?? STAGE_MINUTES[exercise.stage], score: REMINDER_SCORE + (exam ? EXAM_BONUS : 0) + importance(chapter.subjectId),
      reason: exam ? `Au programme : ${exam.title}, ${formatDueDate(exam.date, today).toLowerCase()}` : `Pour ne pas rouiller : ${chapter.title}`,
      dueDate: null, inProgress: false, mandatory: false,
    }]
  }

  /** Khôlle : chaque question revient tous les jours jusqu'à être sue. */
  function dueOn(item: Knowledge, kholle: Deadline | undefined): ISODate | null {
    const last = attemptsOn(item.id, ws.attempts).at(-1)
    if (kholle && last && knowledgeState(item.id, ws.attempts) !== 'sue') return addDays(last.date, 1)
    return recallDueOn(item.id, ws)
  }

  /** La khôlle d'abord, puis ce qui risque d'être oublié, puis le cours jamais vérifié ; les chapitres alternent. */
  function recallBlock(): Knowledge[] {
    const status = new Map(ws.chapters.map((c) => [c.id, c.status]))
    /** Cours d'un chapitre ouvert, ou déjà récité une fois dans un chapitre qui attend. Un chapitre connu ne se récite plus. */
    const isActive = (k: Knowledge) => open.has(k.chapterId) || (['en_cours', 'termine'].includes(status.get(k.chapterId) ?? '') && attemptsOn(k.id, ws.attempts).length > 0)
    const isAsked = (k: Knowledge) => {
      const kholle = kholleOf(k, ws, today)
      // Une question cochée pour une khôlle compte même si son chapitre est encore « à venir ».
      return kholle !== undefined && (Boolean(kholle.knowledgeIds?.length) || (status.get(k.chapterId) ?? 'a_venir') !== 'a_venir')
    }
    const candidates = ws.knowledge
      .filter((k) => (isActive(k) || isAsked(k)) && isToLearn(k, ws, today) && !covered.has(k.id))
      .map((item) => {
        const kholle = kholleOf(item, ws, today)
        return { item, kholle, due: dueOn(item, kholle), exam: examOf(ws, item.chapterId, today) !== undefined }
      })
      .filter((k) => k.due === null || k.due <= today)
      .sort((a, b) => (a.kholle?.date ?? '9').localeCompare(b.kholle?.date ?? '9') || Number(b.exam) - Number(a.exam) || Number(a.due === null) - Number(b.due === null) || (a.due ?? '').localeCompare(b.due ?? ''))
    // Le cours d'un chapitre se récite au fil des compétences qui l'utilisent ; ici, seulement ce qu'aucune n'utilise.
    const linked = new Set(ws.skills.flatMap((s) => s.knowledgeIds))
    // Un énoncé déjà utilisé dans un exercice réussi ne se récite plus, sauf pour une khôlle.
    const useful = candidates.filter((k) => k.kholle || ((k.due !== null || !linked.has(k.item.id)) && !isUsedWell(k.item, skillsOf.get(k.item.chapterId) ?? [], ws.attempts)))
    const budget = useful.some((k) => k.kholle && daysBetween(today, k.kholle.date) <= KHOLLE_SOON_DAYS) ? KHOLLE_BLOCK_MINUTES : RECALL_BLOCK_MINUTES
    const chosen: Knowledge[] = []
    // Ce qui est déjà récité aujourd'hui compte : le bloc se vide, il ne se remplit pas à nouveau.
    let minutes = ws.knowledge.reduce((sum, k) => (attemptsOn(k.id, ws.attempts).at(-1)?.date === today ? sum + RECALL_MINUTES[k.kind] : sum), 0)
    for (const { item } of useful) {
      if (minutes + RECALL_MINUTES[item.kind] > budget) continue
      chosen.push(item)
      minutes += RECALL_MINUTES[item.kind]
    }
    return alternate(chosen)
  }

  function recallItem(recalled: Knowledge[]): WorkItem {
    const chapters = [...new Set(recalled.map((k) => k.chapterId))].map((id) => ws.chapters.find((c) => c.id === id)!)
    const exam = chapters.map((c) => examOf(ws, c.id, today)).find((d) => d !== undefined)
    const kholle = recalled.map((k) => kholleOf(k, ws, today)).filter((d) => d !== undefined).sort((a, b) => a.date.localeCompare(b.date))[0]
    const soon = kholle && daysBetween(today, kholle.date) <= KHOLLE_SOON_DAYS
    const event = kholle ?? exam
    const [only] = chapters
    const count = recalled.length > 1 ? `${recalled.length} points de cours` : recalled[0]!.title
    return {
      key: 'recall', source: 'recall', refId: '', ...(chapters.length === 1 && { chapterId: only!.id }), method: RECALL_METHOD, title: `Réciter : ${count}`,
      subjectId: chapters.every((c) => c.subjectId === only!.subjectId) ? only!.subjectId : null,
      minutes: recalled.reduce((sum, k) => sum + RECALL_MINUTES[k.kind], 0),
      score: 43 + (soon ? KHOLLE_BONUS : exam ? 15 : 0) + (soon ? 0 : BALANCE_SHIFT[balanceOf(ws, today).state]),
      reason: event ? `Au programme : ${event.title}, ${formatDueDate(event.date, today).toLowerCase()}` : chapters.length > 1 ? `${chapters.length} chapitres mélangés, sans support` : `${only!.title}, sans support`,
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

/** Du plus urgent au moins urgent, chaque activité de plus dans une même matière, déjà faite comprise, cédant un peu de terrain aux autres. */
function alternateSubjects(items: WorkItem[], done: Map<string | null, number>): WorkItem[] {
  const seen = new Map(done)
  return items.sort(byScore).map((item) => {
    const before = seen.get(item.subjectId) ?? 0
    seen.set(item.subjectId, before + 1)
    return { ...item, score: item.score - before * SUBJECT_STEP }
  }).sort(byScore)
}

const byScore = (a: WorkItem, b: WorkItem) => b.score - a.score || a.minutes - b.minutes || a.key.localeCompare(b.key)
