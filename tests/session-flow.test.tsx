// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { loadFocus } from '../src/data/focus-store'
import { loadDemo } from '../src/data/demo'
import { addDays, toISODate } from '../src/domain/dates'
import { App } from '../src/ui/App'
import { chapter, exercise, knowledge, skill, subject } from './factories'

const user = userEvent.setup()
const today = toISODate(new Date())

const open = (route: string) => {
  window.location.hash = `#${route}`
  render(<App />)
}
const now = () => screen.findByRole('region', { name: 'Maintenant' })
const press = async (name: string | RegExp) => user.click(await screen.findByRole('button', { name }))
const report = async (result: string, autonomy: string) => {
  await user.click(screen.getByRole('button', { name: result }))
  await user.click(screen.getByRole('button', { name: autonomy }))
}

beforeEach(deleteAllData)
afterEach(cleanup)

const seed = async () => {
  await db.subjects.add(subject({ id: 's' }))
  await db.chapters.add(chapter({ id: 'c', subjectId: 's', status: 'en_cours' }))
  await db.knowledge.add(knowledge({ id: 'd', title: 'Théorème d’encadrement', kind: 'theoreme' }))
  await db.skills.bulkAdd([skill({ id: 'k', label: 'Encadrer une suite', knowledgeIds: ['d'] }), skill({ id: 'k2', label: 'Majorer' })])
  await db.exercises.bulkAdd([
    exercise({ id: 'q', title: 'Question 1', stage: 'comprehension' }),
    exercise({ id: 'a', title: 'Poly 1, exercice 1', skillIds: ['k', 'k2'], stage: 'intermediaire' }),
    exercise({ id: 'b', title: 'Poly 1, exercice 2', stage: 'intermediaire' }),
    exercise({ id: 'm', title: 'Poly 1, exercice 3', stage: 'difficile' }),
  ])
}

it('mène du cours à l’exercice, puis transforme un échec en correction', async () => {
  await seed()
  open('/seance/k')
  expect(await screen.findByRole('heading', { level: 1, name: 'Encadrer une suite' })).toBeTruthy()
  expect(within(await now()).getByRole('heading', { name: 'Théorème d’encadrement' })).toBeTruthy()
  await press('Restituer')
  await press('Comparer')
  await press('Exact')

  // La question facile est passée : on commence par un vrai exercice.
  expect(await within(await now()).findByRole('heading', { name: 'Poly 1, exercice 1' })).toBeTruthy()
  expect(screen.getByLabelText('Étape 1 sur 6, Cours, validée')).toBeTruthy()
  expect(screen.getByLabelText('Étape 3 sur 6, Application directe, passée')).toBeTruthy()
  await press('Noter le résultat')
  await report('Échoué', 'Seul')
  // Choisir la cause par son critère.
  await user.click(screen.getByText('Comment trancher ?'))
  await press(/Je savais le cours, mais/)
  expect(screen.getByLabelText<HTMLSelectElement>('Cause principale').value).toBe('methode')
  await user.type(screen.getByLabelText('Ce qui n’a pas marché'), 'Pas pensé à encadrer')
  await user.click(screen.getByRole('checkbox', { name: 'Majorer' }))
  await press('Enregistrer')

  // La séance enchaîne sur un autre exercice du même niveau, en rappelant l'erreur.
  const step = await now()
  expect(await within(step).findByRole('heading', { name: 'Poly 1, exercice 2' })).toBeTruthy()
  expect(within(step).getByText(/Pas pensé à encadrer/)).toBeTruthy()
  expect(screen.getByLabelText('Étape 4 sur 6, Intermédiaire, à reprendre')).toBeTruthy()
  expect((await db.errors.toArray())[0]).toMatchObject({ category: 'methode', skillIds: ['k'], stage: 'intermediaire' })

  await user.click(within(step).getByRole('button', { name: 'Noter le résultat' }))
  await report('Réussi', 'Seul')
  await press('Enregistrer')
  expect(await screen.findByLabelText('Étape 4 sur 6, Intermédiaire, validée')).toBeTruthy()
  expect((await db.errors.toArray())[0]).toMatchObject({ nextReviewOn: addDays(today, 3) })
  expect(screen.getByText(/À vérifier :/)).toBeTruthy()
  expect(within(await now()).getByRole('heading', { name: 'Poly 1, exercice 3' })).toBeTruthy()
  expect(screen.getByText('Fait aujourd’hui (3)')).toBeTruthy()
}, 20_000)

it('annonce la pause après deux échecs', async () => {
  await seed()
  await db.knowledge.clear()
  await db.skills.update('k', { knowledgeIds: [] })
  await db.exercises.delete('q')
  open('/seance/k')
  for (const title of ['Poly 1, exercice 1', 'Poly 1, exercice 2']) {
    expect(await within(await now()).findByRole('heading', { name: title })).toBeTruthy()
    await press('Noter le résultat')
    await report('Échoué', 'Seul')
    await user.selectOptions(screen.getByLabelText('Cause principale'), 'Calcul')
    await user.type(screen.getByLabelText('Ce qui n’a pas marché'), title)
    await press('Enregistrer')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  }
  expect(await screen.findByText('Pause')).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Maintenant' })).toBeNull()
  expect((await screen.findAllByText('2e erreur de ce type sur cette compétence')).length).toBe(1)
})

it('va de l’accueil à la séance quand le cours vient d’abord, et en revient', async () => {
  await seed()
  open('/')
  const hero = await screen.findByRole('region', { name: 'En priorité' })
  expect(within(hero).getByRole('heading', { name: /^Cours puis exercice\s: Encadrer une suite$/ })).toBeTruthy()
  await user.click(within(hero).getByRole('button', { name: 'Commencer la séance' }))
  await screen.findByRole('heading', { level: 1, name: 'Encadrer une suite' })
  await user.click(screen.getAllByRole('link', { name: 'Aujourd’hui' })[0]!)
  expect(await screen.findByRole('heading', { level: 1, name: 'Aujourd’hui' })).toBeTruthy()
})

it('annonce à l’accueil l’exercice exact, et le lance sans passer par la séance', async () => {
  await seed()
  await db.knowledge.clear()
  open('/')
  const hero = await screen.findByRole('region', { name: 'En priorité' })
  expect(within(hero).getByRole('heading', { name: 'Poly 1, exercice 1' })).toBeTruthy()
  expect(within(hero).getByText('Encadrer une suite')).toBeTruthy()
  await user.click(within(hero).getByRole('button', { name: 'Commencer l’exercice' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Poly 1, exercice 1' })).toBeTruthy()
  expect(loadFocus()).toMatchObject({ key: 'exercise:a', back: '/' })
})

it('relie une erreur de DS à une compétence et propose l’exercice qui la corrige', async () => {
  await seed()
  open('/matieres/erreurs')
  await press('Noter une erreur')
  await user.type(screen.getByLabelText('Ce que j’ai fait de faux'), 'Encadrement oublié')
  await user.selectOptions(screen.getByLabelText('Matière'), 'Maths')
  await user.selectOptions(screen.getByLabelText('Chapitre'), 'Suites')
  await user.selectOptions(screen.getByLabelText('Cause'), 'Calcul')
  await user.click(screen.getByRole('checkbox', { name: 'Encadrer une suite' }))
  await user.selectOptions(screen.getByLabelText('Niveau de l’exercice raté'), 'difficile')
  await press('Enregistrer')
  expect(await screen.findByText('À refaire sur un exercice.')).toBeTruthy()
  // Aucun bouton « Acquis » : un exercice peut trancher.
  await press('Voir la correction')
  expect(screen.queryByRole('button', { name: /^Acquis/ })).toBeNull()
  await press('S’exercer')
  expect(await screen.findByRole('heading', { name: 'Poly 1, exercice 3' })).toBeTruthy()
})

it('ouvre une séance de démonstration depuis le chapitre et la liste des compétences', async () => {
  await loadDemo(today)
  const target = (await db.chapters.filter((c) => c.title === 'Suites réelles').first())!
  open(`/chapitre/${target.id}`)
  const next = await screen.findByRole('region', { name: 'Prochain exercice' })
  expect(within(next).getByText(/Addition d’équivalents/)).toBeTruthy()
  await user.click(within(next).getByRole('link', { name: 'Séance guidée' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Manipuler les équivalents' })).toBeTruthy()
  cleanup()
  open('/matieres/competences')
  await user.click(await screen.findByRole('link', { name: /Démontrer que deux suites/ }))
  expect(await screen.findByLabelText('Étape 1 sur 6, Cours, validée')).toBeTruthy()
})

it('renvoie aux compétences si la séance n’existe plus', async () => {
  open('/seance/inconnue')
  expect(await screen.findByText('Aucune compétence suivie')).toBeTruthy()
})
