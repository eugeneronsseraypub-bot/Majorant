/**
 * Fusion de deux appareils : reconnaît ce qui est le même contenu sous deux identifiants.
 * Fonctions pures. Une matière, un chapitre ou une compétence se reconnaît à son nom, un PDF à son empreinte,
 * un exercice recopié d'une feuille à son titre.
 */
import { fold } from '../documents/text'
import type { Chapter, CityMove, DocumentMeta, Entity, Exercise, Skill, Subject } from '../domain/schema'

export interface Mergeable {
  subjects: Subject[]
  chapters: Chapter[]
  documents: DocumentMeta[]
  skills: Skill[]
  exercises: Exercise[]
}

const named = (text: string) => fold(text).replace(/\s+/g, ' ').trim()

/** Identifiants de la sauvegarde à remplacer par ceux de l'appareil. */
export function sameContent(incoming: Mergeable, local: Mergeable): Map<string, string> {
  const alias = new Map<string, string>()
  const match = <T extends Entity>(items: T[], existing: T[], isSame: (item: T, other: T) => boolean) => {
    const known = new Set(existing.map((e) => e.id))
    for (const item of items) {
      if (known.has(item.id) || item.demo) continue
      // La démonstration s'efface d'un geste : rien de réel ne doit en dépendre.
      const twin = existing.find((e) => !e.demo && isSame(item, e))
      if (twin) alias.set(item.id, twin.id)
    }
  }
  match(incoming.subjects, local.subjects, (a, b) => named(a.name) === named(b.name))
  match(incoming.chapters, local.chapters, (a, b) => (alias.get(a.subjectId) ?? a.subjectId) === b.subjectId && named(a.title) === named(b.title))
  // Chapitre analysé séparément sur deux appareils : des exercices ajoutés ailleurs retrouvent leur compétence.
  match(incoming.skills, local.skills, (a, b) => (alias.get(a.chapterId) ?? a.chapterId) === b.chapterId && named(a.label) === named(b.label))
  // Seulement les énoncés recopiés : deux exercices écrits par Claude peuvent porter le même titre sans être le même.
  match(incoming.exercises, local.exercises, (a, b) => Boolean(a.transcribed && b.transcribed) && (alias.get(a.chapterId) ?? a.chapterId) === b.chapterId && named(a.title) === named(b.title))
  match(incoming.documents, local.documents, (a, b) => a.sha256 !== null && a.sha256 === b.sha256)
  return alias
}

/** Champs qui désignent une matière, un chapitre ou un document. */
const references = ['subjectId', 'chapterId', 'documentId', 'targetId'] as const

export function redirect<T extends Entity>(record: T, alias: Map<string, string>): T {
  const result: Record<string, unknown> = { ...record }
  for (const field of references) {
    const id = result[field]
    if (typeof id === 'string') result[field] = alias.get(id) ?? id
  }
  for (const field of ['chapterIds', 'skillIds']) {
    const ids = result[field]
    if (Array.isArray(ids)) result[field] = [...new Set((ids as string[]).map((id) => alias.get(id) ?? id))]
  }
  return result as T
}

/** Champs facultatifs qu'une fusion complète, sans jamais les remplacer ni les effacer. */
const completed: Partial<Record<string, readonly string[]>> = {
  skills: ['rank', 'serves', 'cue', 'example'],
  exercises: ['serves', 'example', 'final', 'picked'],
}

/** Ce qui manque à `kept` et que `other` apporte. Null : rien à ajouter. */
function missing(table: string, kept: Entity, other: Entity): Record<string, unknown> | null {
  const [mine, theirs] = [kept, other] as unknown as [Record<string, unknown>, Record<string, unknown>]
  const fields = (completed[table] ?? []).filter((field) => mine[field] === undefined && theirs[field] !== undefined)
  return fields.length > 0 ? Object.fromEntries(fields.map((field) => [field, theirs[field]])) : null
}

/**
 * Même contenu sous deux identifiants : l'élément de l'appareil reste tel quel, avec son nom, son niveau et ses liens.
 * Il reçoit seulement les champs facultatifs qui lui manquent. Null : rien à écrire.
 */
export function completeTwin<T extends Entity>(table: string, local: T, incoming: T): T | null {
  const added = missing(table, local, incoming)
  return added && { ...local, ...added }
}

/**
 * Même élément des deux côtés : la version la plus récente l'emporte, l'autre comble ce qui lui manque.
 * Le ressenti de l'étudiant ne cède qu'à un ressenti plus récent. Null : rien à écrire.
 */
export function mergeRecord<T extends Entity>(table: string, local: T, incoming: T): T | null {
  if (table === 'city') return mergeCityMove(local as unknown as CityMove, incoming as unknown as CityMove) as T | null
  const newer = incoming.updatedAt > local.updatedAt
  const [kept, other] = (newer ? [{ ...incoming }, local] : [{ ...local }, incoming]) as [Record<string, unknown>, Record<string, unknown>]
  const added = missing(table, kept as unknown as Entity, other as unknown as Entity)
  Object.assign(kept, added)
  if (table === 'skills' && newer) {
    const [mine, theirs] = [local, incoming] as unknown as [Skill, Skill]
    if (mine.assessedAt && !(theirs.assessedAt && theirs.assessedAt > mine.assessedAt)) Object.assign(kept, { level: mine.level, assessedAt: mine.assessedAt })
  }
  return newer || added ? (kept as T) : null
}

/**
 * Ville : un achat ou un coffre ne change plus, le premier enregistré reste. Une journée arrêtée garde le côté
 * qui a noté le plus de travail : l'autre appareil ne l'a pas vu, ce n'est pas une journée vide.
 */
function mergeCityMove(local: CityMove, incoming: CityMove): CityMove | null {
  if (local.kind === 'jour' && incoming.kind === 'jour' && incoming.minutes !== local.minutes) return incoming.minutes > local.minutes ? incoming : null
  return incoming.createdAt < local.createdAt ? incoming : null
}

/** Même PDF des deux côtés : la fiche de l'appareil garde ses choix et reçoit ce qui lui manque. */
export function completeDocument(local: DocumentMeta, incoming: DocumentMeta, now: string): DocumentMeta {
  const merged: DocumentMeta = {
    ...local,
    subjectId: local.subjectId ?? incoming.subjectId,
    chapterIds: [...new Set([...local.chapterIds, ...incoming.chapterIds])],
    origin: local.origin ?? incoming.origin,
    kind: local.kind === 'autre' ? incoming.kind : local.kind,
  }
  const changed = merged.subjectId !== local.subjectId || merged.chapterIds.length !== local.chapterIds.length || merged.origin !== local.origin || merged.kind !== local.kind
  return changed ? { ...merged, updatedAt: now } : local
}
