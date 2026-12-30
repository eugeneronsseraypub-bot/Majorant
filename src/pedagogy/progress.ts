/**
 * Bilan d'un chapitre : quoi savoir, ce qui est maîtrisé, quoi travailler et par quoi
 * continuer. Fonctions pures ; chaque recommandation porte sa raison.
 */
import type { ISODate } from '../domain/dates'
import type { Knowledge, Skill, Workspace } from '../domain/schema'
import { triedOn, type Recommendation } from './choice'
import { courseRole, isToLearn, isUsedWell, type CourseRole } from './course-role'
import { correctionStep, openCycles } from './error-cycle'
import { isProof, knowledgeState, MAX_LEVEL, sameExercise, skillMastery, SOLID_LEVEL, STAGE_RANK, type KnowledgeState, type SkillMastery } from './mastery'
import { pickedExercises, pickedReason } from './picked'
import { chapterFocus, isHidden, rankOf } from './priority'
import { isCourseReady, pauseReason, skillSession } from './session'

export interface SkillProgress {
  skill: Skill
  mastery: SkillMastery
}
export interface KnowledgeProgress {
  item: Knowledge
  state: KnowledgeState
  role: CourseRole
  /** Utilisé dans un exercice réussi seul : plus besoin de le réciter, sauf pour une khôlle. */
  used: boolean
}

export interface ChapterProgress {
  knowledge: KnowledgeProgress[]
  skills: SkillProgress[]
  /** Énoncés à savoir, et parmi eux ceux qui sont sus ou utilisés avec succès. */
  recallable: number
  known: number
  mastered: { skills: SkillProgress[]; knowledge: KnowledgeProgress[] }
  toWork: { skills: SkillProgress[]; knowledge: KnowledgeProgress[] }
  next: Recommendation | null
}

const stateOrder: Record<KnowledgeState, number> = { a_revoir: 0, non_verifiee: 1, a_confirmer: 2, sue: 3 }

export function chapterProgress(ws: Workspace, chapterId: string, today: ISODate): ChapterProgress {
  const own = ws.skills.filter((s) => s.chapterId === chapterId)
  const knowledge = ws.knowledge
    .filter((k) => k.chapterId === chapterId)
    .map((item) => {
      const role = courseRole(item, ws, today)
      return { item, state: knowledgeState(item.id, ws.attempts), role, used: role !== 'kholle' && isUsedWell(item, own, ws.attempts) }
    })
  const skills = own.map((skill) => ({ skill, mastery: skillMastery(skill.id, ws.attempts) }))
  const recallable = knowledge.filter((k) => isToLearn(k.item, ws, today))
  const known = recallable.filter((k) => k.state === 'sue' || k.used)
  const progress = {
    knowledge,
    skills,
    recallable: recallable.length,
    known: known.length,
    mastered: { skills: skills.filter((s) => s.mastery.level >= SOLID_LEVEL), knowledge: known },
    toWork: {
      // Les compétences déjà ratées d'abord, puis les plus basses, l'essentiel avant le reste.
      skills: skills
        .filter((s) => s.mastery.level < SOLID_LEVEL)
        .sort((a, b) => Number(b.mastery.failedStage !== null) - Number(a.mastery.failedStage !== null) || a.mastery.level - b.mastery.level || rankOf(a.skill) - rankOf(b.skill)),
      knowledge: recallable.filter((k) => k.state !== 'sue' && !k.used).sort((a, b) => Number(b.role === 'kholle') - Number(a.role === 'kholle') || stateOrder[a.state] - stateOrder[b.state]),
    },
  }
  return { ...progress, next: recommend(ws, chapterId, today, progress) }
}

function recommend(ws: Workspace, chapterId: string, today: ISODate, progress: Omit<ChapterProgress, 'next'>): Recommendation | null {
  const exercises = ws.exercises.filter((e) => !isHidden(e, ws) && (e.chapterId === chapterId || e.skillIds.some((id) => progress.skills.some((s) => s.skill.id === id))))
  const focus = chapterFocus(ws, chapterId)
  const waiting = new Set(focus?.waiting.map((s) => s.id))
  if (progress.knowledge.length === 0 && progress.skills.length === 0 && exercises.length === 0) return null

  // 0. Ce que l'étudiant a mis dans sa liste : le chapitre ne propose pas autre chose que l'accueil.
  const chosen = pickedExercises(ws).find((e) => exercises.includes(e))
  if (chosen) return { type: 'exercice', exercise: chosen, skill: ws.skills.find((s) => chosen.skillIds.includes(s.id)) ?? null, reason: `${pickedReason(chosen)}.` }

  // 1. Une erreur à corriger ou à vérifier passe avant tout le reste.
  const correction = correctionStep(openCycles(ws, progress.skills.map((s) => s.skill.id), today).filter((c) => c.due))
  if (correction) return correction

  // Chapitre trié : l'essentiel est solide, il reste à le vérifier.
  if (focus?.final?.state === 'ouverte') return { type: 'exercice', exercise: focus.final.exercise, skill: null, reason: 'L’essentiel est tenu : vérifie-le, seul et au chrono.' }

  // 2. Le cours : chaque compétence vérifie le sien au début de sa séance. Sans ce lien, la moitié du
  //    chapitre doit être restituée une fois avant d'enchaîner les exercices.
  const isLinked = progress.skills.some((s) => s.skill.knowledgeIds.length > 0)
  const unverified = progress.toWork.knowledge.filter((k) => k.state !== 'a_confirmer')
  if (!isLinked && !focus && !isCourseReady(progress.recallable - unverified.length, progress.recallable)) {
    const first = unverified[0]!
    return {
      type: 'connaissance',
      item: first.item,
      reason: first.state === 'a_revoir' ? 'Tu n’as pas su restituer ce point.' : `Le cours d’abord : ${progress.recallable - unverified.length} sur ${progress.recallable} déjà restitués.`,
    }
  }

  // 3. La compétence la plus en retard, à l'étape où en est sa séance.
  const weak = progress.toWork.skills
  const behind = (weak.some((s) => !waiting.has(s.skill.id)) ? weak : progress.skills.filter((s) => s.mastery.level < MAX_LEVEL)).filter((s) => !waiting.has(s.skill.id))
  let toAdd: Recommendation | null = null
  for (const { skill } of behind) {
    const { next } = skillSession(ws, skill, today)
    if (next && (next.type !== 'a_ajouter' || next.spent)) return next
    toAdd ??= next
  }
  if (toAdd) return toAdd

  // 4. Sans compétence à faire progresser : les exercices jamais réussis, du plus simple au plus dur.
  const solved = new Set(ws.attempts.filter(isProof).map(sameExercise))
  const remaining = exercises.filter((e) => !e.final && !solved.has(e.variantOf ?? e.id) && !e.skillIds.some((id) => waiting.has(id)) && e.skillIds.every((id) => pauseReason(id, ws.attempts, today) === null)).sort((a, b) => STAGE_RANK[a.stage] - STAGE_RANK[b.stage])[0]
  if (remaining) return { type: 'exercice', exercise: remaining, skill: null, reason: 'Pas encore réussi seul.' }

  // 5. Puis les connaissances à consolider.
  const left = unverified[0] ?? progress.toWork.knowledge.find((k) => !triedOn(ws, k.item.id, today))
  if (left) return { type: 'connaissance', item: left.item, reason: left.state === 'a_confirmer' ? 'Restituée une fois : à confirmer un autre jour.' : 'À vérifier sans support.' }
  return null
}
