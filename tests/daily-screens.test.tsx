// @vitest-environment jsdom
/** Écrans du quotidien : mission, focus, bilan, repos, défis, personnalisation. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { loadFocus } from '../src/data/focus-store'
import { loadPrefs } from '../src/data/jarvis-store'
import { defaultPrefs } from '../src/pedagogy/mascot'
import { addDays, toISODate } from '../src/domain/dates'
import { App } from '../src/ui/App'
import { attempt, chapter, exercise, skill, slot, subject, task } from './factories'

// Mardi 5 janvier 2027, 18 h. Seule l'horloge est fixée : la base garde ses vrais délais.
const today = '2027-01-05'
const setTime = (time: string) => vi.setSystemTime(new Date(`${today}T${time}:00`))
const user = userEvent.setup()
const open = (route: string) => {
  window.location.hash = `#${route}`
  render(<App />)
}
const press = async (name: string | RegExp) => user.click(await screen.findByRole('button', { name }))

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  setTime('18:00')
  localStorage.clear()
  await deleteAllData()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('lance une tâche, la met en pause, la termine, puis propose la suite', async () => {
  await db.tasks.bulkAdd([task({ id: 'a', title: 'Fiche', dueDate: today, estimatedMinutes: 40 }), task({ id: 'b', title: 'Vocabulaire', dueDate: '2027-01-06', estimatedMinutes: 15 })])
  open('/')
  await press('Commencer')
  expect(await screen.findByRole('heading', { level: 1, name: 'Fiche' })).toBeTruthy()
  expect(screen.queryByRole('navigation', { name: 'Navigation principale' })).toBeNull()
  setTime('18:25')
  await press('Pause')
  expect(screen.getByRole('timer').textContent).toBe('25:00')
  setTime('18:40')
  await press('Continuer')
  // Revenir à l'accueil ne perd pas le minuteur.
  await user.click(screen.getByRole('link', { name: 'Réduire, le minuteur continue' }))
  await press('Reprendre')
  setTime('18:50')
  await press('Terminer')
  expect(await screen.findByText('Fiche, 35 min au minuteur.')).toBeTruthy()
  expect(await db.tasks.get('a')).toMatchObject({ status: 'termine', spentMinutes: 35 })
  expect(loadFocus()).toBeNull()
  expect(within(await screen.findByRole('region', { name: 'Ensuite' })).getByRole('heading', { name: 'Vocabulaire' })).toBeTruthy()
  await press('Commencer')
  expect(await screen.findByRole('heading', { level: 1, name: 'Vocabulaire' })).toBeTruthy()
})

it('chronomètre un exercice et reporte la durée dans le résultat', async () => {
  await db.subjects.add(subject({ id: 's' }))
  await db.chapters.add(chapter({ id: 'c', subjectId: 's', status: 'en_cours' }))
  await db.skills.add(skill({ id: 'k', label: 'Encadrer' }))
  await db.exercises.add(exercise({ id: 'x', title: 'TD 1', statement: 'Encadrer la suite.', targetMinutes: 20 }))
  open('/seance/k')
  await press('Commencer')
  expect(await screen.findByText('Encadrer la suite.')).toBeTruthy()
  setTime('18:12')
  await press('J’ai fini')
  await user.click(await screen.findByRole('button', { name: 'Réussi' }))
  await user.click(screen.getByRole('button', { name: 'Seul' }))
  await press('Enregistrer')
  expect(await screen.findByRole('heading', { level: 1, name: 'Encadrer' })).toBeTruthy()
  expect(await db.attempts.toArray()).toMatchObject([{ targetId: 'x', result: 'reussi', autonomy: 'seul', minutes: 12 }])
  expect(loadFocus()).toBeNull()
})

it('propose autre chose sans toucher au programme', async () => {
  await db.tasks.bulkAdd([task({ title: 'A', dueDate: today }), task({ title: 'B', dueDate: '2027-01-06' })])
  open('/')
  expect(within(await screen.findByRole('region', { name: 'En priorité' })).getByRole('heading', { name: 'A' })).toBeTruthy()
  await press('Autre chose')
  expect(await screen.findByRole('heading', { name: 'B' })).toBeTruthy()
  // Après la dernière, on revient à la première.
  await press('Autre chose')
  expect(within(await screen.findByRole('region', { name: 'En priorité' })).getByRole('heading', { name: 'A' })).toBeTruthy()
  // Rien n'a disparu : tout est dans la liste complète.
  await user.click(screen.getByRole('link', { name: 'Toute ma liste (2)' }))
  expect(await screen.findByRole('checkbox', { name: 'Terminer : A' })).toBeTruthy()
  expect(screen.getByRole('checkbox', { name: 'Terminer : B' })).toBeTruthy()
})

it('passe au repos le soir, sans enfermer', async () => {
  setTime('22:45')
  await db.slots.add(slot({ weekday: 3, start: '08:00', end: '12:00' }))
  await db.tasks.add(task({ title: 'A', dueDate: today }))
  open('/')
  const rest = await screen.findByRole('region', { name: 'Repos' })
  expect(rest.textContent).toContain('Demain : cours de 08:00 à 12:00.')
  await press('Continuer quand même')
  expect(await screen.findByRole('region', { name: 'En priorité' })).toBeTruthy()
})

it('repousse une tâche à demain depuis le bilan, sauf si elle est due aujourd’hui', async () => {
  await db.tasks.bulkAdd([task({ id: 'a', title: 'Due ce soir', dueDate: today }), task({ id: 'b', title: 'Peut attendre', plannedFor: today, dueDate: '2027-01-08' })])
  open('/bilan')
  expect(await screen.findByText('Aucune trace aujourd’hui.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Passer à demain : Due ce soir' })).toBeNull()
  await press('Passer à demain : Peut attendre')
  await waitFor(async () => expect(await db.tasks.get('b')).toMatchObject({ plannedFor: addDays(today, 1), dueDate: '2027-01-08' }))
  expect(await screen.findByText(/1 tâche repoussée/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Passer à demain : Peut attendre' })).toBeNull()
})

it('range le travail prévu dans le créneau libre du planning', async () => {
  await db.slots.bulkAdd([slot({ weekday: 2, start: '08:00', end: '10:00' }), slot({ weekday: 2, kind: 'etude', start: '18:30', end: '20:00' })])
  await db.tasks.add(task({ title: 'Fiche', dueDate: '2027-01-06', estimatedMinutes: 40 }))
  open('/semaine')
  expect(await screen.findByText('40 min de travail sur 1 h 30 disponibles.')).toBeTruthy()
  expect(screen.getByText('Déjà passé (1)')).toBeTruthy()
  await user.click(screen.getAllByRole('button', { name: /^Fiche/ })[0]!)
  expect(await screen.findByRole('dialog')).toBeTruthy()
})

it('laisse choisir le défi de la semaine', async () => {
  open('/progression/defis')
  await press('Changer de défi')
  await press(/Restituer 10 points de cours/)
  expect(await screen.findByRole('heading', { level: 2, name: 'Restituer 10 points de cours sans rien oublier' })).toBeTruthy()
  cleanup()
  open('/progression/defis')
  expect(await screen.findByRole('heading', { level: 2, name: 'Restituer 10 points de cours sans rien oublier' })).toBeTruthy()
})

it('change de thème et coupe les animations', async () => {
  open('/personnalisation')
  await waitFor(() => expect(document.documentElement.dataset).toMatchObject({ theme: 'sombre', animations: 'oui' }))
  await press('Clair')
  await user.click(screen.getByRole('checkbox', { name: 'Animations' }))
  await waitFor(() => expect(document.documentElement.dataset).toMatchObject({ theme: 'clair', animations: 'non' }))
  expect(localStorage.getItem('majorant-apparence')).toBe('clair')
})

it('montre la maîtrise sur la semaine, le mois et l’année', async () => {
  await db.subjects.add(subject({ id: 's' }))
  await db.chapters.add(chapter({ id: 'c', subjectId: 's' }))
  await db.skills.bulkAdd([skill({ id: 'k', label: 'Encadrer' }), skill({ id: 'l', label: 'Majorer' })])
  await db.attempts.bulkAdd([
    attempt({ date: '2026-10-12' }), attempt({ date: '2027-01-02', stage: 'intermediaire' }),
    attempt({ date: '2027-01-02', skillIds: ['l'], result: 'partiel', autonomy: 'indice' }),
  ])
  open('/progression')
  const overview = await screen.findByRole('region', { name: 'Vue d’ensemble' })
  expect(within(overview).getByRole('img', { name: 'Maîtrise : 50 %' })).toBeTruthy()
  expect(overview.textContent).toContain('+25 points en 7 jours')
  await press('Année')
  expect(within(overview).getByRole('img', { name: /oct\. 25 %, nov\. 25 %, déc\. 25 %, janv\. 50 %/ })).toBeTruthy()
  expect(overview.textContent).toContain('Premiers essais de cette période.')
  expect(screen.getByRole('heading', { name: 'Mes forces' }).closest('section')!.textContent).toContain('Encadrer')
  expect(screen.getByRole('heading', { name: 'Mes points à travailler' }).closest('section')!.textContent).toContain('Majorer')
})

it('change l’allure de Jarvis, règle son caractère, puis le remet à l’origine', async () => {
  open('/personnalisation')
  await press('Pi')
  fireEvent.change(await screen.findByRole('slider', { name: /Humour/ }), { target: { value: '2' } })
  expect(loadPrefs()).toMatchObject({ look: 'pi', humor: 2 })
  await press('Réinitialiser Jarvis')
  await press('Revenir au caractère d’origine ?')
  // L'allure est un choix à part : elle reste.
  expect(loadPrefs()).toEqual({ ...defaultPrefs, look: 'pi' })
})

it('ouvre le planning au lendemain depuis le repos', async () => {
  setTime('22:45')
  await db.slots.add(slot({ weekday: 3, start: '08:00', end: '12:00' }))
  await db.tasks.add(task({ title: 'A', dueDate: today }))
  open('/')
  await user.click(await screen.findByRole('link', { name: 'Voir mon planning de demain' }))
  expect(await screen.findByRole('heading', { level: 2, name: 'Mercredi 6 janvier' })).toBeTruthy()
})

it('n’ouvre pas de minuteur vide', async () => {
  open('/focus')
  expect(await screen.findByRole('heading', { level: 1, name: 'Aujourd’hui' })).toBeTruthy()
  expect(toISODate(new Date())).toBe(today)
})
