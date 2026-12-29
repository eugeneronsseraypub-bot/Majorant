// @vitest-environment jsdom
/** Chapitre trié à l'écran : chercher cinq minutes, voir un exemple, garder l'épreuve finale pour la fin, demander une autre explication. */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { loadFocus } from '../src/data/focus-store'
import { relayDb } from '../src/data/relay-db'
import { connectRelay } from '../src/relay/relay-service'
import { App } from '../src/ui/App'
import { attempt, chapter, exercise, skill, subject } from './factories'

const user = userEvent.setup()
const open = (path: string) => {
  window.location.hash = `#${path}`
  return render(<App />)
}
const press = async (name: string | RegExp) => user.click(await screen.findByRole('button', { name }))
const at = (time: string) => vi.setSystemTime(new Date(`2027-01-05T${time}`))

beforeEach(async () => {
  // jsdom n'ouvre pas les fenêtres modales.
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
  vi.useFakeTimers({ toFake: ['Date'] })
  at('17:00:00')
  localStorage.clear()
  await deleteAllData()
  await Promise.all([relayDb.link.clear(), relayDb.messages.clear(), relayDb.threads.clear()])
  await db.subjects.add(subject({ id: 'm', name: 'Maths' }))
  await db.chapters.add(chapter({ id: 'c', title: 'Suites', subjectId: 'm', status: 'en_cours' }))
  const example = { statement: 'Énoncé de l’exemple', solution: 'Étapes de l’exemple' }
  await db.skills.bulkAdd([
    skill({ id: 'k1', chapterId: 'c', label: 'Première méthode', rank: 'essentiel', serves: 'Tombé au devoir 5', cue: 'Le premier geste', example }),
    skill({ id: 'k2', chapterId: 'c', label: 'Méthode d’après', rank: 'utile' }),
  ])
  await db.exercises.bulkAdd([
    ...[1, 2].map((n) => exercise({ id: `x${n}`, chapterId: 'c', title: `Exercice ${n}`, skillIds: ['k1'], statement: 'Étudier la limite.', targetMinutes: 20 })),
    exercise({ id: 'y', chapterId: 'c', title: 'Exercice d’après', skillIds: ['k2'] }),
    exercise({ id: 'fin', chapterId: 'c', title: 'Épreuve finale des suites', skillIds: ['k1'], statement: 'Sujet secret', stage: 'difficile', final: true }),
  ])
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('dit à quoi sert l’exercice, n’ouvre l’exemple qu’après cinq minutes, et ne le compte plus comme fait seul', async () => {
  open('/')
  const lead = within(await screen.findByRole('region', { name: 'En priorité' }))
  expect(lead.getByRole('heading', { name: 'Exercice 1' })).toBeTruthy()
  expect(lead.getByText(/Tombé au devoir 5/)).toBeTruthy()
  await user.click(lead.getByRole('button', { name: 'Commencer l’exercice' }))
  expect(await screen.findByText('Tombé au devoir 5')).toBeTruthy()
  expect(screen.getByText(/Un exemple dans 5:00/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Je bloque/ })).toBeNull()
  at('17:05:30')
  await user.click(await screen.findByRole('button', { name: 'Je bloque : voir un exemple corrigé' }, { timeout: 3000 }))
  const page = within(screen.getByRole('dialog', { name: 'Exemple corrigé' }))
  expect(page.getByText('Étapes de l’exemple')).toBeTruthy()
  expect(page.getByText(/Écrit par Claude/)).toBeTruthy()
  expect(page.getByText('Le premier geste')).toBeTruthy()
  await user.click(page.getByRole('button', { name: 'Fermer et reprendre seul' }))
  expect(loadFocus()?.hint).toBe(true)
  await press('J’ai fini')
  expect(within(await screen.findByRole('group', { name: 'Autonomie' })).getByRole('button', { name: 'Avec aide' }).getAttribute('aria-pressed')).toBe('true')
})

it('range le chapitre : l’essentiel devant, le reste replié, l’épreuve finale scellée', async () => {
  open('/chapitre/c')
  const essential = within((await screen.findByRole('heading', { name: 'L’essentiel d’abord' })).closest('section')!)
  expect(essential.getByText('Première méthode')).toBeTruthy()
  expect(essential.queryByText('Méthode d’après')).toBeNull()
  expect(screen.getByText('Ensuite (1)')).toBeTruthy()
  await user.click(essential.getByText('Épreuve finale des suites'))
  const sheet = within(await screen.findByRole('dialog'))
  expect(sheet.getByText(/0 méthode sur 1/)).toBeTruthy()
  expect(screen.queryByText('Sujet secret')).toBeNull()
  await user.click(sheet.getByRole('button', { name: 'L’ouvrir maintenant' }))
  await user.click(sheet.getByRole('button', { name: /Il ne servira qu’une fois/ }))
  expect(await screen.findByText('Sujet secret')).toBeTruthy()
})

it('propose l’épreuve finale quand l’essentiel est solide', async () => {
  await db.attempts.bulkAdd([
    attempt({ targetId: 'x1', chapterId: 'c', skillIds: ['k1'], date: '2027-01-01' }),
    attempt({ targetId: 'x2', chapterId: 'c', skillIds: ['k1'], stage: 'intermediaire', date: '2027-01-03' }),
  ])
  open('/')
  expect(within(await screen.findByRole('region', { name: 'En priorité' })).getByRole('heading', { name: 'Épreuve finale des suites' })).toBeTruthy()
})

it('après deux échecs partout, prépare la question à Claude au lieu de redonner l’exercice', async () => {
  await db.attempts.bulkAdd(['x1', 'x2'].flatMap((id) => ['2027-01-01', '2027-01-03'].map((date) => attempt({ targetId: id, chapterId: 'c', skillIds: ['k1'], date, result: 'echec' }))))
  open('/seance/k1')
  expect(await screen.findByText(/Raté deux fois/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Comprendre avec Claude' })).toBeNull()
  cleanup()
  vi.stubGlobal('fetch', async (url: string) => Response.json(url.endsWith('/appairage') ? { appareil: 'd1' } : url.includes('/reponses') ? { reponses: [] } : { actions: [] }))
  await connectRelay('https://relais.test#bon', 'iPhone')
  open('/seance/k1')
  await press('Comprendre avec Claude')
  await waitFor(() => expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toMatch(/J’ai raté deux fois/))
})

it('dit ce qui reste avant l’épreuve finale, et garde le réflexe pour après le premier essai', async () => {
  open('/chapitre/c')
  const facts = (await screen.findByText('Temps estimé')).closest('dl')!
  expect(facts.textContent).toMatch(/Essentiel solide\s*0\/1/)
  expect(within(facts).getByText('Exercice encore').parentElement!.textContent).toMatch(/1$/)
  expect(within(facts).getByText('Temps estimé').parentElement!.textContent).toMatch(/20 min$/)
  expect(screen.queryByText(/Les réflexes/)).toBeNull()
  cleanup()
  await db.attempts.add(attempt({ targetId: 'x1', chapterId: 'c', skillIds: ['k1'], date: '2027-01-04', result: 'echec' }))
  open('/chapitre/c')
  expect(await screen.findByText('Les réflexes (1)')).toBeTruthy()
  expect(screen.getByText('Le premier geste')).toBeTruthy()
})
