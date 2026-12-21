/**
 * Séance guidée d'une compétence : six étapes, du cours à l'exercice transversal.
 * Fonctions pures : tout se déduit des essais, rien n'est mémorisé à part. Quitter
 * l'application au milieu d'une séance ne perd donc rien.
 */
import { formatShortDate, type ISODate } from '../domain/dates'
import { stageLabels } from '../domain/labels'
import { exerciseStages, type Attempt, type AttemptStage, type Exercise, type Knowledge, type Skill, type Workspace } from '../domain/schema'
import { fits, pick, triedOn, type Recommendation } from './choice'
import { correctionStep, openCycles, type ErrorCycle } from './error-cycle'
import { attemptsForSkill, attemptsOn, isProof, isRecallable, knowledgeState, MAX_LEVEL, skillMastery, STAGE_RANK, type SkillMastery } from './mastery'

export const SESSION_STEPS = 1 + exerciseStages.length
/** Au-delà, insister fatigue sans apprendre. */
const FAILURES_BEFORE_PAUSE = 2

/** « absente » : rien d'enregistré pour cette étape, qui ne bloque pas la suite. */
export type StepState = 'validee' | 'a_reprendre' | 'a_faire' | 'absente'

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

/** Cours utile à la compétence : les points choisis, sinon tout le chapitre. */
export function courseOf(ws: Workspace, skill: Skill): { items: Knowledge[]; linked: boolean } {
  const recallable = ws.knowledge.filter(isRecallable)
  const chosen = recallable.filter((k) => skill.knowledgeIds.includes(k.id))
  if (chosen.length > 0) return { items: chosen, linked: true }
  return { items: recallable.filter((k) => k.chapterId === skill.chapterId), linked: false }
}

/** Les points choisis doivent tous être restitués ; pour un chapitre entier, la moitié suffit pour s'exercer. */
export const isCourseReady = (known: number, total: number, linked: boolean) => (linked ? known === total : (total - known) * 2 <= total)

function theoryStep(ws: Workspace, skill: Skill): { step: SessionStep; next: Knowledge | null } {
  const { items, linked } = courseOf(ws, skill)
  if (items.length === 0) return { step: { stage: 'theorie', state: 'absente', detail: 'Aucun point de cours enregistré' }, next: null }
  const states = items.map((item) => ({ item, state: knowledgeState(item.id, ws.attempts) }))
  const missed = states.filter((s) => s.state === 'a_revoir')
  const unknown = [...missed, ...states.filter((s) => s.state === 'non_verifiee')]
  const known = items.length - unknown.length
  const ready = isCourseReady(known, items.length, linked)
  return {
    step: {
      stage: 'theorie',
      state: ready ? 'validee' : missed.length > 0 ? 'a_reprendre' : 'a_faire',
      detail: `${known} sur ${items.length} ${known > 1 ? 'restitués' : 'restitué'}${linked ? '' : ' dans le chapitre'}`,
    },
    next: ready ? null : unknown[0]!.item,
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
  if (last) return { stage, state: 'a_faire', detail: last.result === 'partiel' ? 'Partiel : à réussir en entier' : last.autonomy === 'seul' ? 'Rédaction à reprendre' : 'Réussi avec aide : à refaire seul' }
  if (available === 0) return { stage, state: stage === 'comprehension' ? 'absente' : 'a_faire', detail: 'Aucun exercice enregistré' }
  return { stage, state: 'a_faire', detail: available > 1 ? `${available} exercices disponibles` : '1 exercice disponible' }
}

/** Deux exercices ratés le même jour : mieux vaut comprendre que recommencer. */
export function pauseReason(skillId: string, attempts: Attempt[], today: ISODate): string | null {
  const failures = attemptsForSkill(skillId, attempts).filter((a) => a.date === today && a.result !== 'reussi')
  if (failures.length < FAILURES_BEFORE_PAUSE) return null
  return 'Deux exercices non réussis aujourd’hui. Arrête-toi là : reprends le cours et le corrigé, puis reviens demain.'
}

/** Exercice de la première étape non validée ; « a_ajouter » si aucun ne convient. */
export function nextExercise(ws: Workspace, skill: Skill, today: ISODate, mastery = skillMastery(skill.id, ws.attempts)): Recommendation | null {
  if (mastery.level === MAX_LEVEL) return null
  const related = ws.exercises.filter((e) => e.skillIds.includes(skill.id))
  const steps = exerciseStages.map((stage) => exerciseStep(ws, skill, mastery.attempts, stage))
  const step = steps.find((s) => s.state === 'a_reprendre') ?? steps.find((s) => s.state === 'a_faire')
  // Toutes les étapes sont franchies : il reste à confirmer au plus haut niveau.
  const stage = (step?.stage ?? 'transversal') as Exercise['stage']
  const usable = related.filter((e) => fits(e, stage))
  const exercise = pick(ws, usable, stage, today)
  if (exercise) {
    const reason = step?.state === 'a_reprendre' || exercise.stage !== step?.stage ? mastery.missing! : `Étape ${STAGE_RANK[stage] + 1} sur ${SESSION_STEPS} : ${stageLabels[stage].toLowerCase()}.`
    return { type: 'exercice', exercise, skill, reason }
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

export function skillSession(ws: Workspace, skill: Skill, today: ISODate): SkillSession {
  const mastery = skillMastery(skill.id, ws.attempts)
  const theory = theoryStep(ws, skill)
  const steps = [theory.step, ...exerciseStages.map((stage) => exerciseStep(ws, skill, mastery.attempts, stage))]
  const errors = openCycles(ws, [skill.id], today)
  const course = new Set(courseOf(ws, skill).items.map((k) => k.id))
  const pause = pauseReason(skill.id, ws.attempts, today)

  const recall = (item: Knowledge, reason: string): Recommendation => ({ type: 'connaissance', item, reason })
  const toConfirm = ws.knowledge.find((k) => course.has(k.id) && knowledgeState(k.id, ws.attempts) === 'a_confirmer' && !triedOn(ws, k.id, today))
  const practice = nextExercise(ws, skill, today, mastery)
  const confirm = toConfirm && recall(toConfirm, 'Restituée une fois : à confirmer un autre jour.')
  // Toutes les étapes franchies : confirmer le cours vaut mieux que chercher un exercice de plus.
  const complete = steps.every((s) => s.state === 'validee' || s.state === 'absente')
  const last = complete && practice?.type === 'a_ajouter' ? [confirm, practice] : [practice, confirm]
  const candidates = [
    correctionStep(errors),
    theory.next && recall(theory.next, theory.step.state === 'a_reprendre' ? 'Le cours d’abord : un point reste mal su.' : `Étape 1 sur ${SESSION_STEPS} : vérifie le cours sans support.`),
    ...last,
  ].filter((r) => r !== null && r !== undefined)
  const allowed = pause ? candidates.filter((r) => r.type === 'connaissance') : candidates

  return {
    mastery,
    steps,
    errors,
    done: [...mastery.attempts, ...[...course].flatMap((id) => attemptsOn(id, ws.attempts))].filter((a) => a.date === today).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    pause,
    next: allowed[0] ?? null,
  }
}

/** Ce que l'essai prouve réellement, sans félicitation. */
export function verdict(a: Attempt): string {
  if (a.targetType === 'connaissance') {
    return a.result === 'reussi' ? 'Exact. Deux jours différents sont nécessaires.' : a.result === 'partiel' ? 'Incomplet : à reprendre.' : 'Pas su : à reprendre.'
  }
  if (a.result !== 'reussi') return a.result === 'partiel' ? 'Partiel : ne prouve rien.' : 'Échec noté dans le carnet.'
  if (a.autonomy !== 'seul') return 'Réussi avec aide : ne compte pas comme preuve.'
  if (a.writing === 'insuffisante') return 'Rédaction insuffisante : ne compte pas comme preuve.'
  if (a.stage === 'comprehension') return 'Compris, mais une question de compréhension ne prouve pas la compétence.'
  return 'Réussi seul : preuve enregistrée.'
}
