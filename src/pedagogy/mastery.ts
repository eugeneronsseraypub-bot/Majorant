/**
 * Mesure de la maîtrise à partir des essais enregistrés. Fonctions pures.
 *
 * Principe : seul un exercice réussi sans aide et correctement rédigé prouve
 * quelque chose. Avoir lu le cours, se sentir à l'aise ou réussir une question
 * facile ne suffit jamais à valider une compétence. Barème : ARCHITECTURE.md.
 */
import { daysBetween } from '../domain/dates'
import { stageLabels } from '../domain/labels'
import type { Attempt, AttemptStage, Chapter, ErrorEntry, Knowledge, Skill, Workspace } from '../domain/schema'

export const MAX_LEVEL = 4
export const SOLID_LEVEL = 3
export const WEAK_THRESHOLD = 0.5

/** Difficulté croissante des étapes. */
export const STAGE_RANK: Record<AttemptStage, number> = { theorie: 0, comprehension: 1, application: 2, intermediaire: 3, difficile: 4, transversal: 5 }
/** Écart minimal entre la première et la dernière preuve d'une compétence maîtrisée. */
const MASTERY_SPAN_DAYS = 7
/** Au-delà de ce rapport entre durée réelle et durée visée, l'exécution est trop lente. */
const SLOW_RATIO = 1.5
const RECENT = 5

interface AttemptIndex {
  length: number
  /** Exercices seulement. */
  byChapter: Map<string, Attempt[]>
  byTarget: Map<string, Attempt[]>
  bySkill: Map<string, Attempt[]>
}
const indexes = new WeakMap<Attempt[], AttemptIndex>()

/** Essais classés une fois par cible et par compétence : tous les écrans relisent la même liste. */
function indexOf(attempts: Attempt[]): AttemptIndex {
  const known = indexes.get(attempts)
  if (known?.length === attempts.length) return known
  const index: AttemptIndex = { length: attempts.length, byTarget: new Map(), bySkill: new Map(), byChapter: new Map() }
  const add = (map: Map<string, Attempt[]>, key: string, a: Attempt) => {
    const list = map.get(key)
    if (list) list.push(a)
    else map.set(key, [a])
  }
  for (const a of attempts) {
    add(index.byTarget, a.targetId, a)
    if (a.targetType !== 'exercice') continue
    add(index.byChapter, a.chapterId, a)
    for (const id of new Set(a.skillIds)) add(index.bySkill, id, a)
  }
  indexes.set(attempts, index)
  return index
}

const NONE: Attempt[] = []
/** Essais sur une connaissance ou un exercice, du plus ancien au plus récent. */
export const attemptsOn = (targetId: string, attempts: Attempt[]) => indexOf(attempts).byTarget.get(targetId) ?? NONE
/** Exercices faits sur une compétence, du plus ancien au plus récent. */
export const attemptsForSkill = (skillId: string, attempts: Attempt[]) => indexOf(attempts).bySkill.get(skillId) ?? NONE

/** Exercice réellement travaillé : une variante, qui n'en change que les valeurs, est le même. */
export const sameExercise = (a: Attempt) => a.variantOf ?? a.targetId
export const isProof = (a: Attempt) => a.result === 'reussi' && a.autonomy === 'seul' && a.writing !== 'insuffisante'

/** Il a ouvert le corrigé et s'est arrêté là : l'exercice n'est ni réussi ni raté. */
export const isCorrected = (a: Attempt) => a.result === 'partiel' && a.autonomy === 'corrige' && a.cause === null

/** Exercices différents réussis seul d'affilée dans un chapitre, au niveau intermédiaire ou plus, depuis le dernier qui a coincé. */
export function streakIn(chapterId: string, attempts: Attempt[]): number {
  const own = indexOf(attempts).byChapter.get(chapterId) ?? NONE
  const since = own.slice(own.findLastIndex((a) => !isProof(a)) + 1)
  return new Set(since.filter((a) => STAGE_RANK[a.stage] >= STAGE_RANK.intermediaire).map(sameExercise)).size
}

/** Autant d'exercices réussis seul d'affilée dans un chapitre : il est à l'aise, inutile de tout lui faire refaire. */
const FLUENT_RUN = 3
const isQuick = (a: Attempt) => a.minutes !== null && a.targetMinutes !== null && a.minutes <= a.targetMinutes

/**
 * Compétence réussie seul, dans le temps visé, sans rien y rater, au milieu d'une série sans faute dans le chapitre.
 * Le programme ne demande alors pas de deuxième exercice tout de suite. Le niveau, lui, ne change pas : il se prouve
 * toujours par des essais, et la méthode revient plus tard.
 */
export function isFluent(skillId: string, attempts: Attempt[]): boolean {
  const own = attemptsForSkill(skillId, attempts).filter((a) => a.stage !== 'transversal')
  if (!own.every(isProof)) return false
  return own.some((a) => {
    if (STAGE_RANK[a.stage] < STAGE_RANK.intermediaire || !isQuick(a)) return false
    const all = indexOf(attempts).byChapter.get(a.chapterId) ?? NONE
    const at = all.indexOf(a)
    const next = all.findIndex((b, i) => i > at && !isProof(b))
    const run = all.slice(all.findLastIndex((b, i) => i < at && !isProof(b)) + 1, next === -1 ? undefined : next)
    return new Set(run.filter((b) => STAGE_RANK[b.stage] >= STAGE_RANK.intermediaire).map(sameExercise)).size >= FLUENT_RUN
  })
}

export interface SkillMastery {
  /** 0 = non évaluée, 1 = fragile, 2 = partielle, 3 = solide, 4 = maîtrisée. */
  level: number
  /** Ce qu'il faut encore prouver pour progresser ; null si la compétence est maîtrisée. */
  missing: string | null
  /** Étape du dernier échec non rattrapé. */
  failedStage: AttemptStage | null
  /** Du plus ancien au plus récent. */
  attempts: Attempt[]
  /** Part des essais récents faits sans aide, entre 0 et 1. */
  autonomy: number | null
  /** Durée réelle rapportée à la durée visée (médiane récente). */
  pace: number | null
  writing: Attempt['writing']
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

export const isSlow = (pace: number | null) => pace !== null && pace > SLOW_RATIO

/** `attempts` : du plus ancien au plus récent, comme dans l'espace de travail. */
export function skillMastery(skillId: string, attempts: Attempt[]): SkillMastery {
  const own = attemptsForSkill(skillId, attempts)
  const recent = own.slice(-RECENT)
  const pace = median(own.flatMap((a) => (a.minutes && a.targetMinutes ? [a.minutes / a.targetMinutes] : [])).slice(-RECENT))
  const writing = own.findLast((a) => a.writing !== null)?.writing ?? null
  const base = {
    attempts: own,
    autonomy: recent.length > 0 ? recent.filter((a) => a.autonomy === 'seul').length / recent.length : null,
    pace,
    writing,
  }
  if (own.length === 0) return { ...base, level: 0, failedStage: null, missing: 'Jamais testée : commence par un exercice.' }

  const proofs = own.filter((a) => isProof(a) && STAGE_RANK[a.stage] >= STAGE_RANK.application)
  // Refaire le même exercice ne compte qu'une fois.
  const distinct = new Set(proofs.map(sameExercise)).size
  const days = new Set(proofs.map((a) => a.date)).size
  const best = Math.max(0, ...proofs.map((a) => STAGE_RANK[a.stage]))
  const span = proofs.length > 0 ? daysBetween(proofs[0]!.date, proofs.at(-1)!.date) : 0
  const written = writing === 'correcte' || writing === 'rigoureuse'

  let level = 1
  let missing: string | null = 'Réussis seul un exercice.'
  if (distinct >= 1) {
    level = 2
    missing =
      best < STAGE_RANK.intermediaire ? 'Réussis seul un exercice intermédiaire.'
      : distinct < 2 ? 'Réussis seul un deuxième exercice.'
      : days < 2 ? 'Confirme avec un exercice un autre jour.'
      : null
  }
  if (level === 2 && missing === null) {
    level = 3
    missing =
      best < STAGE_RANK.difficile ? 'Réussis seul un exercice difficile ou transversal.'
      : distinct < 3 ? 'Réussis seul un troisième exercice.'
      : !written ? 'Fais contrôler ta rédaction sur un exercice.'
      : isSlow(pace) ? 'Refais un exercice dans le temps visé.'
      : span < MASTERY_SPAN_DAYS ? 'Confirme à une semaine d’écart.'
      : null
  }
  if (level === 3 && missing === null) level = 4

  // Un échec non rattrapé par une réussite de même niveau plafonne la compétence.
  const failure = own.filter((a, i) => a.result === 'echec' && !own.slice(i + 1).some((later) => isProof(later) && STAGE_RANK[later.stage] >= STAGE_RANK[a.stage]))
    .sort((a, b) => STAGE_RANK[a.stage] - STAGE_RANK[b.stage])[0]
  if (failure) {
    level = Math.min(level, STAGE_RANK[failure.stage] <= STAGE_RANK.application ? 1 : STAGE_RANK[failure.stage] === STAGE_RANK.intermediaire ? 2 : 3)
    missing = `Échec à rattraper : réussis seul un exercice «\u00a0${stageLabels[failure.stage].toLowerCase()}\u00a0».`
  }
  return { ...base, level, missing, failedStage: failure?.stage ?? null }
}

/**
 * Maîtrise entre 0 et 1. Une compétence jamais testée compte pour zéro : ne pas savoir
 * n'est pas une bonne nouvelle. Null tant qu'aucune compétence n'a été testée.
 */
export function masteryOf(skills: Skill[], attempts: Attempt[]): number | null {
  const levels = skills.map((s) => skillMastery(s.id, attempts).level)
  if (levels.every((level) => level === 0)) return null
  return levels.reduce((sum, level) => sum + level, 0) / (levels.length * MAX_LEVEL)
}

/** Chapitre dit « connu » : la moyenne porte sur ce qui a été testé, un seul rappel n'en fait pas un chapitre à 5 %. */
export function chapterMastery({ id, status }: Pick<Chapter, 'id' | 'status'>, skills: Skill[], attempts: Attempt[]): number | null {
  return masteryOf(skills.filter((s) => s.chapterId === id && (status !== 'connu' || attemptsForSkill(s.id, attempts).length > 0)), attempts)
}

/**
 * Compétences qui pèsent dans la progression. Un chapitre pas encore commencé en classe n'y entre pas.
 * D'un chapitre dit « connu », seules les compétences testées comptent : une déclaration ne vaut ni 0 ni 100 %.
 */
export function countedSkills({ chapters, skills, attempts }: Pick<Workspace, 'chapters' | 'skills' | 'attempts'>): Skill[] {
  const status = new Map(chapters.map((c) => [c.id, c.status]))
  return skills.filter((s) => {
    const own = status.get(s.chapterId)
    return own !== undefined && own !== 'a_venir' && (own !== 'connu' || attemptsForSkill(s.id, attempts).length > 0)
  })
}

/** Compétences montées depuis les essais `before`. Un premier échec révèle un niveau fragile : ce n'est pas un progrès. */
export function raisedSkills(ws: Pick<Workspace, 'skills' | 'attempts'>, before: Attempt[]): { skill: Skill; level: number }[] {
  return ws.skills
    .map((skill) => ({ skill, level: skillMastery(skill.id, ws.attempts).level }))
    .filter(({ skill, level }) => level > 1 && level > skillMastery(skill.id, before).level)
}

/**
 * Compétences travaillées mais pas encore solides : un échec à rattraper d'abord, puis la plus fragile.
 * Dans un chapitre dit « connu », seul un échec en fait un point à travailler.
 */
export function skillGaps(ws: Pick<Workspace, 'chapters' | 'skills' | 'attempts'>): { skill: Skill; mastery: ReturnType<typeof skillMastery> }[] {
  const known = new Set(ws.chapters.filter((c) => c.status === 'connu').map((c) => c.id))
  return ws.skills
    .map((skill) => ({ skill, mastery: skillMastery(skill.id, ws.attempts) }))
    .filter(({ skill, mastery }) => mastery.level > 0 && mastery.level < SOLID_LEVEL && (mastery.failedStage !== null || !known.has(skill.chapterId)))
    .sort((a, b) => Number(b.mastery.failedStage !== null) - Number(a.mastery.failedStage !== null) || a.mastery.level - b.mastery.level)
}

export function subjectMastery(subjectId: string, chapters: Chapter[], skills: Skill[], attempts: Attempt[]): number | null {
  return masteryOf(countedSkills({ chapters: chapters.filter((c) => c.subjectId === subjectId), skills, attempts }), attempts)
}

/**
 * Chapitre fragile d'après les preuves, ou, sans preuve, d'après l'auto-évaluation :
 * se dire fragile est crédible, se dire maître ne l'est pas.
 */
export function isWeakChapter(chapterId: string, skills: Skill[], attempts: Attempt[]): boolean {
  const own = skills.filter((s) => s.chapterId === chapterId)
  const proven = masteryOf(own, attempts)
  if (proven !== null) return proven < WEAK_THRESHOLD
  const felt = own.filter((s) => s.level > 0)
  return felt.length > 0 && felt.reduce((sum, s) => sum + s.level, 0) / (felt.length * MAX_LEVEL) < WEAK_THRESHOLD
}

export type KnowledgeState = 'non_verifiee' | 'a_revoir' | 'a_confirmer' | 'sue'

export const knowledgeStateLabels: Record<KnowledgeState, string> = {
  non_verifiee: 'Jamais vérifiée',
  a_revoir: 'À revoir',
  a_confirmer: 'À confirmer',
  sue: 'Sue',
}

/** Une erreur classique se garde à l'œil, elle ne se récite pas. */
export const isRecallable = (k: Knowledge) => k.kind !== 'erreur_classique'

/** Sue : dernière restitution correcte, et au moins deux réussites à des jours différents. */
export function knowledgeState(id: string, attempts: Attempt[]): KnowledgeState {
  const own = attemptsOn(id, attempts)
  const last = own.at(-1)
  if (!last) return 'non_verifiee'
  if (!isProof(last)) return 'a_revoir'
  return new Set(own.filter(isProof).map((a) => a.date)).size >= 2 ? 'sue' : 'a_confirmer'
}

/** Nombre d'erreurs par catégorie, de la plus fréquente à la plus rare. */
export function errorBreakdown(errors: ErrorEntry[]): { category: ErrorEntry['category']; count: number }[] {
  const counts = new Map<ErrorEntry['category'], number>()
  for (const error of errors) counts.set(error.category, (counts.get(error.category) ?? 0) + 1)
  return [...counts].map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count)
}
