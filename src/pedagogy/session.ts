/**
 * Séance guidée d'une compétence : six étapes, du cours à l'exercice transversal.
 * Fonctions pures : tout se déduit des essais, rien n'est mémorisé à part. Quitter
 * l'application au milieu d'une séance ne perd donc rien.
 */
import { formatShortDate, type ISODate } from '../domain/dates'
import { stageLabels } from '../domain/labels'
import { exerciseStages, type Attempt, type AttemptStage, type Exercise, type Knowledge, type Skill, type Workspace } from '../domain/schema'
import { fits, pick, triedOn, type Recommendation } from './choice'
import { isToLearn, isUsedWell } from './course-role'
import { correctionStep, openCycles, type ErrorCycle } from './error-cycle'
import { attemptsForSkill, attemptsOn, isCorrected, isFluent, isProof, isRecallable, knowledgeState, MAX_LEVEL, skillMastery, SOLID_LEVEL, STAGE_RANK, streakIn, type SkillMastery } from './mastery'
import { pickedExercises, pickedReason } from './picked'
import { isSpent } from './priority'
import { isFromSheet } from './source'
import { isFamilySolved } from './variants'

export const SESSION_STEPS = 1 + exerciseStages.length
/** Au-delà, insister fatigue sans apprendre. */
const FAILURES_BEFORE_PAUSE = 2
/** Autant d'exercices réussis d'affilée dans un chapitre : ce niveau est su, la suite commence par le difficile. */
const STREAK_TO_HARD = 2

/** « absente » : rien d'enregistré pour cette étape. « passee » : trop facile, on commence plus haut. Aucune des deux ne bloque la suite. */
export type StepState = 'validee' | 'a_reprendre' | 'a_faire' | 'absente' | 'passee'

export interface SessionStep {
  stage: AttemptStage
  state: StepState
  detail: string
}

export interface SkillSession {
  mastery: SkillMastery
  steps: SessionStep[]
  errors: ErrorCycle[]
  /** Essais du jour sur cette compétence. */
  done: Attempt[]
  /** Raison d'arrêter les exercices pour aujourd'hui. */
  pause: string | null
  next: Recommendation | null
}

/**
 * Cours utile à la compétence : les points choisis, sinon tout le chapitre. `items` se récitent ;
 * `open` se consultent cours ouvert (méthodes, démonstrations hors khôlle).
 */
export function courseOf(ws: Workspace, skill: Skill, today: ISODate): { items: Knowledge[]; open: Knowledge[]; linked: boolean } {
  const recallable = ws.knowledge.filter(isRecallable)
  const chosen = recallable.filter((k) => skill.knowledgeIds.includes(k.id))
  const course = chosen.length > 0 ? chosen : recallable.filter((k) => k.chapterId === skill.chapterId)
  return { items: course.filter((k) => isToLearn(k, ws, today)), open: course.filter((k) => !isToLearn(k, ws, today)), linked: chosen.length > 0 }
}

/** La moitié des énoncés utiles suffit pour s'exercer : l'exercice montrera ceux qui manquent. */
export const isCourseReady = (known: number, total: number) => (total - known) * 2 <= total
/** Énoncés à réciter avant de pouvoir s'exercer. */
export const missingCourse = (known: number, total: number) => Math.max(0, Math.ceil(total / 2) - known)

/** Énoncés pas encore restitués, ratés d'abord. Un exercice réussi seul dispense de les réciter. */
export function unknownCourse(ws: Workspace, skill: Skill, items: Knowledge[]): Knowledge[] {
  const states = items.filter((k) => !isUsedWell(k, [skill], ws.attempts)).map((item) => ({ item, state: knowledgeState(item.id, ws.attempts) }))
  return [...states.filter((s) => s.state === 'a_revoir'), ...states.filter((s) => s.state === 'non_verifiee')].map((s) => s.item)
}

function theoryStep(ws: Workspace, skill: Skill, today: ISODate): { step: SessionStep; next: Knowledge | null } {
  const { items, open, linked } = courseOf(ws, skill, today)
  if (items.length === 0) return { step: { stage: 'theorie', state: 'absente', detail: open.length > 0 ? 'Rien à réciter : garde ton cours ouvert' : 'Aucun point de cours enregistré' }, next: null }
  const unknown = unknownCourse(ws, skill, items)
  const missed = unknown.filter((k) => knowledgeState(k.id, ws.attempts) === 'a_revoir')
  const known = items.length - unknown.length
  const ready = isCourseReady(known, items.length)
  return {
    step: {
      stage: 'theorie',
      state: ready ? 'validee' : missed.length > 0 ? 'a_reprendre' : 'a_faire',
      detail: `${known} sur ${items.length} ${known > 1 ? 'restitués' : 'restitué'}${linked ? '' : ' dans le chapitre'}`,
    },
    next: ready ? null : unknown[0]!,
  }
}

const isEchecPending = (own: Attempt[], stage: Exercise['stage']) =>
  own.some((a, i) => a.stage === stage && a.result === 'echec' && !own.slice(i + 1).some((later) => isProof(later) && STAGE_RANK[later.stage] >= STAGE_RANK[stage]))

function exerciseStep(ws: Workspace, skill: Skill, own: Attempt[], stage: Exercise['stage']): SessionStep {
  if (isEchecPending(own, stage)) {
    const last = own.findLast((a) => a.stage === stage && a.result === 'echec')!
    return { stage, state: 'a_reprendre', detail: `Échec le ${formatShortDate(last.date)}, à rattraper` }
  }
  const direct = own.findLast((a) => a.stage === stage && isProof(a))
  if (direct) return { stage, state: 'validee', detail: `Réussi seul le ${formatShortDate(direct.date)}` }
  // Réussir plus difficile vaut pour les étapes précédentes, mais rien ne remplace un exercice transversal.
  if (own.some((a) => isProof(a) && STAGE_RANK[a.stage] > STAGE_RANK[stage])) return { stage, state: 'validee', detail: 'Couverte par une étape plus difficile' }
  const available = ws.exercises.filter((e) => e.stage === stage && e.skillIds.includes(skill.id)).length
  const last = own.findLast((a) => a.stage === stage)
  if (last) return { stage, state: 'a_faire', detail: isCorrected(last) ? 'Corrigé lu : à refaire seul' : last.result === 'partiel' ? 'Partiel : à réussir en entier' : last.autonomy === 'seul' ? 'Rédaction à reprendre' : 'Réussi avec aide : à refaire seul' }
  if (available === 0) return { stage, state: stage === 'comprehension' ? 'absente' : 'a_faire', detail: 'Aucun exercice enregistré' }
  return { stage, state: 'a_faire', detail: available > 1 ? `${available} exercices disponibles` : '1 exercice disponible' }
}

/** Deux exercices ratés le même jour : mieux vaut comprendre que recommencer. */
export function pauseReason(skillId: string, attempts: Attempt[], today: ISODate): string | null {
  const failures = attemptsForSkill(skillId, attempts).filter((a) => a.date === today && a.result !== 'reussi')
  if (failures.length < FAILURES_BEFORE_PAUSE) return null
  return 'Deux exercices non réussis aujourd’hui. Laisse celle-ci : reprends le cours et le corrigé, puis reviens demain. En attendant, passe à la suite.'
}

/**
 * Exercices de TD, de DM ou de DS de cette compétence que l'étudiant n'a pas encore réussis seul. Une fois un
 * exercice intermédiaire réussi, les applications directes de la feuille n'apprendraient plus rien. Une méthode
 * réussie vite et seul n'en garde que les plus durs : personne ne finit tous les exercices d'une feuille.
 */
export function sheetsLeft(ws: Workspace, skill: Skill): Exercise[] {
  const isPast = attemptsForSkill(skill.id, ws.attempts).some((a) => isProof(a) && STAGE_RANK[a.stage] >= STAGE_RANK.intermediaire)
  const least = isFluent(skill.id, ws.attempts) ? STAGE_RANK.difficile : isPast ? STAGE_RANK.intermediaire : 0
  return ws.exercises.filter((e) => e.skillIds.includes(skill.id) && !e.final && STAGE_RANK[e.stage] >= least && isFromSheet(e, ws.documents) && !isFamilySolved(e, ws))
}

/** Dernier exercice qui a coincé : pas réussi, ou réussi avec de l'aide. */
const lastBlocked = (own: Attempt[]) => own.findLast((a) => a.result !== 'reussi' || a.autonomy !== 'seul')

/**
 * Première étape utile. Refaire ce qu'on sait déjà ne fait pas progresser : on commence au niveau intermédiaire,
 * et par le difficile quand le chapitre se passe bien. On ne redescend que s'il a bloqué, au cran juste en dessous.
 * Faute d'exercice à ce niveau, on prend le plus dur qui existe.
 */
function entryRank(ws: Workspace, skill: Skill, related: Exercise[], own: Attempt[]): number {
  const blocked = lastBlocked(own)
  const wanted =
    blocked ? stepDown(ws, related, STAGE_RANK[blocked.stage])
    : streakIn(skill.chapterId, ws.attempts) >= STREAK_TO_HARD ? STAGE_RANK.difficile
    : STAGE_RANK.intermediaire
  return related.length === 0 ? wanted : Math.min(wanted, Math.max(...related.map((e) => STAGE_RANK[e.stage])))
}

/** Un cran sous le niveau raté : le plus dur qui ait un énoncé neuf, sans descendre sous l'application directe. */
function stepDown(ws: Workspace, related: Exercise[], failed: number): number {
  const fresh = related.filter((e) => attemptsOn(e.id, ws.attempts).length === 0).map((e) => STAGE_RANK[e.stage])
  return Math.max(STAGE_RANK.application, ...fresh.filter((rank) => rank < failed), fresh.some((rank) => rank < failed) ? 0 : failed - 1)
}

/** Exercices de la compétence. Tant qu'elle n'a jamais été essayée, une annale ou un hors programme attend, s'il existe autre chose. */
function relatedTo(ws: Workspace, skill: Skill): Exercise[] {
  const all = ws.exercises.filter((e) => e.skillIds.includes(skill.id) && !e.final)
  if (attemptsForSkill(skill.id, ws.attempts).length > 0) return all
  const first = all.filter((e) => e.stage !== 'transversal')
  return first.some((e) => STAGE_RANK[e.stage] >= STAGE_RANK.intermediaire) ? first : all
}

/** Pour entretenir une méthode solide : jamais une application directe s'il existe autre chose. */
function hardEnough(related: Exercise[]): Exercise[] {
  const hard = related.filter((e) => STAGE_RANK[e.stage] >= STAGE_RANK.intermediaire)
  return hard.length > 0 ? hard : related.filter((e) => e.stage !== 'comprehension')
}

/** Exercice de la première étape non validée ; « a_ajouter » si aucun ne convient. Les étapes franchies, le reste du TD suit. */
export function nextExercise(ws: Workspace, skill: Skill, today: ISODate, mastery = skillMastery(skill.id, ws.attempts)): Recommendation | null {
  const related = relatedTo(ws, skill)
  const left = sheetsLeft(ws, skill)
  const entry = entryRank(ws, skill, related, mastery.attempts)
  const steps = exerciseStages.filter((stage) => STAGE_RANK[stage] >= entry).map((stage) => exerciseStep(ws, skill, mastery.attempts, stage))
  // Il a bloqué : un exercice neuf un cran plus bas d'abord, puis il revient à ce niveau.
  const blocked = lastBlocked(mastery.attempts)
  const easier = blocked && steps.find((s) => STAGE_RANK[s.stage] < STAGE_RANK[blocked.stage] && s.state === 'a_faire' && related.some((e) => e.stage === s.stage && attemptsOn(e.id, ws.attempts).length === 0))
  const step = easier ?? steps.find((s) => s.state === 'a_reprendre') ?? steps.find((s) => s.state === 'a_faire')
  if (!step || mastery.level === MAX_LEVEL) {
    // Les exercices durs de ses feuilles, puis les autres (hors programme compris), puis le reste du TD.
    const isHard = (e: Exercise) => STAGE_RANK[e.stage] >= STAGE_RANK.difficile
    const exercise = pick(ws, related.filter(isHard), 'transversal', today) ?? pick(ws, left, 'difficile', today)
    if (exercise) return { type: 'exercice', exercise, skill, reason: isFromSheet(exercise, ws.documents) ? 'Méthode acquise : il reste des exercices de ton prof.' : 'Méthode acquise : plus dur, maintenant.' }
    if (mastery.level === MAX_LEVEL) return null
  }
  // Toutes les étapes sont franchies : il reste à confirmer au plus haut niveau.
  const stage = (step?.stage ?? 'transversal') as Exercise['stage']
  const usable = related.filter((e) => fits(e, stage))
  // Rien à ce niveau : plus dur vaut mieux que plus facile.
  const harder = () => pick(ws, related.filter((e) => STAGE_RANK[e.stage] > STAGE_RANK[stage]), stage, today)
  // Une méthode pas encore solide se confirme avec un deuxième exercice, même un cran plus bas. Tous réussis le même jour,
  // un seul refait plus tard suffit : sans cela elle resterait bloquée.
  const serious = related.filter((e) => STAGE_RANK[e.stage] >= STAGE_RANK.intermediaire)
  const toConfirm = () => {
    if (mastery.level >= SOLID_LEVEL) return null
    const needsAnotherDay = Boolean(skill.rank) && serious.filter((e) => attemptsOn(e.id, ws.attempts).some(isProof)).length >= 2
    return pick(ws, serious, stage, today, needsAnotherDay)
  }
  // Une méthode solide d'un chapitre trié revient de mémoire, quitte à refaire un exercice d'il y a plus d'une semaine.
  const exercise = pick(ws, usable, stage, today) ?? harder() ?? (skill.rank && mastery.level >= SOLID_LEVEL ? pick(ws, hardEnough(related), stage, today, true) : null) ?? pick(ws, left, stage, today) ?? toConfirm()
  if (exercise) {
    const reason = step?.state === 'a_reprendre' || exercise.stage !== step?.stage ? mastery.missing! : `Étape ${STAGE_RANK[stage] + 1} sur ${SESSION_STEPS} : ${stageLabels[stage].toLowerCase()}.`
    return { type: 'exercice', exercise, skill, reason }
  }
  if (skill.rank && usable.some((e) => isSpent(e.id, ws.attempts)) && !usable.some((e) => triedOn(ws, e.id, today))) {
    return { type: 'a_ajouter', stage, skill, spent: true, reason: 'Raté deux fois : le même énoncé ne t’apprendrait plus rien. Il te faut une autre explication, puis un autre exercice.' }
  }
  return {
    type: 'a_ajouter',
    stage,
    skill,
    reason: usable.some((e) => triedOn(ws, e.id, today))
      ? 'Déjà travaillée aujourd’hui : reprends-la un autre jour, ou prends un exercice différent.'
      : `Aucun exercice «\u00a0${stageLabels[stage].toLowerCase()}\u00a0» à faire n’est enregistré pour cette compétence.`,
  }
}

/** Une étape trop facile ne reste pas « à faire ». */
const skipped = (step: SessionStep, entry: number): SessionStep =>
  step.state === 'a_faire' && STAGE_RANK[step.stage] < entry ? { ...step, state: 'passee', detail: 'Passée : tu commences plus haut' } : step

export function skillSession(ws: Workspace, skill: Skill, today: ISODate): SkillSession {
  const mastery = skillMastery(skill.id, ws.attempts)
  const theory = theoryStep(ws, skill, today)
  const entry = entryRank(ws, skill, relatedTo(ws, skill), mastery.attempts)
  const steps = [theory.step, ...exerciseStages.map((stage) => skipped(exerciseStep(ws, skill, mastery.attempts, stage), entry))]
  const errors = openCycles(ws, [skill.id], today)
  const course = new Set(courseOf(ws, skill, today).items.map((k) => k.id))
  const pause = pauseReason(skill.id, ws.attempts, today)

  const recall = (item: Knowledge, reason: string): Recommendation => ({ type: 'connaissance', item, reason })
  const toConfirm = ws.knowledge.find((k) => course.has(k.id) && knowledgeState(k.id, ws.attempts) === 'a_confirmer' && !triedOn(ws, k.id, today))
  const practice = nextExercise(ws, skill, today, mastery)
  const confirm = toConfirm && recall(toConfirm, 'Restituée une fois : à confirmer un autre jour.')
  // Un exercice choisi par l'étudiant, ou proposé par Claude, passe devant l'ordre de la séance, même en pause.
  const chosen = pickedExercises(ws).find((e) => e.skillIds.includes(skill.id))
  // Toutes les étapes franchies : confirmer le cours vaut mieux que chercher un exercice de plus.
  const complete = steps.every((s) => s.state !== 'a_faire' && s.state !== 'a_reprendre')
  const last = complete && practice?.type === 'a_ajouter' ? [confirm, practice] : [practice, confirm]
  const course1st = theory.next && recall(theory.next, theory.step.state === 'a_reprendre' ? 'Le cours d’abord : un point reste mal su.' : `Étape 1 sur ${SESSION_STEPS} : vérifie le cours sans support.`)
  const candidates = [
    correctionStep(errors),
    // Chapitre trié, ou exercice du prof à faire : chercher d'abord. Le cours ne revient que si une erreur en vient, ou faute d'exercice.
    ...(skill.rank || sheetsLeft(ws, skill).length > 0 ? [...last.filter((r) => r?.type !== 'a_ajouter' || r.spent), course1st, ...last] : [course1st, ...last]),
  ].filter((r) => r !== null && r !== undefined)
  const allowed = pause ? candidates.filter((r) => r.type === 'connaissance') : candidates

  return {
    mastery,
    steps,
    errors,
    done: [...mastery.attempts, ...[...course].flatMap((id) => attemptsOn(id, ws.attempts))].filter((a) => a.date === today).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    pause,
    next: chosen ? { type: 'exercice', exercise: chosen, skill, reason: `${pickedReason(chosen)}.` } : allowed[0] ?? null,
  }
}

/** Ce que l'essai prouve réellement, sans félicitation. */
export function verdict(a: Attempt): string {
  if (a.targetType === 'connaissance') {
    return a.result === 'reussi' ? 'Exact. Deux jours différents sont nécessaires.' : a.result === 'partiel' ? 'Incomplet : à reprendre.' : 'Pas su : à reprendre.'
  }
  if (isCorrected(a)) return 'Corrigé lu : à refaire seul, avec d’autres valeurs.'
  if (a.result !== 'reussi') return a.result === 'partiel' ? 'Partiel : ne prouve rien.' : 'Échec noté dans le carnet.'
  if (a.autonomy !== 'seul') return 'Réussi avec aide : ne compte pas comme preuve.'
  if (a.writing === 'insuffisante') return 'Rédaction insuffisante : ne compte pas comme preuve.'
  if (a.stage === 'comprehension') return 'Compris, mais une question de compréhension ne prouve pas la compétence.'
  return 'Réussi seul : preuve enregistrée.'
}
