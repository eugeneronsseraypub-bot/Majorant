/** Extraction page par page avec le vrai PDF.js, sur des PDF fabriqués. */
import { pathToFileURL } from 'node:url'
import { GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteAllData } from '../src/backup/backup-service'
import { deleteDocument } from '../src/data/commands'
import { db } from '../src/data/db'
import { importDocument, readDocumentFile } from '../src/documents/document-service'
import { EXTRACTOR_VERSION, extractDocument, processLibrary, repeatExtraction, type OpenReader } from '../src/documents/extraction-service'
import { readPage } from '../src/documents/page-status'
import { makePdf, pdfFile, type FakePage } from './pdf-factory'

let openReader: OpenReader
let countPages: (data: ArrayBuffer) => Promise<number>

beforeAll(async () => {
  vi.stubGlobal('document', { baseURI: pathToFileURL(`${process.cwd()}/public/`).href })
  ;({ openReader, countPages } = await import('../src/documents/pdf'))
  GlobalWorkerOptions.workerSrc = pathToFileURL(`${process.cwd()}/node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs`).href
})
beforeEach(deleteAllData)

const links = { kind: 'cours' as const, subjectId: null, chapterIds: [], origin: null }
const add = async (pages: FakePage[], options?: { padding?: number }) => (await importDocument(pdfFile('Poly.pdf', pages, options), links, countPages)).document
const stored = (documentId: string) => db.documentPages.where('documentId').equals(documentId).toArray()
const course: FakePage = { lines: ['Théorème de Bolzano-Weierstrass', 'De toute suite réelle bornée on peut extraire une suite convergente.'] }
/** Lecteur factice : le texte de chaque page est fourni par le test. */
const fakeReader = (read: (page: number) => string): OpenReader => async () => ({
  read: async (page) => ({ text: read(page), imageCoverage: 0, hasGraphics: false }),
  close: async () => undefined,
})

describe('extraction avec PDF.js', () => {
  it('conserve numéro, texte, document et état de chaque page', async () => {
    const { id, pageCount } = await add([course, { blank: true }, { scan: true }, { scan: true, lines: ['4'] }, { drawing: true }, { figure: true, lines: ['Le graphe ci-dessous est celui de la fonction exponentielle.'] }])
    expect(pageCount).toBe(6)
    await processLibrary(openReader)
    const pages = await stored(id)
    expect(pages.map((p) => [p.page, p.status])).toEqual([[1, 'texte'], [2, 'vide'], [3, 'scan'], [4, 'scan'], [5, 'a_verifier'], [6, 'texte']])
    expect(pages[0]).toEqual({
      documentId: id, page: 1, status: 'texte', version: EXTRACTOR_VERSION,
      text: 'Théorème de Bolzano-Weierstrass\nDe toute suite réelle bornée on peut extraire une suite convergente.',
    })
  })
  it('signale la page introuvable d’un fichier endommagé', async () => {
    // PDF.js s'arrête à la première page absente : il n'annonce pas celles qui la suivent.
    const { id } = await add([course, { missing: true }, course])
    await processLibrary(openReader)
    expect((await stored(id)).map((p) => p.status)).toEqual(['texte', 'echec'])
  })
  it('ne modifie jamais le PDF d’origine', async () => {
    const pages: FakePage[] = [course, { scan: true }]
    const { id } = await add(pages)
    await processLibrary(openReader)
    await repeatExtraction(id, openReader)
    expect(new Uint8Array((await readDocumentFile(id))!)).toEqual(makePdf(pages))
  })
  it('lit un document de 300 pages et un fichier de plusieurs Mo', async () => {
    const long = await add(Array.from({ length: 300 }, (_, i) => ({ lines: [`Page numéro ${i + 1} du polycopié`] })))
    const heavy = await add([course, course], { padding: 6_000_000 })
    expect(heavy.size).toBeGreaterThan(6_000_000)
    await processLibrary(openReader)
    const pages = await stored(long.id)
    expect(pages).toHaveLength(300)
    expect(pages[299]).toMatchObject({ page: 300, text: 'Page numéro 300 du polycopié' })
    expect((await stored(heavy.id)).map((p) => p.status)).toEqual(['texte', 'texte'])
  }, 60_000)
})

describe('déroulement', () => {
  it('continue après une page en échec', async () => {
    const { id } = await add([course, course, course])
    await processLibrary(fakeReader((page) => {
      if (page === 2) throw new Error('page illisible')
      return 'lue'
    }))
    expect((await stored(id)).map((p) => p.status)).toEqual(['texte', 'echec', 'texte'])
  })
  it('reprend où il s’était arrêté et ne relit pas ce qui est lu', async () => {
    const { id } = await add([course, course, course])
    await db.documentPages.add({ documentId: id, page: 2, status: 'texte', text: 'déjà lue', version: EXTRACTOR_VERSION })
    const read: number[] = []
    const reader = fakeReader((page) => `page ${read.push(page) && page}`)
    await processLibrary(reader)
    await processLibrary(reader)
    expect(read).toEqual([1, 3])
    expect((await stored(id)).map((p) => p.text)).toEqual(['page 1', 'déjà lue', 'page 3'])
  })
  it('relit les pages d’une ancienne version de l’extracteur', async () => {
    const { id } = await add([course])
    await db.documentPages.add({ documentId: id, page: 1, status: 'vide', text: '', version: EXTRACTOR_VERSION - 1 })
    await processLibrary(fakeReader(() => 'mieux lue'))
    expect(await stored(id)).toMatchObject([{ status: 'texte', text: 'mieux lue' }])
  })
  it('se relance à la demande après un échec', async () => {
    const { id } = await add([course, course])
    await processLibrary(async () => Promise.reject(new Error('illisible')))
    expect((await stored(id)).map((p) => p.status)).toEqual(['echec', 'echec'])
    await repeatExtraction(id, openReader)
    expect((await stored(id)).map((p) => p.status)).toEqual(['texte', 'texte'])
  })
  it('n’enregistre rien pour un document supprimé pendant la lecture', async () => {
    const { id } = await add([course])
    await extractDocument(id, async () => ({
      read: async () => {
        await deleteDocument(id)
        return { text: 'trop tard', imageCoverage: 0, hasGraphics: false }
      },
      close: async () => undefined,
    }))
    expect(await db.documentPages.count()).toBe(0)
  })
  it('ne conclut rien si le fichier est absent de l’appareil', async () => {
    const { id } = await add([course])
    await db.documentFiles.delete(id)
    await processLibrary(fakeReader(() => 'x'))
    expect(await db.documentPages.count()).toBe(0)
  })
  it('calcule l’empreinte des documents plus anciens sans les marquer comme modifiés', async () => {
    const { id, sha256, updatedAt } = await add([course])
    await db.documents.update(id, { sha256: null })
    await processLibrary(openReader)
    expect(await db.documents.get(id)).toMatchObject({ sha256, updatedAt })
  })
})

describe('état d’une page', () => {
  const page = (text: string, imageCoverage = 0, hasGraphics = imageCoverage > 0) => readPage({ text, imageCoverage, hasGraphics }).status
  it('distingue texte, scan, page vide et page à vérifier', () => {
    expect(page('Partie II')).toBe('texte')
    expect(page('')).toBe('vide')
    expect(page('PCSI 2026', 1)).toBe('scan')
    // Un scan déjà passé par une reconnaissance de caractères est lisible.
    expect(page('mot '.repeat(80), 1)).toBe('texte')
    expect(page('12', 0.05)).toBe('a_verifier')
  })
  it('ne présente pas comme lisible une police sans correspondance de caractères', () => {
    expect(page('\ue001\ue002\ue003 a \ue004\ue005')).toBe('a_verifier')
  })
})
