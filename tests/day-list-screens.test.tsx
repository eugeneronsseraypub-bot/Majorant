// @vitest-environment jsdom
/** La liste unique à l'écran : choisir sa matière, choisir un exercice, retrouver celui de Jarvis, voir ce qui est fait. */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { loadFocus } from '../src/data/focus-store'
import { relayDb, type ChatMessage } from '../src/data/relay-db'
import { connectRelay } from '../src/relay/relay-service'
import { App } from '../src/ui/App'
import { chapter, exercise, skill, subject } from './factories'

const user = userEvent.setup()
const open = (path: string) => {
  window.location.hash = `#${path}`
  return render(<App />)
}
const press = async (name: string | RegExp) => user.click(await screen.findByRole('button', { name }))

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-01-05T17:00:00'))
  localStorage.clear()
  await deleteAllData()
  await Promise.all([relayDb.link.clear(), relayDb.messages.clear(), relayDb.threads.clear()])
  await db.subjects.bulkAdd([subject({ id: 'm', name: 'Maths', weight: 9 }), subject({ id: 'p', name: 'Physique', weight: 1 })])
  const titles = { m1: 'Suites', p1: 'M1. Cinématique' }
  await db.chapters.bulkAdd(Object.entries(titles).map(([id, title], order) => chapter({ id, title, order, subjectId: id[0]!, status: 'en_cours' })))
  await db.skills.bulkAdd(Object.keys(titles).map((id) => skill({ id: `k-${id}`, chapterId: id, label: `Savoir-faire ${id}` })))
  await db.exercises.bulkAdd(Object.keys(titles).flatMap((id) => [1, 2].map((n) => exercise({ id: `${id}-${n}`, chapterId: id, title: `TD ${id}, exercice ${n}`, skillIds: [`k-${id}`], statement: 'Établir la relation.', targetMinutes: 20 }))))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('montre à l’accueil une seule chose par matière, et rien d’autre', async () => {
  open('/')
  const lead = within(await screen.findByRole('region', { name: 'En priorité' }))
  expect(lead.getByRole('heading', { name: 'TD m1, exercice 1' })).toBeTruthy()
  const second = within(screen.getByRole('region', { name: 'Physique' }))
  expect(second.getByRole('heading', { name: 'TD p1, exercice 1' })).toBeTruthy()
  expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(2)
  expect(screen.queryByRole('checkbox')).toBeNull()
  await user.click(second.getByRole('button', { name: 'Commencer l’exercice' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'TD p1, exercice 1' })).toBeTruthy()
  // Ce qui est commencé passe en haut.
  cleanup()
  open('/')
  expect(within(await screen.findByRole('region', { name: 'En priorité' })).getByRole('button', { name: 'Reprendre' })).toBeTruthy()
  expect(screen.getByRole('region', { name: 'Maths' })).toBeTruthy()
})

it('met la matière choisie en premier, puis revient à l’ordre habituel', async () => {
  open('/liste')
  const chips = within(await screen.findByRole('group', { name: 'Matière à travailler en premier' }))
  await user.click(chips.getByRole('button', { name: 'Physique' }))
  await waitFor(() => expect(chips.getByRole('button', { name: 'Physique' }).getAttribute('aria-pressed')).toBe('true'))
  await user.click(screen.getByRole('link', { name: 'Aujourd’hui' }))
  expect(within(await screen.findByRole('region', { name: 'En priorité' })).getByRole('heading', { name: 'TD p1, exercice 1' })).toBeTruthy()
  await user.click(screen.getByRole('link', { name: /^Toute ma liste/ }))
  await press('Tout')
  await waitFor(async () => expect((await db.settings.get('app'))?.focus).toBeNull())
})

it('réunit tous les exercices, et celui qu’on ajoute arrive en haut de la liste', async () => {
  open('/liste')
  await user.click(await screen.findByRole('link', { name: 'Choisir un exercice' }))
  await screen.findByRole('heading', { level: 1, name: 'Choisir un exercice' })
  await user.click(await screen.findByRole('button', { name: /Cinématique/ }))
  expect(screen.getByRole('button', { name: /^TD p1, exercice 2/ })).toBeTruthy()
  // Recherche par compétence, sans accents ni majuscules exactes.
  await user.type(screen.getByRole('searchbox', { name: 'Rechercher un exercice' }), 'savoir P1')
  expect(await screen.findByRole('heading', { name: '2 exercices' })).toBeTruthy()
  await press('Ajouter à ma liste : TD p1, exercice 2')
  expect(await screen.findByRole('button', { name: 'Retirer de ma liste : TD p1, exercice 2' })).toBeTruthy()
  await user.click(screen.getByRole('link', { name: /Aujourd’hui/ }))
  expect(within(await screen.findByRole('region', { name: 'En priorité' })).getByRole('heading', { name: 'TD p1, exercice 2' })).toBeTruthy()
  expect(screen.getByText(/Choisi par toi, M1. Cinématique/)).toBeTruthy()
})

it('montre tout quand la matière de l’adresse n’existe plus', async () => {
  open('/exercices?matiere=disparue')
  expect(await screen.findByRole('button', { name: /Suites/ })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Tout' }).getAttribute('aria-pressed')).toBe('true')
})

it('ouvre un exercice, l’ajoute ou le commence, et revient d’où il vient', async () => {
  open('/chapitre/p1?vue=exercices')
  await press(/^TD p1, exercice 2/)
  let sheet = within(await screen.findByRole('dialog', { name: 'Exercice' }))
  await user.click(sheet.getByRole('button', { name: 'Ajouter à ma liste' }))
  expect(await sheet.findByText('Dans ta liste. Choisi par toi.')).toBeTruthy()
  await user.click(sheet.getByRole('button', { name: 'Fermer' }))
  expect(await screen.findByText('Dans ta liste')).toBeTruthy()
  await press(/^TD p1, exercice 2/)
  sheet = within(await screen.findByRole('dialog', { name: 'Exercice' }))
  await user.click(sheet.getByRole('button', { name: 'Commencer' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'TD p1, exercice 2' })).toBeTruthy()
  expect(loadFocus()).toMatchObject({ key: 'exercise:p1-2', back: '/chapitre/p1?vue=exercices' })
})

it('garde la trace de l’exercice fait, et le retire de la liste', async () => {
  await db.exercises.update('p1-2', { picked: { at: '2027-01-05T15:00:00.000Z', by: 'etudiant' } })
  open('/')
  await press('Détails : TD p1, exercice 2')
  const sheet = within(await screen.findByRole('dialog', { name: 'Exercice' }))
  await user.click(sheet.getByRole('button', { name: 'Réussi' }))
  await user.click(sheet.getByRole('button', { name: 'Seul' }))
  await user.click(sheet.getByRole('button', { name: 'Enregistrer' }))
  // La matière montre ce qui est fait, puis la suite.
  expect(await screen.findByText('1 fait')).toBeTruthy()
  await user.click(screen.getByRole('link', { name: /^Toute ma liste/ }))
  // Aucune durée saisie : la page ne dit pas pour autant « rien de noté ».
  expect(await screen.findByText('exercice fait, sans durée notée')).toBeTruthy()
  await user.click(await screen.findByText('Fait aujourd’hui (1)'))
  expect(await screen.findByRole('button', { name: /^TD p1, exercice 2.*Réussi/ })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Détails : TD p1, exercice 2' })).toBeNull()
})

it('montre sous la réponse de Claude l’exercice qu’il a mis dans la liste', async () => {
  const actions = [{ seq: 1, id: 'a-1', createdAt: '2027-01-05T15:55:00.000Z', type: 'lister_exercice', exercise: { title: 'Bille lancée du toit', chapter: 'M1. Cinématique', skill: 'Savoir-faire p1', statement: 'Une bille est lancée.', solution: 'On intègre.', stage: 'application', minutes: 15, question: 'q-1' } }]
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/appairage')) return Response.json({ appareil: 'd1' })
    if (url.endsWith('/reponses?apres=0')) return Response.json({ reponses: [{ seq: 1, question: 'q-1', text: 'Fais maintenant « Bille lancée du toit ».', createdAt: '2027-01-05T15:56:00.000Z' }] })
    if (url.endsWith('/actions?apres=0')) return Response.json({ actions })
    return Response.json(url.includes('/reponses') ? { reponses: [] } : { actions: [] })
  })
  await connectRelay('https://relais.test#bon', 'iPhone')
  const asked: ChatMessage = { id: 'q-1', author: 'moi', thread: 'competence:k-p1', context: '', text: 'Un autre ?', subject: null, photos: [], createdAt: '2027-01-05T15:50:00.000Z', status: 'attente', sentAt: null, error: '', unread: false }
  await relayDb.messages.add(asked)
  await relayDb.threads.add({ id: 'competence:k-p1', title: 'Savoir-faire p1', updatedAt: asked.createdAt })
  open('/assistant/competence%3Ak-p1')
  expect(await screen.findByText('Bille lancée du toit')).toBeTruthy()
  expect(screen.getByText('Dans ta liste du jour')).toBeTruthy()
  await press('Ouvrir l’exercice')
  const sheet = within(await screen.findByRole('dialog', { name: 'Exercice' }))
  expect(sheet.getByText('Une bille est lancée.')).toBeTruthy()
  expect(sheet.getByText('Dans ta liste. Proposé par Jarvis.')).toBeTruthy()
  cleanup()
  open('/')
  expect(within(await screen.findByRole('region', { name: 'En priorité' })).getByRole('heading', { name: 'Bille lancée du toit' })).toBeTruthy()
  cleanup()
  open('/chapitre/p1')
  expect(within(await screen.findByRole('region', { name: 'Prochain exercice' })).getByRole('heading', { name: 'Bille lancée du toit' })).toBeTruthy()
})
