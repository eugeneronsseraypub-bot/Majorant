/**
 * Lecture du texte des PDF, page par page, en arrière-plan.
 *
 * PDF.js travaille dans son propre fil : l'interface reste disponible. Les pages déjà lues
 * sont enregistrées par petits lots, donc une interruption ne fait rien perdre. Le PDF
 * d'origine est seulement lu.
 */
import { db } from '../data/db'
import type { DocumentPage } from '../domain/schema'
import { readDocumentFile } from './document-service'
import { fingerprint } from './fingerprint'
import { readPage, type PageContent } from './page-status'
import { forgetPages } from './search'

/** À augmenter quand l'extraction s'améliore : les pages déjà lues le seront de nouveau. */
export const EXTRACTOR_VERSION = 1
const BATCH = 8

export interface PageReader {
  read(page: number): Promise<PageContent>
  close(): Promise<void>
}
export type OpenReader = (data: ArrayBuffer) => Promise<PageReader>

/** Enregistre un lot ; renvoie false si le document a été supprimé entre-temps. */
async function savePages(documentId: string, pages: DocumentPage[]): Promise<boolean> {
  const saved = await db.transaction('rw', db.documents, db.documentPages, async () => {
    if ((await db.documents.where('id').equals(documentId).count()) === 0) return false
    await db.documentPages.bulkPut(pages)
    return true
  })
  forgetPages(documentId)
  return saved
}

/** Lit les pages manquantes, ou toutes si `again`. Les anciennes ne sont remplacées qu'une fois relues. */
export async function extractDocument(id: string, open: OpenReader, again = false): Promise<void> {
  const meta = await db.documents.get(id)
  if (!meta) return
  const known = again ? [] : await db.documentPages.where('documentId').equals(id).toArray()
  const done = new Set(known.filter((p) => p.version === EXTRACTOR_VERSION).map((p) => p.page))
  const missing = Array.from({ length: meta.pageCount }, (_, i) => i + 1).filter((page) => !done.has(page))
  if (missing.length === 0) return
  const data = await readDocumentFile(id)
  // Fichier absent de cet appareil : rien à constater sur ses pages.
  if (!data) return

  const record = (page: number, result: Pick<DocumentPage, 'status' | 'text'>): DocumentPage => ({ documentId: id, page, version: EXTRACTOR_VERSION, ...result })
  const failed = { status: 'echec', text: '' } as const
  let reader: PageReader
  try {
    reader = await open(data)
  } catch {
    await savePages(id, missing.map((page) => record(page, failed)))
    return
  }
  try {
    for (let i = 0; i < missing.length; i += BATCH) {
      const batch: DocumentPage[] = []
      for (const page of missing.slice(i, i + BATCH)) {
        try {
          batch.push(record(page, readPage(await reader.read(page))))
        } catch {
          batch.push(record(page, failed))
        }
      }
      if (!(await savePages(id, batch))) return
    }
  } finally {
    await reader.close().catch(() => undefined)
  }
}

/** Calcule l'empreinte des documents importés avant qu'elle existe. Ce n'est pas une modification de l'étudiant : `updatedAt` ne bouge pas. */
export async function completeFingerprints(): Promise<void> {
  for (const { id } of await db.documents.filter((d) => d.sha256 === null).toArray()) {
    const data = await readDocumentFile(id)
    const sha256 = data && (await fingerprint(data))
    if (sha256) await db.documents.update(id, { sha256 })
  }
}

async function pendingDocuments(): Promise<string[]> {
  const counts = new Map<string, number>()
  await db.documentPages.where('version').equals(EXTRACTOR_VERSION).eachPrimaryKey(([id]) => counts.set(id, (counts.get(id) ?? 0) + 1))
  const present = new Set(await db.documentFiles.toCollection().primaryKeys())
  const all = await db.documents.toArray()
  return all.filter((d) => present.has(d.id) && (counts.get(d.id) ?? 0) < d.pageCount).map((d) => d.id)
}

let running: Promise<void> | null = null
let requested = false
const toRepeat = new Set<string>()

/**
 * Traite tout ce qui reste à lire. Appel sans danger à tout moment : un seul passage
 * tourne à la fois et une demande arrivée entre-temps en déclenche un autre.
 */
export function processLibrary(open?: OpenReader): Promise<void> {
  requested = true
  running ??= (async () => {
    while (requested) {
      requested = false
      await completeFingerprints()
      const again = [...toRepeat]
      toRepeat.clear()
      const pending = (await pendingDocuments()).filter((id) => !again.includes(id))
      if (again.length + pending.length === 0) continue
      // Un échec de chargement de PDF.js n'est pas un échec du document : rien n'est marqué.
      const openReader = open ?? (await import('./pdf')).openReader
      for (const id of again) await extractDocument(id, openReader, true)
      for (const id of pending) await extractDocument(id, openReader)
    }
  })().finally(() => {
    running = null
  })
  return running
}

/** Relit un document en entier, par exemple après un échec. */
export function repeatExtraction(id: string, open?: OpenReader): Promise<void> {
  toRepeat.add(id)
  return processLibrary(open)
}
