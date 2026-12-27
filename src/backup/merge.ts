/**
 * Fusion de deux appareils : reconnaît ce qui est le même contenu sous deux identifiants.
 * Fonctions pures. Une matière ou un chapitre se reconnaît à son nom, un PDF à son empreinte.
 */
import { fold } from '../documents/text'
import type { Chapter, DocumentMeta, Entity, Skill, Subject } from '../domain/schema'

export interface Mergeable {
  subjects: Subject[]
  chapters: Chapter[]
  documents: DocumentMeta[]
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
  if (Array.isArray(result.chapterIds)) result.chapterIds = [...new Set((result.chapterIds as string[]).map((id) => alias.get(id) ?? id))]
  return result as T
}

/** Champs facultatifs qu'une fusion complète, sans jamais les remplacer ni les effacer. */
const completed: Partial<Record<string, readonly string[]>> = {
  skills: ['rank', 'serves', 'example'],
  exercises: ['serves', 'example', 'final', 'picked'],
}

/**
 * Même élément des deux côtés : la version la plus récente l'emporte, l'autre comble ce qui lui manque.
 * Le ressenti de l'étudiant ne cède qu'à un ressenti plus récent. Null : rien à écrire.
 */
export function mergeRecord<T extends Entity>(table: string, local: T, incoming: T): T | null {
  const newer = incoming.updatedAt > local.updatedAt
  const [kept, other] = (newer ? [{ ...incoming }, local] : [{ ...local }, incoming]) as [Record<string, unknown>, Record<string, unknown>]
  let changed = newer
  for (const field of completed[table] ?? []) {
    if (kept[field] !== undefined || other[field] === undefined) continue
    kept[field] = other[field]
    changed = true
  }
  if (table === 'skills' && newer) {
    const [mine, theirs] = [local, incoming] as unknown as [Skill, Skill]
    if (mine.assessedAt && !(theirs.assessedAt && theirs.assessedAt > mine.assessedAt)) Object.assign(kept, { level: mine.level, assessedAt: mine.assessedAt })
  }
  return changed ? (kept as T) : null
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
