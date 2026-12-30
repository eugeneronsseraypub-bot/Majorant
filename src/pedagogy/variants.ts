/**
 * Le même exercice avec d'autres valeurs, à refaire seul après avoir lu le corrigé. Fonctions pures.
 * Un exercice et ses variantes forment une famille : réussir l'un dispense des autres, et deux réussites
 * dans la même famille ne comptent que pour un seul exercice.
 */
import type { Attempt, Exercise, Workspace } from '../domain/schema'
import { attemptsOn, isProof } from './mastery'

type Data = Pick<Workspace, 'exercises' | 'attempts'>

const rootOf = (e: Pick<Exercise, 'id' | 'variantOf'>) => e.variantOf ?? e.id

const families = new WeakMap<Exercise[], Map<string, Exercise[]>>()
/** Variantes de la famille, de la plus ancienne à la plus récente. */
function variantsOf(exercise: Exercise, exercises: Exercise[]): Exercise[] {
  let known = families.get(exercises)
  if (!known) {
    known = new Map()
    for (const e of exercises) if (e.variantOf) known.set(e.variantOf, [...(known.get(e.variantOf) ?? []), e])
    for (const list of known.values()) list.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    families.set(exercises, known)
  }
  return known.get(rootOf(exercise)) ?? []
}

/** Essais sur l'exercice et sur ses variantes, du plus ancien au plus récent. */
export function familyAttempts(exercise: Exercise, { exercises, attempts }: Data): Attempt[] {
  const variants = variantsOf(exercise, exercises)
  if (variants.length === 0) return attemptsOn(exercise.id, attempts)
  return [rootOf(exercise), ...variants.map((v) => v.id)].flatMap((id) => attemptsOn(id, attempts)).sort((a, b) => `${a.date}${a.createdAt}`.localeCompare(`${b.date}${b.createdAt}`))
}
export const isFamilySolved = (exercise: Exercise, ws: Data): boolean => familyAttempts(exercise, ws).some(isProof)

/** Variante déjà écrite et jamais essayée, autre que l'exercice lui-même. */
export const readyVariant = (exercise: Exercise, { exercises, attempts }: Data): Exercise | undefined =>
  variantsOf(exercise, exercises).findLast((v) => v.id !== exercise.id && attemptsOn(v.id, attempts).length === 0)

const SUFFIX = / \(autres valeurs(?: \d+)?\)$/
/** Variante écrite par Claude : elle travaille la même chose, au même niveau et dans le même temps que l'original. */
export function variantFrom(source: Exercise, exercises: Exercise[], written: Pick<Exercise, 'id' | 'createdAt' | 'updatedAt' | 'statement' | 'solution' | 'picked'>): Exercise {
  const root = exercises.find((e) => e.id === rootOf(source)) ?? source
  const count = variantsOf(source, exercises).length
  return {
    ...written, chapterId: root.chapterId, title: `${root.title.replace(SUFFIX, '')} (autres valeurs${count > 0 ? ` ${count + 1}` : ''})`, stage: root.stage, targetMinutes: root.targetMinutes,
    skillIds: root.skillIds, origin: 'genere', documentId: null, page: null, variantOf: rootOf(source), ...(root.serves && { serves: root.serves }),
  }
}
