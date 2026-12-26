// @vitest-environment jsdom
/** « Où j'en suis » : dire son point de départ, puis voir le programme et le rappel suivre. */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { loadFocus } from '../src/data/focus-store'
import { App } from '../src/ui/App'
import { chapter, exercise, skill, subject } from './factories'

const user = userEvent.setup()
const open = (path: string) => {
  window.location.hash = `#${path}`
  return render(<App />)
}
const statuses = async () => (await db.chapters.orderBy('id').toArray()).map((c) => c.status)

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-01-05T15:00:00'))
  localStorage.clear()
  await deleteAllData()
  await db.subjects.add(subject({ id: 'p', name: 'Physique', weight: 5 }))
  const titles = ['M1. Cinématique', 'M2. Dynamique', 'M3. Énergie', 'M4. Moment cinétique', 'M5. Force centrale', 'M6. Solide']
  await db.chapters.bulkAdd(titles.map((title, i) => chapter({ id: `c${i}`, subjectId: 'p', title, order: i, status: 'a_venir' })))
  await db.skills.bulkAdd(titles.map((_, i) => skill({ id: `k${i}`, chapterId: `c${i}`, label: `Compétence ${i}` })))
  await db.exercises.bulkAdd(titles.flatMap((_, i) => [exercise({ id: `a${i}`, chapterId: `c${i}`, title: `Facile ${i}`, skillIds: [`k${i}`] }), exercise({ id: `d${i}`, chapterId: `c${i}`, title: `Corsé ${i}`, stage: 'difficile', skillIds: [`k${i}`], statement: 'Établir la relation.' })]))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('règle une matière en deux menus, et le programme suit', async () => {
  open('/')
  await user.click(await screen.findByRole('link', { name: 'Dire où j’en suis' }))
  await user.click(await screen.findByRole('button', { name: 'Dire où j’en suis' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Où j’en suis' }))
  await user.selectOptions(dialog.getByLabelText('J’apprends à partir de'), 'M3. Énergie')
  // Un chapitre déjà connu ne peut pas être le dernier vu.
  expect([...dialog.getByLabelText<HTMLSelectElement>('Dernier chapitre vu en classe').options].map((o) => o.text)).toEqual(['M3. Énergie', 'M4. Moment cinétique', 'M5. Force centrale', 'M6. Solide'])
  await user.selectOptions(dialog.getByLabelText('Dernier chapitre vu en classe'), 'M5. Force centrale')
  expect(dialog.getByText(/^2 chapitres connus/)).toBeTruthy()
  expect(dialog.getByText('3 à apprendre, dans l’ordre, deux à la fois.')).toBeTruthy()
  await user.click(dialog.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(async () => expect(await statuses()).toEqual(['connu', 'connu', 'en_cours', 'en_cours', 'en_cours', 'a_venir']))
  expect(await screen.findByText('2 chapitres, jusqu’à : M2. Dynamique')).toBeTruthy()
  const under = (label: string) => [...screen.getByText(label).parentElement!.querySelectorAll('dd')].map((d) => d.textContent)
  expect([under('Au programme maintenant'), under('Ensuite')]).toEqual([['M3. Énergie', 'M4. Moment cinétique'], ['M5. Force centrale']])
  cleanup()
  open('/matieres')
  expect(await screen.findByText('2 chapitres connus, 3 à apprendre')).toBeTruthy()
})

it('propose l’exercice difficile d’un chapitre connu, l’ouvre et le chronomètre', async () => {
  await db.chapters.bulkUpdate(['c0', 'c1'].map((key) => ({ key, changes: { status: 'connu' as const } })))
  open('/')
  expect(await screen.findByRole('heading', { name: 'Corsé 0' })).toBeTruthy()
  expect(screen.getAllByText(/Pour ne pas rouiller : M1. Cinématique/).length).toBeGreaterThan(0)
  await user.click(screen.getByRole('button', { name: /Commencer l’exercice/ }))
  await waitFor(() => expect(loadFocus()).toMatchObject({ key: 'exercise:d0', title: 'Corsé 0' }))
  await user.click(await screen.findByRole('button', { name: 'J’ai fini' }))
  const sheet = within(await screen.findByRole('dialog', { name: 'Exercice' }))
  await user.click(sheet.getByRole('button', { name: 'Réussi' }))
  await user.click(sheet.getByRole('button', { name: 'Seul' }))
  await user.click(sheet.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(async () => expect(await db.attempts.toArray()).toMatchObject([{ targetId: 'd0', chapterId: 'c0', result: 'reussi' }]))
  cleanup()
  open('/')
  await screen.findByRole('heading', { level: 1 })
  await waitFor(() => expect(screen.queryByText(/Pour ne pas rouiller/)).toBeNull())
})
