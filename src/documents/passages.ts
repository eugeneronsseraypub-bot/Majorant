/**
 * Passages sourcés, préparés pour un futur service d'IA (étape D5).
 *
 * Rien n'est envoyé ici. Une IA ne connaît que les passages que l'appelant place dans
 * `AIRequest.context` : ni le PDF, ni le reste de la bibliothèque ne lui sont accessibles.
 */
import type { AIContextBlock } from '../ai/provider'
import { documentKindLabels, documentOriginLabels } from '../domain/labels'
import type { DocumentMeta, Workspace } from '../domain/schema'
import { countPageStatuses, coverageOf, searchPages, type Coverage } from './search'

export interface PassageFilters {
  subjectId?: string
  chapterId?: string
  kinds?: DocumentMeta['kind'][]
  documentIds?: string[]
}

export interface Passage {
  text: string
  documentId: string
  documentName: string
  kind: DocumentMeta['kind']
  /** null = non précisée : à ne pas présenter comme venant du professeur. */
  origin: DocumentMeta['origin']
  subjectId: string | null
  chapterIds: string[]
  page: number
  /** Texte présent dans le PDF. Une reconnaissance de caractères aurait une autre valeur. */
  method: 'texte_pdf'
  score: number
}

export interface PassageSearch {
  passages: Passage[]
  /** À transmettre avec les passages : le reste des documents n'a pas été examiné. */
  coverage: Coverage
}

export function selectDocuments(documents: DocumentMeta[], { subjectId, chapterId, kinds, documentIds }: PassageFilters): DocumentMeta[] {
  return documents.filter(
    (d) =>
      (!subjectId || d.subjectId === subjectId) &&
      (!chapterId || d.chapterIds.includes(chapterId)) &&
      (!kinds || kinds.includes(d.kind)) &&
      (!documentIds || documentIds.includes(d.id)),
  )
}

/** Meilleurs passages pour une question, même si aucun ne contient tous ses mots. */
export async function findPassages(
  question: string,
  ws: Pick<Workspace, 'documents'>,
  { limit = 6, maxCharacters = 1200, ...filters }: PassageFilters & { limit?: number; maxCharacters?: number } = {},
): Promise<PassageSearch> {
  const documents = selectDocuments(ws.documents, filters)
  const byId = new Map(documents.map((d) => [d.id, d]))
  const { hits } = await searchPages(question, { documents, words: 'certains', limit, excerptLength: maxCharacters })
  const passages = hits.map(({ documentId, page, score, excerpt }): Passage => {
    const { name, kind, origin, subjectId, chapterIds } = byId.get(documentId)!
    return { text: excerpt.text, documentId, documentName: name, kind, origin, subjectId, chapterIds, page, method: 'texte_pdf', score }
  })
  return { passages, coverage: coverageOf(documents, await countPageStatuses()) }
}

/** Blocs prêts pour `AIRequest.context`, chacun avec sa référence exacte. */
export const toContextBlocks = (passages: Passage[]): AIContextBlock[] =>
  passages.map(({ text, documentId, documentName, kind, origin, page }) => ({
    title: `${documentName}, page ${page} (${documentKindLabels[kind]}, origine : ${origin ? documentOriginLabels[origin] : 'non précisée'})`,
    content: text,
    source: { documentId, documentName, page, origin },
  }))
