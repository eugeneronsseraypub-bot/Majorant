/** Envoie des pages de cours ou de TD à Claude, qui relève ce qu'il faut savoir et savoir faire. */
import type { PageSource } from '../data/relay-db'
import { MAX_PAGES } from '../domain/relay'
import type { Chapter, DocumentMeta, Workspace } from '../domain/schema'
import { sendQuestion } from './chat-service'
import { chapterThread, describeThread } from './threads'

export interface PdfPages {
  document: DocumentMeta
  from: number
  to: number
}

export interface AnalysisInput {
  chapter: Chapter
  pdfs: PdfPages[]
  /** JPEG en base64, déjà réduits. */
  photos: string[]
  note: string
}

export const pageCount = ({ pdfs, photos }: Pick<AnalysisInput, 'pdfs' | 'photos'>) => photos.length + pdfs.reduce((sum, { from, to }) => sum + Math.max(0, to - from + 1), 0)

const usefulness = (d: DocumentMeta) => (d.kind === 'cours' ? 0 : d.kind === 'td' ? 1 : 2)
/** Le cours, puis le TD, puis le reste. */
export const byUsefulness = (a: DocumentMeta, b: DocumentMeta) => usefulness(a) - usefulness(b)

/** Pages proposées d'office : le cours et le TD du chapitre, s'ils n'ont pas déjà été analysés et tiennent dans un envoi. */
export function suggestedPages(ws: Pick<Workspace, 'documents' | 'knowledge' | 'exercises'>, chapterId: string): PdfPages[] {
  const done = new Set([...ws.knowledge, ...ws.exercises].filter((item) => item.chapterId === chapterId && item.transcribed).map((item) => item.documentId))
  const chosen: PdfPages[] = []
  let left = MAX_PAGES
  for (const document of ws.documents.filter((d) => d.chapterIds.includes(chapterId) && usefulness(d) < 2 && !done.has(d.id)).sort(byUsefulness)) {
    // Un document trop long pour un premier envoi commence par ses premières pages.
    if (document.pageCount > left && chosen.length > 0) continue
    chosen.push({ document, from: 1, to: Math.min(document.pageCount, left) })
    left = Math.max(0, left - document.pageCount)
  }
  return chosen
}

const listed = (names: string[]) => (names.length > 0 ? names.map((name) => `- ${name}`).join('\n') : '- rien')

/** Ce que Claude doit savoir pour ne rien relever deux fois et citer la bonne page. */
export function analysisContext(ws: Workspace, chapter: Chapter, sources: PageSource[], today: string): string {
  const own = <T extends { chapterId: string }>(items: T[]) => items.filter((item) => item.chapterId === chapter.id)
  return [
    describeThread(ws, chapterThread(chapter.id), today)?.context.split('\n').slice(0, 2).join('\n') ?? `Chapitre : ${chapter.title}`,
    `Pages envoyées :\n${sources.map(({ name, page }, i) => `- ${i + 1} : ${name}${page ? `, page ${page}` : ''}`).join('\n')}`,
    `Compétences déjà enregistrées :\n${listed(own(ws.skills).map((s) => s.label))}`,
    `Cours déjà enregistré :\n${listed(own(ws.knowledge).map((k) => k.title))}`,
    `Exercices déjà enregistrés :\n${listed(own(ws.exercises).map((e) => e.title))}`,
  ].join('\n').slice(0, 7900)
}

function describePages(sources: PageSource[]): string {
  const names = [...new Set(sources.map((s) => s.name))]
  return names
    .map((name) => {
      const pages = sources.filter((s) => s.name === name).flatMap((s) => (s.page ? [s.page] : []))
      return pages.length === 0 ? name : `${name} (${pages.length > 1 ? `pages ${pages[0]} à ${pages.at(-1)}` : `page ${pages[0]}`})`
    })
    .join(', ')
}

/** Rend les pages en images, puis envoie la demande. La réponse arrive dans la conversation du chapitre. */
export async function startAnalysis(ws: Workspace, today: string, input: AnalysisInput, onProgress: (done: number) => void): Promise<void> {
  const total = pageCount(input)
  if (total === 0) throw new Error('Choisis au moins une page.')
  if (total > MAX_PAGES) throw new Error(`${MAX_PAGES} pages au maximum par analyse. Envoie la suite ensuite.`)
  const [{ renderPagesToJpeg }, { readDocumentFile }] = await Promise.all([import('../documents/pdf'), import('../documents/document-service')])
  const images: string[] = []
  const sources: PageSource[] = []
  for (const { document, from, to } of input.pdfs) {
    const data = await readDocumentFile(document.id)
    if (!data) throw new Error(`Le fichier « ${document.name} » n’est pas sur cet appareil.`)
    const pages = Array.from({ length: to - from + 1 }, (_, i) => from + i)
    await renderPagesToJpeg(data, pages, (jpeg, page) => {
      images.push(jpeg)
      sources.push({ documentId: document.id, name: document.name, page })
      onProgress(images.length)
    })
  }
  input.photos.forEach((jpeg, i) => {
    images.push(jpeg)
    sources.push({ documentId: null, name: `Photo ${i + 1}`, page: null })
  })
  const text = [`Relève ce que je dois savoir et savoir faire : ${describePages(sources)}.`, input.note.trim()].filter(Boolean).join('\n')
  // L'envoi continue seul : son état s'affiche dans la conversation du chapitre.
  void sendQuestion({
    text, photos: images, subject: null,
    thread: { id: chapterThread(input.chapter.id), title: input.chapter.title, context: analysisContext(ws, input.chapter, sources, today) },
    analysis: { chapterId: input.chapter.id, sources },
  })
}
