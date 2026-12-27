// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { loadDemo } from '../src/data/demo'
import { toISODate } from '../src/domain/dates'
import { App } from '../src/ui/App'

const user = userEvent.setup()

beforeEach(async () => {
  await deleteAllData()
  window.location.hash = '#/'
})
afterEach(cleanup)

it('démarre vide, propose les matières, puis fait vivre une tâche de bout en bout', async () => {
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Ajouter les matières de PCSI' }))
  // L'écran, pas la base : l'affichage suit l'écriture avec un léger décalage.
  await screen.findByText('Rien à faire pour l’instant')
  expect(await db.subjects.count()).toBe(7)

  await user.click(screen.getAllByRole('button', { name: 'Ajouter une tâche' })[0]!)
  await user.type(screen.getByLabelText('Quoi faire'), 'TD 4, exercice 2')
  await user.selectOptions(screen.getByLabelText('Matière'), 'Mathématiques')
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

  const hero = await screen.findByRole('region', { name: 'En priorité' })
  expect(within(hero).getByRole('heading', { name: 'TD 4, exercice 2' })).toBeTruthy()
  await user.click(within(hero).getByRole('button', { name: 'Commencer' }))
  // La mission s'ouvre seule à l'écran, avec son minuteur.
  expect(await screen.findByRole('timer')).toBeTruthy()
  expect((await db.tasks.toArray())[0]).toMatchObject({ status: 'en_cours' })
  await user.click(screen.getByRole('button', { name: 'Terminer' }))
  await user.click(await screen.findByRole('link', { name: 'Retour à l’accueil' }))

  expect(await screen.findByRole('heading', { name: 'Le programme est vide. Pas ta journée.' })).toBeTruthy()
  await user.click(screen.getByRole('link', { name: 'Toute ma liste' }))
  expect(await screen.findByText('Fait aujourd’hui (1)')).toBeTruthy()
  expect((await db.tasks.toArray())[0]).toMatchObject({ status: 'termine' })
})

it('crée un chapitre, puis ne fait monter la maîtrise que par un exercice réussi', async () => {
  window.location.hash = '#/matieres'
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Créer une matière' }))
  await user.type(screen.getByLabelText('Nom'), 'Maths')
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await user.click(await screen.findByRole('link', { name: /Maths/ }))
  await user.click(await screen.findByRole('button', { name: 'Ajouter' }))
  await user.type(screen.getByLabelText('Titre'), 'Suites')
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await user.click(await screen.findByRole('link', { name: /Suites/ }))
  await screen.findByRole('heading', { name: 'Suites', level: 1 })
  await user.click(screen.getByRole('button', { name: 'Ajouter une compétence' }))
  await user.type(screen.getByLabelText('Je sais…'), 'Encadrer')
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

  // Aucun exercice : le bilan dit lequel chercher, avec la compétence déjà cochée.
  const next = await screen.findByRole('region', { name: 'Prochain exercice' })
  await user.click(within(next).getByRole('button', { name: 'Ajouter un exercice' }))
  await user.type(screen.getByLabelText('Exercice'), 'TD 1, exercice 2')
  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Encadrer' }).checked).toBe(true)
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

  // Se dire « Maîtrisée » ne change rien au niveau mesuré.
  await user.click(await screen.findByRole('button', { name: /^Encadrer/ }))
  await user.click(screen.getByRole('button', { name: 'Maîtrisée' }))
  await waitFor(async () => expect((await db.skills.toArray())[0]!.level).toBe(4))
  await user.click(screen.getByRole('button', { name: 'Fermer' }))
  expect(screen.getByLabelText('Maîtrise non évaluée')).toBeTruthy()

  await user.click(await screen.findByRole('button', { name: 'Noter le résultat' }))
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect((await screen.findByRole('alert')).textContent).toContain('résultat')
  await user.click(screen.getByRole('button', { name: 'Réussi' }))
  await user.click(screen.getByRole('button', { name: 'Seul' }))
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect(await screen.findByLabelText('Maîtrise 50 %')).toBeTruthy()

  await user.click(screen.getByRole('button', { name: 'Suivi' }))
  await user.click(await screen.findByRole('button', { name: 'Terminé' }))
  expect(await screen.findByText('Révision : demain')).toBeTruthy()
})

it('ajoute des connaissances en série, les restitue et transforme un échec en erreur à revoir', async () => {
  await loadDemo(toISODate(new Date()))
  const target = (await db.chapters.filter((c) => c.title === 'Limites et continuité').first())!
  window.location.hash = `#/chapitre/${target.id}?vue=cours`
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Ajouter une connaissance' }))
  await user.type(screen.getByLabelText(/^Intitulé/), 'Limite finie{Enter}Continuité en un point')
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await user.click(await screen.findByRole('button', { name: /^Limite finie/ }))
  // Pas de jugement avant d'avoir comparé.
  expect(screen.queryByRole('button', { name: 'Exact' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Comparer' }))
  await user.click(screen.getByRole('button', { name: 'Exact' }))
  expect((await screen.findByRole('button', { name: /^Limite finie/ })).textContent).toContain('À confirmer')

  await user.click(screen.getByRole('button', { name: 'Exercices' }))
  await user.click(await screen.findByRole('button', { name: /^TD Limites, exercice 2/ }))
  await user.click(screen.getByRole('button', { name: 'Échoué' }))
  await user.click(screen.getByRole('button', { name: 'Seul' }))
  await user.selectOptions(screen.getByLabelText('Cause principale'), 'Calcul')
  await user.type(screen.getByLabelText('Ce qui n’a pas marché'), 'Factorisation fausse')
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await user.click(await screen.findByRole('button', { name: 'Suivi' }))
  expect(await screen.findByText('Factorisation fausse')).toBeTruthy()
})

it('refuse un créneau qui finit avant de commencer', async () => {
  window.location.hash = '#/semaine'
  render(<App />)
  await user.click((await screen.findAllByRole('button', { name: 'Ajouter un créneau' }))[0]!)
  await user.clear(screen.getByLabelText('Fin'))
  await user.type(screen.getByLabelText('Fin'), '07:00')
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect((await screen.findByRole('alert')).textContent).toContain('doit suivre')
  expect(await db.slots.count()).toBe(0)
})

it('note une erreur et ne montre la correction qu’à la demande', async () => {
  window.location.hash = '#/matieres/erreurs'
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Noter une erreur' }))
  await user.type(screen.getByLabelText('Ce que j’ai fait de faux'), 'Signe oublié')
  await user.type(screen.getByLabelText('Ce qu’il fallait faire'), 'Vérifier le signe')
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect(await screen.findByText('Signe oublié')).toBeTruthy()
  expect(screen.queryByText('Vérifier le signe')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Voir la correction' }))
  expect(screen.getByText('Vérifier le signe')).toBeTruthy()
})

it('ne supprime une tâche qu’après confirmation', async () => {
  window.location.hash = '#/travail'
  render(<App />)
  await user.click((await screen.findAllByRole('button', { name: 'Ajouter une tâche' }))[0]!)
  await user.type(screen.getByLabelText('Quoi faire'), 'À jeter')
  await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await user.click(await screen.findByRole('button', { name: /^À jeter/ }))
  await user.click(screen.getByRole('button', { name: 'Supprimer' }))
  expect(await db.tasks.count()).toBe(1)
  await user.click(screen.getByRole('button', { name: 'Confirmer la suppression' }))
  await waitFor(async () => expect(await db.tasks.count()).toBe(0))
})
