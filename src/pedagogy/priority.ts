/**
 * Chapitre trié : ce qui tombe en DS et en TD d'abord, le reste ensuite. Fonctions pures.
 *
 * Un chapitre est trié dès qu'une de ses compétences a un rang. Alors :
 * 1. l'essentiel seul est au programme tant qu'il n'est pas solide ;
 * 2. puis vient l'épreuve finale du chapitre, s'il y en a une, cachée jusque-là ;
 * 3. puis l'utile, puis le bonus.
 *
 * Un chapitre non trié garde le programme par compétences habituel.
 */
import type { Attempt, Example, Exercise, Skill, SkillRank, Workspace } from '../domain/schema'
import { attemptsOn, isProof, skillMastery, SOLID_LEVEL } from './mastery'

/** Au-delà, refaire le même énoncé n'apprend plus rien : il en faut un autre, ou une autre explication. */
const FAILURES_ALLOWED = 2

const ranks: Record<SkillRank, number> = { essentiel: 0, utile: 1, bonus: 2 }
/** Une compétence ajoutée après le tri se travaille avec l'utile. */
const rankOf = (skill: Skill) => ranks[skill.rank ?? 'utile']

type Data = Pick<Workspace, 'skills' | 'exercises' | 'attempts'>

export interface ChapterFocus {
  essentials: Skill[]
  /** Parmi eux, ceux qui sont solides. */
  solid: number
  /** Compétences qui attendent leur tour. */
  waiting: Skill[]
  /** Épreuve finale : cachée, ouverte (l'essentiel est solide), ou déjà faite. */
  final: { exercise: Exercise; state: 'cachee' | 'ouverte' | 'faite' } | null
}

/** Null : le chapitre n'est pas trié. */
export function chapterFocus({ skills, exercises, attempts }: Data, chapterId: string): ChapterFocus | null {
  const own = skills.filter((s) => s.chapterId === chapterId)
  if (!own.some((s) => s.rank)) return null
  // Sans exercice, une compétence ne deviendra jamais solide : elle ne retient pas la suite.
  const trainable = new Set(exercises.filter((e) => !e.final).flatMap((e) => e.skillIds))
  const isSettled = (s: Skill) => !trainable.has(s.id) || skillMastery(s.id, attempts).level >= SOLID_LEVEL
  const essentials = own.filter((s) => rankOf(s) === 0)
  const ready = essentials.every(isSettled)
  const exercise = exercises.find((e) => e.final && e.chapterId === chapterId)
  const final = exercise ? { exercise, state: attemptsOn(exercise.id, attempts).length > 0 ? ('faite' as const) : ready ? ('ouverte' as const) : ('cachee' as const) } : null
  const reached = !ready || final?.state === 'ouverte' ? 0 : own.every((s) => rankOf(s) > 1 || isSettled(s)) ? 2 : 1
  return { essentials, solid: essentials.filter((s) => skillMastery(s.id, attempts).level >= SOLID_LEVEL).length, waiting: own.filter((s) => rankOf(s) > reached), final }
}

/** Compétences de toute la bibliothèque qui attendent leur tour. Vide si aucun chapitre n'est trié. */
export function heldBack(ws: Data): Set<string> {
  const sorted = new Set(ws.skills.filter((s) => s.rank).map((s) => s.chapterId))
  return new Set([...sorted].flatMap((id) => chapterFocus(ws, id)!.waiting.map((s) => s.id)))
}

/** Épreuve encore cachée : ni proposée, ni montrée, ni transmise à Claude. */
export const isHidden = (exercise: Exercise, ws: Data): boolean => {
  if (!exercise.final) return false
  const final = chapterFocus(ws, exercise.chapterId)?.final
  return final?.exercise.id === exercise.id && final.state === 'cachee'
}

/** Raté deux fois depuis la dernière réussite sans aide : à remplacer par un autre énoncé. */
export function isSpent(exerciseId: string, attempts: Attempt[]): boolean {
  const own = attemptsOn(exerciseId, attempts)
  return own.slice(own.findLastIndex(isProof) + 1).filter((a) => a.result !== 'reussi').length >= FAILURES_ALLOWED
}

const fromSkill = <K extends 'serves' | 'example'>(exercise: Exercise, skills: Skill[], field: K): Skill[K] =>
  exercise.skillIds.map((id) => skills.find((s) => s.id === id)?.[field]).find((value) => value !== undefined)

/** Où sert cet exercice, sinon où sert sa compétence. */
export const servesOf = (exercise: Exercise, skills: Skill[]): string | undefined => exercise.serves ?? fromSkill(exercise, skills, 'serves')
/** Exemple corrigé à ouvrir quand on est bloqué. L'épreuve finale se fait seul : elle n'en a pas. */
export const exampleOf = (exercise: Exercise, skills: Skill[]): Example | undefined => (exercise.final ? undefined : (exercise.example ?? fromSkill(exercise, skills, 'example')))
