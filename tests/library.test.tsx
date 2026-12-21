// @vitest-environment jsdom
/** Écrans de la bibliothèque : recherche par titre et par contenu, import, ouverture à une page. */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { forgetPages } from '../src/documents/search'
import type { DocumentPage } from '../src/domain/schema'
import { App } from '../src/ui/App'
import { chapter, document as meta, subject } from './factories'

const page = (v: Partial<DocumentPage>): DocumentPage => ({ documentId: 'a', page: 1, status: 'texte', text: '', version: 1, ...v })

beforeEach(async () => {
  // Absent de jsdom, utilisé par le lecteur pour s'adapter à la largeur.
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  await deleteAllData()
  ;['a', 'b'].forEach(forgetPages)
  await db.subjects.add(subject({ id: 's', name: 'Mathématiques' }))
  await db.chapters.bulkAdd([chapter({ id: 'c', subjectId: 's', title: 'Séries numériques' }), chapter({ id: 'c2', subjectId: 's', title: 'Suites', order: 2 })])
  await db.documents.bulkAdd([
    meta({ id: 'a', name: 'Poly 7', subjectId: 's', chapterIds: ['c', 'c2'], pageCount: 4, lastPage: 2 }),
    meta({ id: 'b', name: 'Optique', kind: 'td', pageCount: 1 }),
  ])
  await db.documentPages.bulkAdd([
    page({ page: 1, text: 'Critère de d’Alembert.' }),
    page({ page: 3, text: 'Le théorème de Bolzano-Weierstrass s’applique aux suites bornées.' }),
    page({ page: 4, status: 'scan' }),
  ])
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const open = async (hash: string) => {
  window.location.hash = hash
  render(<App />)
}

it('cherche par nom, type, matière et chapitre, sans tenir compte des accents', async () => {
  await open('#/documents')
  const search = await screen.findByLabelText('Rechercher un document')
  const names = () => ['Poly 7', 'Optique'].filter((name) => screen.queryByText(name))
  for (const [query, expected] of [['poly', ['Poly 7']], ['td', ['Optique']], ['mathematiques', ['Poly 7']], ['series cours', ['Poly 7']], ['chimie', []]] as const) {
    await userEvent.clear(search)
    await userEvent.type(search, query)
    expect(names()).toEqual(expected)
  }
  expect(await screen.findByText('Aucun résultat')).toBeTruthy()
})

it('trouve un mot absent du nom et mène à la bonne page', async () => {
  await open('#/documents')
  await userEvent.type(await screen.findByLabelText('Rechercher un document'), 'théorème de Bolzano')
  const row = (await screen.findByText('Page 3')).closest('a')!
  expect(row.textContent).toContain('Poly 7')
  expect(row.textContent).toContain('Mathématiques')
  expect(row.textContent).toContain('Séries numériques, Suites')
  expect([...row.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['théorème', 'Bolzano'])
  expect(row.getAttribute('href')).toBe('#/document/a?page=3')
  // Ce que la recherche ne voit pas est dit : page 2 et Optique jamais lues, page 4 scannée.
  expect(screen.getByText(/2 pages sur 5 à lire\. 1 page sans texte lisible/)).toBeTruthy()
  await userEvent.click(row)
  expect(await screen.findByText('Page 3 sur 4')).toBeTruthy()
})

it('limite la recherche à un chapitre et la conserve dans l’adresse', async () => {
  await db.documentPages.add(page({ documentId: 'b', page: 1, text: 'Bolzano en optique' }))
  await open('#/documents?q=bolzano&matiere=s&chapitre=c2')
  expect(await screen.findByText('Page 3')).toBeTruthy()
  expect(screen.queryByText('Page 1')).toBeNull()
  expect((screen.getByLabelText('Rechercher un document') as HTMLInputElement).value).toBe('bolzano')
})

it('rattache un document à plusieurs chapitres et précise son origine', async () => {
  await open('#/documents')
  await userEvent.click(await screen.findByLabelText('Modifier Optique'))
  const form = within(screen.getByRole('dialog'))
  await userEvent.selectOptions(form.getByLabelText('Matière'), 'Mathématiques')
  await userEvent.selectOptions(form.getByLabelText('Origine'), 'Professeur')
  await userEvent.click(form.getByLabelText('Séries numériques'))
  await userEvent.click(form.getByLabelText('Suites'))
  await userEvent.click(form.getByText('Enregistrer'))
  await waitFor(async () => expect(await db.documents.get('b')).toMatchObject({ subjectId: 's', chapterIds: ['c', 'c2'], origin: 'professeur' }))
})

it('montre les pages à contrôler d’un document', async () => {
  await open('#/documents')
  await userEvent.click(await screen.findByLabelText('Modifier Poly 7'))
  expect((await screen.findByText('p. 4 : probablement scannée')).getAttribute('href')).toBe('#/document/a?page=4')
})

it('propose de réunir deux fichiers identiques', async () => {
  const sha256 = 'a'.repeat(64)
  await db.documents.bulkAdd([meta({ id: 'x', name: 'Original', sha256, chapterIds: ['c'], createdAt: '2026-01-01' }), meta({ id: 'y', name: 'Copie', sha256, chapterIds: ['c2'], createdAt: '2026-01-02' })])
  await open('#/documents')
  await userEvent.click(await screen.findByRole('button', { name: 'Réunir' }))
  expect(await db.documents.count()).toBe(4)
  await userEvent.click(screen.getByRole('button', { name: /Réunir et effacer la copie/ }))
  await waitFor(async () => expect(await db.documents.get('y')).toBeUndefined())
  expect(await db.documents.get('x')).toMatchObject({ chapterIds: ['c', 'c2'] })
})

it.each([
  ['', 'Page 2 sur 4'],
  ['?page=3', 'Page 3 sur 4'],
  ['?page=99', 'Page 4 sur 4'],
  ['?page=abc', 'Page 2 sur 4'],
])('ouvre un document%s à la bonne page', async (query, text) => {
  await open(`#/document/a${query}`)
  expect(await screen.findByText(text)).toBeTruthy()
})
