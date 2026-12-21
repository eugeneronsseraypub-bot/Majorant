/** Import et lecture des documents stockés sur l'appareil. */
import { mergeLinks, type DocumentLinks } from '../data/commands'
import { db } from '../data/db'
import { createId } from '../data/id'
import { documents } from '../data/repositories'
import type { DocumentMeta } from '../domain/schema'
import { fingerprint, sameBytes } from './fingerprint'

export type DocumentDetails = DocumentLinks & Pick<DocumentMeta, 'kind'>

export interface ImportResult {
  document: DocumentMeta
  /** true : fichier déjà présent. Il a été rattaché, aucune copie n'a été créée. */
  reused: boolean
}

export class DocumentImportError extends Error {}

const PDF_SIGNATURE = '%PDF-'

/** La norme tolère quelques octets avant la signature. */
export function isPdf(data: ArrayBuffer): boolean {
  const head = new Uint8Array(data, 0, Math.min(1024, data.byteLength))
  return new TextDecoder('latin1').decode(head).includes(PDF_SIGNATURE)
}

/** Type probable d'après le nom du fichier ; l'étudiant peut toujours corriger. */
export function guessDocumentKind(fileName: string): DocumentMeta['kind'] {
  const words = fileName
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .split(/[^a-z]+/)
  const has = (...starts: string[]) => words.some((word) => starts.some((start) => word.startsWith(start)))
  const base = (): 'td' | 'dm' | 'ds' | 'colle' | null => {
    if (words.includes('td') || has('exercice', 'exos')) return 'td'
    if (words.includes('dm')) return 'dm'
    if (words.includes('ds') || has('devoir')) return 'ds'
    if (has('colle', 'kholle', 'khole')) return 'colle'
    return null
  }
  const kind = base()
  if (has('corrig', 'correct', 'solution')) return kind ? `corrige_${kind}` : 'corrige'
  if (kind) return kind
  if (has('cours', 'chap', 'poly')) return 'cours'
  return 'autre'
}

async function countPagesWithPdfJs(data: ArrayBuffer): Promise<number> {
  const { countPages } = await import('./pdf')
  return countPages(data)
}

/** Document au contenu identique, quel que soit son nom. Sans empreinte, on compare les octets. */
async function findSameFile(data: ArrayBuffer, sha256: string | null): Promise<DocumentMeta | null> {
  for (const candidate of await db.documents.filter((d) => d.size === data.byteLength).toArray()) {
    if (sha256 && candidate.sha256) {
      if (candidate.sha256 === sha256) return candidate
      continue
    }
    const other = await readDocumentFile(candidate.id)
    if (other && sameBytes(other, data)) return candidate
  }
  return null
}

/** Documents au contenu identique déjà présents dans la bibliothèque, regroupés. */
export function findDuplicates(list: DocumentMeta[]): DocumentMeta[][] {
  const groups = new Map<string, DocumentMeta[]>()
  for (const document of list) if (document.sha256) groups.set(document.sha256, [...(groups.get(document.sha256) ?? []), document])
  return [...groups.values()].filter((group) => group.length > 1)
}

/** Rattache un document existant et remet son fichier s'il manquait sur cet appareil. */
async function reuseDocument(known: DocumentMeta, data: ArrayBuffer, details: DocumentDetails): Promise<DocumentMeta> {
  await db.transaction('rw', db.documents, db.documentFiles, async () => {
    if ((await db.documentFiles.where('id').equals(known.id).count()) === 0) await db.documentFiles.add({ id: known.id, data })
    const links = mergeLinks(known, details)
    const changed = links.subjectId !== known.subjectId || links.origin !== known.origin || links.chapterIds.length !== known.chapterIds.length
    if (changed) await documents.update(known.id, links)
  })
  return (await db.documents.get(known.id)) ?? known
}

export async function importDocument(
  file: File,
  details: DocumentDetails,
  countPages: (data: ArrayBuffer) => Promise<number> = countPagesWithPdfJs,
): Promise<ImportResult> {
  const data = await file.arrayBuffer()
  if (!isPdf(data)) throw new DocumentImportError(`« ${file.name} » n’est pas un PDF.`)
  const sha256 = await fingerprint(data)
  const known = await findSameFile(data, sha256)
  if (known) return { document: await reuseDocument(known, data, details), reused: true }
  let pageCount: number
  try {
    pageCount = await countPages(data)
  } catch (cause) {
    throw new DocumentImportError(`« ${file.name} » est illisible ou protégé par un mot de passe.`, { cause })
  }

  const now = new Date().toISOString()
  const meta: DocumentMeta = {
    id: createId(),
    createdAt: now,
    updatedAt: now,
    name: file.name.replace(/\.pdf$/i, '') || 'Document',
    ...details,
    sha256,
    size: data.byteLength,
    pageCount,
    lastPage: 1,
  }
  try {
    await db.transaction('rw', db.documents, db.documentFiles, async () => {
      await db.documents.add(meta)
      await db.documentFiles.add({ id: meta.id, data })
    })
  } catch (cause) {
    if (cause instanceof Error && /quota/i.test(`${cause.name} ${cause.message}`)) {
      throw new DocumentImportError('Espace de stockage insuffisant sur cet appareil.', { cause })
    }
    throw cause
  }
  return { document: meta, reused: false }
}

export interface PendingPdf {
  file: File
  kind: DocumentMeta['kind']
}

export interface ImportSummary {
  /** Messages prêts à afficher. */
  failures: string[]
  /** Fichiers déjà présents, sous le nom `name`. */
  reused: { fileName: string; name: string }[]
}

/**
 * Importe plusieurs PDF, un par un : la mémoire d'un téléphone ne supporte pas dix PDF
 * à la fois. `onProgress` reçoit ce qui reste à traiter.
 */
export async function importDocuments(
  pending: PendingPdf[],
  links: Omit<DocumentDetails, 'kind'>,
  onProgress: (remaining: PendingPdf[]) => void,
): Promise<ImportSummary> {
  const summary: ImportSummary = { failures: [], reused: [] }
  let remaining = pending
  for (const item of pending) {
    try {
      const { document, reused } = await importDocument(item.file, { kind: item.kind, ...links })
      if (reused) summary.reused.push({ fileName: item.file.name, name: document.name })
    } catch (cause) {
      summary.failures.push(cause instanceof Error ? cause.message : `« ${item.file.name} » n’a pas pu être importé.`)
    }
    remaining = remaining.filter((other) => other !== item)
    onProgress(remaining)
  }
  void requestPersistence()
  return summary
}

export async function readDocumentFile(id: string): Promise<ArrayBuffer | null> {
  return (await db.documentFiles.get(id))?.data ?? null
}

export const rememberPage = (id: string, lastPage: number) => documents.update(id, { lastPage })

export function formatSize(bytes: number): string {
  if (bytes < 1_000_000) return `${Math.max(1, Math.round(bytes / 1000))} Ko`
  return `${(bytes / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`
}

export interface StorageStatus {
  usedBytes: number
  /** true si le navigateur s'engage à ne pas effacer les données sous pression disque. */
  persisted: boolean
}

export async function requestPersistence(): Promise<void> {
  if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist()
}

export async function storageStatus(): Promise<StorageStatus | null> {
  if (!navigator.storage?.estimate) return null
  const [estimate, persisted] = await Promise.all([navigator.storage.estimate(), navigator.storage.persisted?.() ?? false])
  return { usedBytes: estimate.usage ?? 0, persisted }
}
