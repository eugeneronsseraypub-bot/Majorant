/**
 * Recherche dans le texte des PDF. Le texte normalisé est gardé en mémoire après la première
 * recherche : parcourir plusieurs milliers de pages prend alors quelques millisecondes.
 */
import { db } from '../data/db'
import type { DocumentMeta, DocumentPage } from '../domain/schema'
import { bestSpan, excerptAround, findMatches, fold, searchTerms, type Excerpt } from './text'

interface IndexedPage {
  page: number
  folded: string
}

const memory = new Map<string, IndexedPage[]>()

/** À appeler quand les pages d'un document changent. */
export const forgetPages = (documentId: string) => memory.delete(documentId)

const DOCUMENTS_PER_READ = 40

/** Charge les documents absents de la mémoire ou lus en partie seulement. */
async function loadPages(documents: DocumentMeta[]): Promise<void> {
  const missing = documents.filter((d) => (memory.get(d.id)?.length ?? 0) < d.pageCount).map((d) => d.id)
  for (let i = 0; i < missing.length; i += DOCUMENTS_PER_READ) {
    const ids = missing.slice(i, i + DOCUMENTS_PER_READ)
    const loaded = new Map<string, IndexedPage[]>(ids.map((id) => [id, []]))
    for (const { documentId, page, text } of await db.documentPages.where('documentId').anyOf(ids).toArray()) {
      loaded.get(documentId)!.push({ page, folded: fold(text) })
    }
    for (const [id, pages] of loaded) memory.set(id, pages)
  }
}

export interface PageHit {
  documentId: string
  page: number
  score: number
  excerpt: Excerpt
}

export interface SearchOptions {
  /** Documents dans lesquels chercher : c'est l'appelant qui filtre par matière ou chapitre. */
  documents: DocumentMeta[]
  /** « tous » : chaque mot figure sur la page. « certains » : au moins un, les plus complètes d'abord. */
  words?: 'tous' | 'certains'
  limit?: number
  excerptLength?: number
}

export interface SearchResult {
  hits: PageHit[]
  /** Nombre de pages trouvées, au-delà de `limit`. */
  total: number
}

const tableOfContents = 'table des matieres'

export async function searchPages(query: string, { documents, words = 'tous', limit = 20, excerptLength = 180 }: SearchOptions): Promise<SearchResult> {
  const terms = searchTerms(query)
  if (terms.length === 0) return { hits: [], total: 0 }
  await loadPages(documents)

  const candidates: { documentId: string; page: number; name: string; counts: number[]; span: number; folded: string }[] = []
  const pagesWith = terms.map(() => 0)
  let pageTotal = 0
  for (const { id, name } of documents) {
    for (const { page, folded } of memory.get(id) ?? []) {
      pageTotal += 1
      if (words === 'tous' ? !terms.every((term) => folded.includes(term)) : !terms.some((term) => folded.includes(term))) continue
      const matches = findMatches(folded, terms)
      const counts = terms.map(() => 0)
      for (const match of matches) counts[match.term]! += 1
      const present = counts.filter((count) => count > 0).length
      if (present === 0 || (words === 'tous' && present < terms.length)) continue
      counts.forEach((count, i) => {
        if (count > 0) pagesWith[i]! += 1
      })
      const span = bestSpan(matches)!
      candidates.push({ documentId: id, page, name, counts, span: span.end - span.start, folded })
    }
  }

  // Un mot rare compte plus qu'un mot courant ; des mots voisins valent mieux que des mots épars.
  const weights = pagesWith.map((count) => Math.log(1 + pageTotal / Math.max(1, count)))
  const wanted = terms.join(' ').length
  const ranked = candidates
    .map(({ counts, span, folded, ...where }) => {
      const matched = counts.reduce((sum, count, i) => sum + (count > 0 ? weights[i]! : 0), 0)
      const frequency = counts.reduce((sum, count, i) => sum + weights[i]! * (count / (count + 1.5)), 0)
      const present = counts.filter((count) => count > 0).length
      const nearness = present > 1 ? matched * Math.min(1, wanted / span) : 0
      const score = (matched + frequency + 2 * nearness) * (folded.includes(tableOfContents) ? 0.6 : 1)
      return { ...where, score }
    })
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'fr', { numeric: true }) || a.page - b.page)
    .slice(0, limit)

  const texts = await db.documentPages.bulkGet(ranked.map((hit): [string, number] => [hit.documentId, hit.page]))
  const hits = ranked.flatMap(({ documentId, page, score }, i) => {
    const source = texts[i]
    // Page effacée pendant la recherche.
    return source ? [{ documentId, page, score, excerpt: excerptAround(source.text, terms, excerptLength) }] : []
  })
  return { hits, total: candidates.length }
}

export type PageCounts = Record<DocumentPage['status'], number>

/** Pages lues de chaque document, par état. Ne lit pas le texte. */
export async function countPageStatuses(): Promise<Map<string, PageCounts>> {
  const counts = new Map<string, PageCounts>()
  for (const key of await db.documentPages.orderBy('[documentId+status]').keys()) {
    const [id, status] = key as unknown as [string, DocumentPage['status']]
    let own = counts.get(id)
    if (!own) counts.set(id, (own = { texte: 0, vide: 0, scan: 0, a_verifier: 0, echec: 0 }))
    own[status] += 1
  }
  return counts
}

export interface Coverage {
  pages: number
  /** Pages dont le texte est réellement cherché. */
  readable: number
  empty: number
  /** Pages scannées, douteuses ou en échec : leur contenu échappe à la recherche. */
  unreadable: number
  pending: number
}

/** Ce que la recherche voit vraiment : une absence de résultat ne prouve rien pour le reste. */
export function coverageOf(documents: DocumentMeta[], counts: Map<string, PageCounts>): Coverage {
  const coverage: Coverage = { pages: 0, readable: 0, empty: 0, unreadable: 0, pending: 0 }
  for (const { id, pageCount } of documents) {
    const own = counts.get(id)
    const read = own ? own.texte + own.vide + own.scan + own.a_verifier + own.echec : 0
    coverage.pages += pageCount
    coverage.readable += own?.texte ?? 0
    coverage.empty += own?.vide ?? 0
    coverage.unreadable += own ? own.scan + own.a_verifier + own.echec : 0
    coverage.pending += Math.max(0, pageCount - read)
  }
  return coverage
}

/** Numéros des pages sans texte exploitable, pour les ouvrir et les contrôler. */
export async function pagesToCheck(documentId: string): Promise<Pick<DocumentPage, 'page' | 'status'>[]> {
  const pages = await db.documentPages.where('documentId').equals(documentId).toArray()
  return pages.filter((p) => p.status !== 'texte').map(({ page, status }) => ({ page, status }))
}
