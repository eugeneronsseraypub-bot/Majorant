// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { loadDemo } from '../src/data/demo'
import { toISODate } from '../src/domain/dates'
import { App } from '../src/ui/App'

beforeEach(deleteAllData)
afterEach(cleanup)

const open = async (route: string, title: string) => {
  window.location.hash = `#${route}`
  render(<App />)
  expect(await screen.findByRole('heading', { level: 1, name: title })).toBeTruthy()
}

const routes: [string, string][] = [
  ['/', 'Aujourd’hui'],
  ['/bilan', 'Bilan'],
  ['/travail', 'Planning'],
  ['/travail/echeances', 'Planning'],
  ['/semaine', 'Planning'],
  ['/jarvis', 'Jarvis'],
  ['/progression', 'Progression'],
  ['/progression/competences', 'Progression'],
  ['/progression/erreurs', 'Progression'],
  ['/progression/defis', 'Progression'],
  // Anciennes adresses.
  ['/matieres/competences', 'Progression'],
  ['/matieres/erreurs', 'Progression'],
  ['/matieres', 'Cours'],
  ['/documents', 'Cours'],
  ['/reglages', 'Réglages'],
  ['/personnalisation', 'Personnalisation'],
]

it.each(routes)('%s s’affiche vide', async (route, title) => {
  await open(route, title)
  expect(screen.queryByText('Données de démonstration')).toBeNull()
})

it.each(routes)('%s signale les données de démonstration', async (route, title) => {
  await loadDemo(toISODate(new Date()))
  await open(route, title)
  expect(screen.getByText('Données de démonstration')).toBeTruthy()
})

it('ouvre un chapitre et sa matière', async () => {
  await loadDemo(toISODate(new Date()))
  const chapter = (await db.chapters.filter((c) => c.title === 'Suites réelles').first())!
  for (const [view, text] of [['bilan', 'Prochain exercice'], ['cours', 'Suites adjacentes'], ['exercices', 'TD Suites, exercice 1'], ['suivi', 'Avancement']] as const) {
    await open(`/chapitre/${chapter.id}?vue=${view}`, 'Suites réelles')
    expect(screen.queryAllByText(text).length + screen.queryAllByLabelText(text).length).toBeGreaterThan(0)
    cleanup()
  }
  await open(`/matiere/${chapter.subjectId}`, 'Mathématiques')
})

it('renvoie à la liste si la matière n’existe pas', () => open('/matiere/inconnue', 'Cours'))
