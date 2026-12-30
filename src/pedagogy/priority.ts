/**
 * Chapitre trié : ce qui tombe en DS et en TD d'abord, le reste ensuite. Fonctions pures.
 *
 * Un chapitre est trié dès qu'une de ses compétences a un rang. Alors :
 * 1. l'essentiel seul est au programme tant qu'il n'est pas solide ;
 * 2. puis vient l'épreuve finale du chapitre, s'il y en a une, cachée jusque-là ;
 * 3. puis l'utile, puis le bonus.
 *
 * L'essentiel solide et l'épreuve passée, le chapitre est tenu : il ne passe plus devant les nouveaux.
 *
 * Un chapitre que l'étudiant dit connaître ne retient rien : seul ce qu'il y rate revient, quel que soit son rang.
 *
 * Un chapitre non trié garde le programme par compétences habituel.
 */
import type { Attempt, Example, Exercise, Skill, SkillRank, Workspace } from '../domain/schema'
import { attemptsForSkill, attemptsOn, isFluent, isProof, skillMastery, SOLID_LEVEL, STAGE_RANK } from './mastery'
import { isFamilySolved } from './variants'

/** Au-delà, refaire le même énoncé n'apprend plus rien : il en faut un autre, ou une autre explication. */
const FAILURES_ALLOWED = 2

const ranks: Record<SkillRank, number> = { essentiel: 0, utile: 1, bonus: 2 }
/** Une compétence ajoutée après le tri se travaille avec l'utile. */
export const rankOf = (skill: Skill) => ranks[skill.rank ?? 'utile']

type Data = Pick<Workspace, 'chapters' | 'skills' | 'exercises' | 'attempts'>

const steadied = new WeakMap<Attempt[], { exercises: Exercise[]; attempts: Attempt[] }>()

/**
 * Essais qui disent quand une méthode doit revenir. Rater une annale, un hors programme ou l'épreuve finale ne la
 * ramène pas tous les jours : l'erreur se corrige dans le carnet. Le niveau, lui, tient compte de tous les essais.
 */
export function steadyAttempts({ exercises, attempts }: Pick<Workspace, 'exercises' | 'attempts'>): Attempt[] {
  const known = steadied.get(attempts)
  if (known?.exercises === exercises) return known.attempts
  const finals = new Set(exercises.filter((e) => e.final).map((e) => e.id))
  const steady = attempts.filter((a) => isProof(a) || !(a.stage === 'transversal' || finals.has(a.targetId)))
  steadied.set(attempts, { exercises, attempts: steady })
  return steady
}

/**
 * Dit si une compétence est tenue : solide, réussie vite et seul par un étudiant à l'aise, ou réussie seul quand il
 * n'existe pas deux exercices sérieux pour faire mieux. Sans exercice, elle ne retient pas la suite.
 */
export function settledTest({ exercises, attempts }: Pick<Workspace, 'exercises' | 'attempts'>): (skill: Skill) => boolean {
  const serious = new Map<string, Exercise[]>()
  for (const e of exercises) {
    if (e.final || e.variantOf || e.stage === 'comprehension') continue
    for (const id of e.skillIds) serious.set(id, [...(serious.get(id) ?? []), ...(STAGE_RANK[e.stage] >= STAGE_RANK.intermediaire ? [e] : [])])
  }
  return ({ id }) => {
    const own = serious.get(id)
    if (!own) return true
    const { level } = skillMastery(id, attempts)
    return level >= SOLID_LEVEL || isFluent(id, attempts) || (level === SOLID_LEVEL - 1 && own.length < 2 && own.every((e) => isFamilySolved(e, { exercises, attempts })))
  }
}

export interface ChapterFocus {
  essentials: Skill[]
  /** Parmi eux, ceux qui sont tenus, preuve à l'appui : une compétence sans exercice laisse passer la suite, elle n'est pas tenue pour autant. */
  held: number
  /** Compétences qui attendent leur tour. */
  waiting: Skill[]
  /** Épreuve finale : cachée, ouverte (l'essentiel est solide), ou déjà faite. */
  final: { exercise: Exercise; state: 'cachee' | 'ouverte' | 'faite' } | null
  /** L'essentiel est solide et l'épreuve finale faite, s'il y en a une : le reste attend du temps libre. */
  secured: boolean
}

/** Null : le chapitre n'est pas trié. */
export function chapterFocus({ chapters, skills, exercises, attempts }: Data, chapterId: string): ChapterFocus | null {
  const own = skills.filter((s) => s.chapterId === chapterId)
  if (!own.some((s) => s.rank)) return null
  const isSettled = settledTest({ exercises, attempts })
  const essentials = own.filter((s) => rankOf(s) === 0)
  const ready = essentials.every(isSettled)
  const exercise = exercises.find((e) => e.final && e.chapterId === chapterId)
  const final = exercise ? { exercise, state: attemptsOn(exercise.id, attempts).length > 0 ? ('faite' as const) : ready ? ('ouverte' as const) : ('cachee' as const) } : null
  const reached = !ready || final?.state === 'ouverte' ? 0 : own.every((s) => rankOf(s) > 1 || isSettled(s)) ? 2 : 1
  const isKnown = chapters.some((c) => c.id === chapterId && c.status === 'connu')
  return { essentials, held: essentials.filter((s) => isSettled(s) && attemptsForSkill(s.id, attempts).some(isProof)).length, waiting: isKnown ? [] : own.filter((s) => rankOf(s) > reached), final, secured: ready && final?.state !== 'ouverte' }
}

/** Chapitres triés, parmi ceux qui ont des compétences. */
export function sortedShare({ chapters, skills }: Pick<Workspace, 'chapters' | 'skills'>): { sorted: number; total: number } {
  const withSkills = chapters.filter((c) => !c.demo && skills.some((s) => s.chapterId === c.id))
  return { sorted: withSkills.filter((c) => skills.some((s) => s.chapterId === c.id && s.rank)).length, total: withSkills.length }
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

const fromSkill = <K extends 'serves' | 'cue' | 'example'>(exercise: Exercise, skills: Skill[], field: K): Skill[K] =>
  exercise.skillIds.map((id) => skills.find((s) => s.id === id)?.[field]).find((value) => value !== undefined)

/** Où sert cet exercice, sinon où sert sa compétence. */
export const servesOf = (exercise: Exercise, skills: Skill[]): string | undefined => exercise.serves ?? fromSkill(exercise, skills, 'serves')
/** Exemple corrigé à ouvrir quand on est bloqué. L'épreuve finale se fait seul : elle n'en a pas. */
export const exampleOf = (exercise: Exercise, skills: Skill[]): Example | undefined => (exercise.final ? undefined : (exercise.example ?? fromSkill(exercise, skills, 'example')))
/** Réflexe de la méthode que l'exercice travaille. Comme l'exemple, il ne se montre qu'à qui a déjà cherché. */
export const cueOf = (exercise: Exercise, skills: Skill[]): string | undefined => (exercise.final ? undefined : fromSkill(exercise, skills, 'cue'))

/**
 * Réflexes du chapitre à se redire : ceux des méthodes déjà essayées, tous si le chapitre est connu.
 * Montré avant le premier essai, un réflexe donnerait la solution au lieu d'apprendre à la trouver.
 */
export function cuesOf({ chapters, skills, attempts }: Pick<Workspace, 'chapters' | 'skills' | 'attempts'>, chapterId: string): { shown: Skill[]; total: number } {
  const own = skills.filter((s) => s.chapterId === chapterId && s.cue).sort((a, b) => rankOf(a) - rankOf(b))
  const isKnown = chapters.some((c) => c.id === chapterId && c.status === 'connu')
  return { shown: own.filter((s) => isKnown || attemptsForSkill(s.id, attempts).length > 0), total: own.length }
}
