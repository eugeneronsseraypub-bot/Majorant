/** Nettoyage du texte, recherche dans le contenu et passages destinés à une future IA. */
import { beforeEach, describe, expect, it } from 'vitest'
import { AIService } from '../src/ai/service'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { EXTRACTOR_VERSION } from '../src/documents/extraction-service'
import { findPassages, toContextBlocks } from '../src/documents/passages'
import { countPageStatuses, coverageOf, forgetPages, searchPages } from '../src/documents/search'
import { cleanText, excerptAround, fold, searchTerms } from '../src/documents/text'
import type { DocumentMeta, DocumentPage } from '../src/domain/schema'
import { document } from './factories'

const library: DocumentMeta[] = []
async function add(meta: Partial<DocumentMeta>, pages: (string | Partial<DocumentPage>)[]) {
  const record = document({ pageCount: pages.length, ...meta })
  library.push(record)
  await db.documents.add(record)
  await db.documentPages.bulkAdd(
    pages.map((page, i): DocumentPage => ({ documentId: record.id, page: i + 1, status: 'texte', text: '', version: EXTRACTOR_VERSION, ...(typeof page === 'string' ? { text: page } : page) })),
  )
  return record
}
const find = (query: string, documents = library) => searchPages(query, { documents })
const places = async (query: string, documents = library) =>
  (await find(query, documents)).hits.map((h) => `${library.find((d) => d.id === h.documentId)!.name} p.${h.page}`)

beforeEach(async () => {
  await deleteAllData()
  for (const { id } of library) forgetPages(id)
  library.length = 0
})

describe('texte extrait', () => {
  it('recolle les mots coupés et les accents séparés par LaTeX', () => {
    expect(cleanText('les conditions sui-\nvantes à connaˆıtre')).toBe('les conditions suivantes à connaître')
    expect(cleanText('ambigu¨ıté, Schr¨oder, ﬁni')).toBe('ambiguïté, Schröder, fini')
    expect(cleanText('Cauchy-\nSchwarz')).toBe('Cauchy-\nSchwarz')
  })
  it('retire les symboles illisibles et les points de conduite', () => {
    expect(cleanText('\u00121 2\u0013 \uf8eb a\n\n\n b')).toBe('1 2 a\nb')
    expect(cleanText('1.1 Suites . . . . . . . . 4')).toBe('1.1 Suites … 4')
  })
  it('compare sans accents, majuscules, ligatures ni pluriels', () => {
    expect(fold('Œuvre D’ÉTÉ')).toBe("oeuvre d'ete")
    expect(searchTerms('Les théorèmes de Bolzano')).toEqual(['theoreme', 'bolzano'])
    expect(searchTerms('la')).toEqual(['la'])
  })
  it('extrait autour des mots trouvés et les repère', () => {
    const { text, marks } = excerptAround(`${'avant '.repeat(60)}Théorème de Bolzano${' après'.repeat(60)}`, ['theoreme', 'bolzano'], 100)
    expect(marks.map(([a, b]) => text.slice(a, b))).toEqual(['Théorème', 'Bolzano'])
    expect(text.length).toBeLessThan(110)
    expect(text).toMatch(/^… .* …$/)
  })
})

describe('recherche dans le contenu', () => {
  it('trouve un passage dont aucun mot ne figure dans le nom du fichier', async () => {
    const poly = await add({ name: 'Poly analyse' }, ['Introduction aux suites.', 'Le théorème de Bolzano-Weierstrass : toute suite bornée admet une valeur d’adhérence.'])
    await add({ name: 'TD 3' }, ['Exercice sur le théorème des accroissements finis.'])
    const { hits, total } = await find('théorème de Bolzano')
    expect(total).toBe(1)
    expect(hits[0]).toMatchObject({ documentId: poly.id, page: 2 })
    expect(hits[0]!.excerpt.text).toContain('théorème de Bolzano-Weierstrass')
  })
  it('ignore accents et pluriels, et accepte un mot incomplet', async () => {
    await add({ name: 'Suites' }, ['Deux suites adjacentes convergent vers la même limite.'])
    for (const query of ['suite adjacente', 'SUITES ADJACENTES', 'meme limit', 'adjac']) expect(await places(query)).toEqual(['Suites p.1'])
    // Début de mot seulement : « jacentes » n'est pas un mot du texte.
    expect(await places('jacentes')).toEqual([])
  })
  it('exige tous les mots sur la même page', async () => {
    await add({ name: 'A' }, ['suite bornée', 'fonction continue'])
    expect(await places('suite continue')).toEqual([])
    expect(await places('')).toEqual([])
  })
  it('place les mots voisins avant les mots épars, et le cours avant sa table des matières', async () => {
    await add({ name: 'Épars' }, [`limite ${'x '.repeat(300)} monotone`])
    await add({ name: 'Sommaire' }, ['Table des matières 1 Limite monotone … 4'])
    await add({ name: 'Voisins' }, ['Théorème de la limite monotone.'])
    expect((await places('limite monotone'))[0]).toBe('Voisins p.1')
  })
  it('ne cherche que dans les documents fournis', async () => {
    const maths = await add({ name: 'M' }, ['énergie cinétique'])
    await add({ name: 'P' }, ['énergie cinétique'])
    expect(await places('énergie', [maths])).toEqual(['M p.1'])
  })
  it('voit les pages lues après une première recherche et oublie un document supprimé', async () => {
    const d = await add({ name: 'D', pageCount: 2 }, ['première page'])
    expect(await places('noyau')).toEqual([])
    await db.documentPages.add({ documentId: d.id, page: 2, status: 'texte', text: 'noyau et image', version: EXTRACTOR_VERSION })
    expect(await places('noyau')).toEqual(['D p.2'])
    await db.documentPages.clear()
    expect(await places('noyau')).toEqual([])
  })
  it('compte ce qui échappe à la recherche', async () => {
    await add({ pageCount: 6 }, ['lue', { status: 'vide' }, { status: 'scan' }, { status: 'echec' }, { status: 'a_verifier' }])
    expect(coverageOf(library, await countPageStatuses())).toEqual({ pages: 6, readable: 1, empty: 1, unreadable: 3, pending: 1 })
  })
  it('reste rapide sur 5 000 pages', async () => {
    const words = 'soit une fonction continue sur un intervalle et dérivable alors pour tout réel on a la limite suivante de la suite des sommes partielles'.split(' ')
    const text = (seed: number) => Array.from({ length: 300 }, (_, i) => words[(i * 7 + seed * 13 + ((i * seed) % 11)) % words.length]).join(' ')
    for (let d = 0; d < 50; d++) await add({ name: `Poly ${d}` }, Array.from({ length: 100 }, (_, p) => (d === 31 && p === 57 ? `${text(p)} théorème de Heine` : text(d * 100 + p))))
    await find('préchauffage')
    const start = performance.now()
    const rare = await find('théorème de Heine')
    const common = await find('fonction continue dérivable')
    const elapsed = performance.now() - start
    expect(rare.hits.map((h) => h.page)).toEqual([58])
    expect(common.total).toBeGreaterThan(4000)
    expect(common.hits).toHaveLength(20)
    // Environ 100 ms attendues ; la marge couvre une machine chargée.
    expect(elapsed).toBeLessThan(1500)
  }, 60_000)
})

describe('passages pour une future IA', () => {
  it('renvoie le texte avec sa référence exacte, même si un seul mot correspond', async () => {
    const cours = await add({ name: 'Cours 11', subjectId: 's', chapterIds: ['c1', 'c2'], origin: 'professeur' }, ['Rien ici.', 'Le théorème des valeurs intermédiaires.'])
    await add({ name: 'Autre', subjectId: 'p' }, ['Le théorème de Gauss.'])
    const { passages, coverage } = await findPassages('Comment démontrer le théorème des valeurs intermédiaires ?', { documents: library }, { chapterId: 'c2' })
    expect(passages).toEqual([
      expect.objectContaining({ documentId: cours.id, documentName: 'Cours 11', page: 2, origin: 'professeur', chapterIds: ['c1', 'c2'], method: 'texte_pdf', text: 'Le théorème des valeurs intermédiaires.' }),
    ])
    expect(coverage).toMatchObject({ pages: 2, readable: 2 })
  })
  it('prépare des blocs citables sans attribuer au professeur une origine inconnue', async () => {
    const d = await add({ name: 'Poly' }, ['Suite de Cauchy.'])
    const [block] = toContextBlocks((await findPassages('Cauchy', { documents: library })).passages)
    expect(block).toEqual({ title: 'Poly, page 1 (Cours, origine : non précisée)', content: 'Suite de Cauchy.', source: { documentId: d.id, documentName: 'Poly', page: 1, origin: null } })
  })
  it('une IA ne reçoit que les blocs transmis', async () => {
    await add({ name: 'Secret' }, ['Contenu jamais transmis.'])
    const received: unknown[] = []
    const service = new AIService()
    service.register({ id: 't', label: 'Test', tasks: ['expliquer'], isAvailable: async () => true, complete: async (request) => (received.push(request), { text: '', providerId: 't' }) })
    await service.run('t', { task: 'expliquer', instruction: 'Explique', context: [] })
    expect(JSON.stringify(received)).not.toContain('jamais transmis')
  })
})
