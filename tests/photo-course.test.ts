/** Cours sur papier : photos réunies en PDF, lecture signalée quand elle est incertaine, schémas gardés en image. */
import { beforeEach, describe, expect, it } from 'vitest'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { chapters } from '../src/data/repositories'
import { buildPhotoPdf, type PhotoPage } from '../src/documents/photo-pages'
import { importDocument, isPdf } from '../src/documents/document-service'
import { relayProposalSchema, type RelayProposal } from '../src/domain/relay'
import { knowledgeSchema } from '../src/domain/schema'
import { addProposal } from '../src/pedagogy/proposal-service'
import { isIncomplete, reasonsToCheck } from '../src/pedagogy/transcription'
import { document } from './factories'

// Plus petit JPEG lisible : 1 × 1, gris moyen.
const JPEG = Uint8Array.from(atob('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q=='), (c) => c.charCodeAt(0))
const photo = (width = 1800, height = 2400): PhotoPage => ({ jpeg: JPEG, width, height })
const join = async (pages: PhotoPage[]) => new Blob(buildPhotoPdf(pages)).arrayBuffer()

describe('photos réunies en PDF', () => {
  // Le premier chargement de PDF.js prend quelques secondes sur un ordinateur occupé.
  it('donne un PDF que PDF.js ouvre, une page par photo, à ses proportions', { timeout: 20_000 }, async () => {
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const data = await join([photo(), photo(2400, 1800), photo()])
    expect(isPdf(data)).toBe(true)
    const pdf = await getDocument({ data: new Uint8Array(data) }).promise
    expect(pdf.numPages).toBe(3)
    const sizes = await Promise.all([1, 2].map(async (n) => (await pdf.getPage(n)).getViewport({ scale: 1 })))
    expect(sizes[0]!.width / sizes[0]!.height).toBeCloseTo(0.75, 2)
    expect(sizes[1]!.width / sizes[1]!.height).toBeCloseTo(4 / 3, 2)
    expect(Math.max(sizes[0]!.width, sizes[0]!.height)).toBeLessThanOrEqual(842)
    await pdf.loadingTask.destroy()
  })

  it('garde chaque photo sans la recompresser', async () => {
    const text = new TextDecoder('latin1').decode(await join([photo()]))
    expect(text).toContain(new TextDecoder('latin1').decode(JPEG))
  })

  it('refuse un document sans photo', () => expect(() => buildPhotoPdf([])).toThrow('au moins une photo'))

  it('s’importe comme les autres documents', async () => {
    await deleteAllData()
    const file = new File(buildPhotoPdf([photo(), photo()]), 'Cours manuscrit.pdf')
    const { document: saved } = await importDocument(file, { kind: 'cours', subjectId: null, chapterIds: ['c'], origin: null }, async () => 2)
    expect(saved).toMatchObject({ name: 'Cours manuscrit', pageCount: 2, chapterIds: ['c'] })
  })
})

describe('ce qui doit être comparé avec la page', () => {
  it('retient les doutes, les trous, les schémas et toute démonstration manuscrite', () => {
    expect(reasonsToCheck({ page: 1 }, 'Énoncé net')).toEqual([])
    expect(reasonsToCheck({ page: 1, handwritten: true }, 'Énoncé net')).toEqual([])
    expect(reasonsToCheck({ page: 1, handwritten: true }, 'Preuve nette', true)).toEqual(['démonstration manuscrite'])
    expect(reasonsToCheck({ page: 1 }, 'Preuve imprimée', true)).toEqual([])
    expect(reasonsToCheck({ page: 1, doubts: ['a', 'b'], figures: [{ page: 1, top: 10, bottom: 40 }] }, 'Soit [?] et $\\text{[?]}$')).toEqual(['2 passages illisibles', '2 lectures incertaines', '1 schéma'])
  })
  it('ne demande rien pour ce que Claude a rédigé lui-même', () => expect(reasonsToCheck({ page: null, doubts: ['x'] }, '[?]')).toEqual([]))
  it('reconnaît un passage à compléter', () => expect([isIncomplete('$\\text{[?]}$'), isIncomplete('$[0, 1]$')]).toEqual([true, false]))
})

describe('ajout au chapitre', () => {
  beforeEach(deleteAllData)
  const point = (v: Partial<RelayProposal['knowledge'][number]> = {}): RelayProposal['knowledge'][number] => ({ key: 'c1', kind: 'theoreme', title: 'Rolle', content: 'Voir le schéma.', page: 1, ...v })

  it('garde le schéma à sa place dans la page, et seulement s’il vient du même document', async () => {
    const chapter = await chapters.create({ subjectId: 's', title: 'Dérivation', order: 1, status: 'en_cours', notes: '', reviewStage: 0, nextReviewOn: null })
    await db.documents.bulkAdd([document({ id: 'photos' }), document({ id: 'td' })])
    const sources = [{ documentId: 'photos', page: 4 }, { documentId: 'photos', page: 5 }, { documentId: 'td', page: 1 }]
    const proposal: RelayProposal = {
      knowledge: [
        point({ figures: [{ page: 2, top: 20, bottom: 45 }, { page: 3, top: 0, bottom: 50 }] }),
        point({ key: 'c2', title: 'Sans schéma' }),
      ],
      skills: [], exercises: [],
    }
    await addProposal(chapter, proposal, sources, { knowledge: ['c1', 'c2'], skills: [], exercises: [] })
    const saved = await db.knowledge.toArray()
    expect(saved.find((k) => k.title === 'Rolle')).toMatchObject({ documentId: 'photos', page: 4, figures: [{ page: 5, top: 20, bottom: 45 }] })
    expect(saved.find((k) => k.title === 'Sans schéma')).not.toHaveProperty('figures')
    for (const k of saved) expect(knowledgeSchema.safeParse(k).success).toBe(true)
  })

  it('accepte encore les réponses d’un relais plus ancien', () => {
    expect(relayProposalSchema.safeParse({ knowledge: [{ key: 'c1', kind: 'definition', title: 'T', content: '', page: 1 }], skills: [], exercises: [] }).success).toBe(true)
  })
})
