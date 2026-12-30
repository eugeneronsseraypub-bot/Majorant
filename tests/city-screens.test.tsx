// @vitest-environment jsdom
/** La ville à l'écran : fonder, construire, décider, ouvrir un coffre. Le dessin lui-même se vérifie dans un navigateur. */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { deleteAllData } from '../src/backup/backup-service'
import { markReport, spendTime, VISIT_SECONDS } from '../src/data/city-visit-store'
import { db } from '../src/data/db'
import { startFocus } from '../src/data/focus-store'
import { firstCity } from '../src/planning/city-rules'
import { rankGain } from '../src/planning/city-rank'
import { App } from '../src/ui/App'
import { attempt, chapter, skill, subject } from './factories'

const today = '2027-01-05'
const user = userEvent.setup()
const open = (path: string) => {
  window.location.hash = `#${path}`
  return render(<App />)
}
const press = async (name: string | RegExp) => user.click(await screen.findByRole('button', { name }))
const found = (date: string) => db.city.add({ id: 'fondation', kind: 'fondation', date, createdAt: `${date}T07:00:00.000Z`, updatedAt: `${date}T07:00:00.000Z` })
const work = (date: string, minutes: number) => db.attempts.add(attempt({ date, minutes, createdAt: `${date}T16:00:00.000Z` }))

// L'écran ne se charge qu'à l'ouverture : sur un ordinateur occupé, la première attente serait trop courte.
beforeAll(() => import('../src/ui/screens/CityScreen'))
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${today}T19:00:00`))
  HTMLCanvasElement.prototype.getContext = () => null
  localStorage.clear()
  await deleteAllData()
  await db.subjects.add(subject({ id: 's' }))
  await db.chapters.add(chapter({ id: 'c', subjectId: 's', title: 'Suites' }))
  await db.skills.bulkAdd(['a', 'b', 'd', 'e'].map((id) => skill({ id, chapterId: 'c' })))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('se fonde depuis Progression', async () => {
  open('/progression')
  await user.click(await screen.findByRole('link', { name: /Ma ville.*À fonder/ }))
  await press('Fonder ma ville')
  expect(await screen.findByRole('navigation', { name: 'Ville' })).toBeTruthy()
  expect(await db.city.count()).toBe(1)
  // Le jeu prend tout l'écran : pas d'onglets autour.
  expect(screen.queryByRole('navigation', { name: 'Navigation principale' })).toBeNull()
})

it('construit sur un terrain libre, améliore, puis démolit en deux appuis', async () => {
  await found(today)
  open('/ville')
  await press('Terrain 3 : libre')
  await press(/^Immeuble ?450 pièces/)
  await press('Terrain 3 : Immeuble, niveau 1')
  const sheet = await screen.findByRole('dialog', { name: 'Immeuble' })
  expect(within(sheet).getByRole('button', { name: /Passer au niveau 2/ })).toHaveProperty('disabled', true)
  expect(within(sheet).getByText(/Il te manque 230 pièces/)).toBeTruthy()
  await user.click(within(sheet).getByRole('button', { name: 'Démolir' }))
  await user.click(within(sheet).getByRole('button', { name: 'Démolir et récupérer 180 pièces' }))
  expect(await screen.findByRole('button', { name: 'Terrain 3 : libre' })).toBeTruthy()
})

it('dit quel chapitre ouvre le prochain terrain', async () => {
  await found(today)
  await db.attempts.bulkAdd(['a', 'b', 'd'].map((id) => attempt({ id: `p-${id}`, skillIds: [id], date: '2027-01-02', createdAt: '2027-01-02T10:00:00.000Z' })))
  open('/ville')
  await press('Terrain 10 : fermé')
  expect(await screen.findByRole('link', { name: /Suites.*1 compétence à prouver/ })).toBeTruthy()
})

it('se vide au doigt : le premier appui ramasse, le second ouvre le bâtiment', async () => {
  await found(today)
  await work(today, 90)
  open('/ville')
  await press('Terrain 1 : Immeuble, niveau 1')
  const sheet = await screen.findByRole('dialog', { name: 'Immeuble' })
  await user.click(await within(sheet).findByRole('button', { name: /^Ramasser \d+ pièces$/ }))
  await waitFor(async () => expect((await db.city.toArray()).find((m) => m.kind === 'recolter')).toMatchObject({ plots: [0] }))
  await waitFor(() => expect(within(sheet).queryByRole('button', { name: /^Ramasser/ })).toBeNull())
})

it('fête un nouveau niveau une seule fois', async () => {
  await found('2027-01-04')
  markReport('2027-01-04')
  const state = { ...firstCity(), rank: undefined }
  state.plots = state.plots.map((p) => ({ ...p, level: 3 }))
  await db.city.add({ id: 'jour-2027-01-04', kind: 'jour', date: '2027-01-04', minutes: 0, goal: 0, state, createdAt: `${today}T05:00:00.000Z`, updatedAt: `${today}T05:00:00.000Z` })
  open('/ville')
  const sheet = await screen.findByRole('dialog', { name: 'Niveau 3' })
  expect(within(sheet).getByText(`+${[2, 3].reduce((sum, rank) => sum + rankGain(rank).coins, 0)} pièces`)).toBeTruthy()
  expect(within(sheet).getByText('Un terrain ouvert')).toBeTruthy()
  await press('Continuer')
  cleanup()
  open('/ville')
  await screen.findByRole('navigation', { name: 'Ville' })
  expect(screen.queryByRole('dialog', { name: /^Niveau/ })).toBeNull()
})

it('raconte la nuit une seule fois, puis attend une décision', async () => {
  await found('2027-01-04')
  await work('2027-01-04', 200)
  open('/ville')
  expect(await screen.findByRole('dialog', { name: 'Cette nuit' })).toBeTruthy()
  await press('Voir ma ville')
  await press('Devoirs')
  const sheet = await screen.findByRole('dialog', { name: 'Devoirs' })
  const title = within(sheet).getByText('À décider aujourd’hui')
  const [choice] = within(title.closest('section')!).getAllByRole('button').filter((b) => !(b as HTMLButtonElement).disabled)
  await user.click(choice!)
  await waitFor(async () => expect((await db.city.toArray()).some((m) => m.kind === 'decision')).toBe(true))
  await waitFor(() => expect(within(sheet).queryByText('À décider aujourd’hui')).toBeNull())
  cleanup()
  open('/ville')
  await screen.findByRole('navigation', { name: 'Ville' })
  expect(screen.queryByRole('dialog', { name: 'Cette nuit' })).toBeNull()
})

it('ouvre le coffre du soir, puis pose le bâtiment offert', async () => {
  await found(today)
  await work(today, 190)
  open('/ville')
  await press('Coffre')
  const sheet = screen.getByRole('dialog', { name: 'Coffre du soir' })
  expect(within(sheet).getByText('3 h').closest('li')!.getAttribute('aria-current')).toBe('step')
  await user.click(within(sheet).getByRole('button', { name: 'Ouvrir' }))
  expect((await within(sheet).findByRole('status')).textContent).toContain('+550 pièces')
  await waitFor(() => expect(within(sheet).getByText('Ouvert. Ce que tu travailles encore s’y ajoute tout seul.')).toBeTruthy())
  await user.click(within(sheet).getByRole('button', { name: 'Poser mon bâtiment offert' }))
  const choice = await screen.findByRole('dialog', { name: 'Construire' })
  expect(within(choice).getAllByText('Offert')).toHaveLength(4)
  await user.click(within(choice).getByRole('button', { name: /Étable/ }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Construire' })).toBeNull())
  expect((await db.city.toArray()).filter((m) => m.kind === 'coffre' || m.kind === 'poser')).toMatchObject([{ kind: 'poser', building: 'etable', plot: 2, date: today }, { kind: 'coffre', date: today }])
  expect(screen.queryByRole('button', { name: 'Un bâtiment offert à poser' })).toBeNull()
})

it('compte un travail oublié pour la veille, sans rien prouver', async () => {
  await found('2027-01-04')
  markReport('2027-01-04')
  open('/ville')
  await press('Ma ville')
  await press('Noter un travail oublié')
  await press('Enregistrer')
  await waitFor(async () => expect(await db.tasks.count()).toBe(1))
  const [task] = await db.tasks.toArray()
  expect(new Date(task!.completedAt!).getDate()).toBe(4)
  expect(task).toMatchObject({ status: 'termine', spentMinutes: 60, plannedFor: '2027-01-04' })
  expect(await db.attempts.count()).toBe(0)
})

it('vend du métal quand une gare tourne', async () => {
  await found('2027-01-04')
  markReport('2027-01-04')
  await work(today, 90)
  const state = { ...firstCity(), metal: 60 }
  state.plots.push({ n: 2, kind: 'gare', level: 1, wear: 0, mode: 'priorite', paid: { coins: 0, metal: 0 } })
  await db.city.add({ id: 'jour-2027-01-04', kind: 'jour', date: '2027-01-04', minutes: 0, goal: 0, state, createdAt: `${today}T05:00:00.000Z`, updatedAt: `${today}T05:00:00.000Z` })
  open('/ville')
  await press('Échanges')
  const sheet = await screen.findByRole('dialog', { name: 'Échanges' })
  await user.click(within(sheet).getAllByRole('button', { name: /^Vendre 10/ })[0]!)
  await waitFor(async () => expect((await db.city.toArray()).find((m) => m.kind === 'commerce')).toMatchObject({ good: 'metal', quantity: -10 }))
  expect(await within(sheet).findByText(/Encore 0|Encore \d+ à échanger|trains sont pleins/)).toBeTruthy()
})

it('reste fermée pendant un chrono', async () => {
  await found(today)
  startFocus({ key: 'task:x', title: 'TD', method: '', minutes: 30, back: '/' })
  open('/ville')
  expect(await screen.findByRole('link', { name: 'Reprendre le travail' })).toBeTruthy()
  expect(screen.queryByRole('navigation', { name: 'Ville' })).toBeNull()
})

it('rappelle les dix minutes une seule fois par jour', () => {
  expect(spendTime(today, VISIT_SECONDS - 1)).toBe(false)
  expect(spendTime(today, 1)).toBe(true)
  expect(spendTime(today, 60)).toBe(false)
  expect(spendTime('2027-01-06', 60)).toBe(false)
})
