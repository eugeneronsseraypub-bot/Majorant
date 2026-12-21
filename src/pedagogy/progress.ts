/**
 * Bilan d'un chapitre : quoi savoir, ce qui est maîtrisé, quoi travailler et par quoi
 * continuer. Fonctions pures ; chaque recommandation porte sa raison.
 */
import type { ISODate } from '../domain/dates'
import type { Knowledge, Skill, Workspace } from '../domain/schema'
import { triedOn, type Recommendation } from './choice'
import { correctionStep, openCycles } from './error-cycle'
import { isProof, isRecallable, knowledgeState, MAX_LEVEL, skillMastery, SOLID_LEVEL, STAGE_RANK, type KnowledgeState, type SkillMastery } from './mastery'
import { isCourseReady, pauseReason, skillSession } from './session'

export interface SkillProgress {
  skill: Skill
  mastery: SkillMastery
}
export interface KnowledgeProgress {
  item: Knowledge
  state: KnowledgeState
}

export interface ChapterProgress {
  knowledge: KnowledgeProgress[]
  skills: SkillProgress[]
  /** Connaissances restituables, et parmi elles celles qui sont sues. */
  recallable: number
  known: number
  mastered: { skills: SkillProgress[]; knowledge: KnowledgeProgress[] }
  toWork: { skills: SkillProgress[]; knowledge: KnowledgeProgress[] }
  next: Recommendation | null
}

const stateOrder: Record<KnowledgeState, number> = { a_revoir: 0, non_verifiee: 1, a_confirmer: 2, sue: 3 }

export function chapterProgress(ws: Workspace, chapterId: string, today: ISODate): ChapterProgress {
  const knowledge = ws.knowledge.filter((k) => k.chapterId === chapterId).map((item) => ({ item, state: knowledgeState(item.id, ws.attempts) }))
  const skills = ws.skills.filter((s) => s.chapterId === chapterId).map((skill) => ({ skill, mastery: skillMastery(skill.id, ws.attempts) }))
  const recallable = knowledge.filter((k) => isRecallable(k.item))
  const known = recallable.filter((k) => k.state === 'sue')
  const progress = {
    knowledge,
    skills,
    recallable: recallable.length,
    known: known.length,
    mastered: { skills: skills.filter((s) => s.mastery.level >= SOLID_LEVEL), knowledge: known },
    toWork: {
      // Les compétences déjà ratées d'abord, puis les plus basses.
      skills: skills
        .filter((s) => s.mastery.level < SOLID_LEVEL)
        .sort((a, b) => Number(b.mastery.failedStage !== null) - Number(a.mastery.failedStage !== null) || a.mastery.level - b.mastery.level),
      knowledge: recallable.filter((k) => k.state !== 'sue').sort((a, b) => stateOrder[a.state] - stateOrder[b.state]),
    },
  }
  return { ...progress, next: recommend(ws, chapterId, today, progress) }
}

function recommend(ws: Workspace, chapterId: string, today: ISODate, progress: Omit<ChapterProgress, 'next'>): Recommendation | null {
  const exercises = ws.exercises.filter((e) => e.chapterId === chapterId || e.skillIds.some((id) => progress.skills.some((s) => s.skill.id === id)))
  if (progress.knowledge.length === 0 && progress.skills.length === 0 && exercises.length === 0) return null

  // 1. Une erreur à corriger ou à vérifier passe avant tout le reste.
  const correction = correctionStep(openCycles(ws, progress.skills.map((s) => s.skill.id), today).filter((c) => c.due))
  if (correction) return correction

  // 2. Le cours : au moins la moitié restituée une fois avant d'enchaîner les exercices.
  const unverified = progress.toWork.knowledge.filter((k) => k.state !== 'a_confirmer')
  if (!isCourseReady(progress.recallable - unverified.length, progress.recallable, false)) {
    const first = unverified[0]!
    return {
      type: 'connaissance',
      item: first.item,
      reason: first.state === 'a_revoir' ? 'Tu n’as pas su restituer ce point.' : `Le cours d’abord : ${progress.recallable - unverified.length} sur ${progress.recallable} déjà restitués.`,
    }
  }

  // 3. La compétence la plus en retard, à l'étape où en est sa séance.
  const weak = progress.toWork.skills
  const behind = weak.length > 0 ? weak : progress.skills.filter((s) => s.mastery.level < MAX_LEVEL)
  let toAdd: Recommendation | null = null
  for (const { skill } of behind) {
    const { next } = skillSession(ws, skill, today)
    if (next && next.type !== 'a_ajouter') return next
    toAdd ??= next
  }
  if (toAdd) return toAdd

  // 4. Sans compétence à faire progresser : les exercices jamais réussis, du plus simple au plus dur.
  const solved = new Set(ws.attempts.filter(isProof).map((a) => a.targetId))
  const remaining = exercises.filter((e) => !solved.has(e.id) && e.skillIds.every((id) => pauseReason(id, ws.attempts, today) === null)).sort((a, b) => STAGE_RANK[a.stage] - STAGE_RANK[b.stage])[0]
  if (remaining) return { type: 'exercice', exercise: remaining, skill: null, reason: 'Pas encore réussi seul.' }

  // 5. Puis les connaissances à consolider.
  const left = unverified[0] ?? progress.toWork.knowledge.find((k) => !triedOn(ws, k.item.id, today))
  if (left) return { type: 'connaissance', item: left.item, reason: left.state === 'a_confirmer' ? 'Restituée une fois : à confirmer un autre jour.' : 'À vérifier sans support.' }
  return null
}
