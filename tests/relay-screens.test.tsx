// @vitest-environment jsdom
/** Écrans du relais : connexion, tâche reçue signalée, déconnexion. Le relais lui-même est testé dans relay.test.ts. */
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { relayDb } from '../src/data/relay-db'
import { App } from '../src/ui/App'

const action = {
  id: 'a1', seq: 1, createdAt: '2027-01-04T06:00:00.000Z', type: 'creer_tache',
  task: { title: 'TD 8, exercice 3', kind: 'td', estimatedMinutes: 40, priority: 'normale', dueDate: null, plannedFor: null, notes: '' },
}
let calls: string[]

beforeEach(async () => {
  await deleteAllData()
  await relayDb.link.clear()
  calls = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push(url)
    if (url.endsWith('/appairage')) {
      const { code } = JSON.parse(String(init?.body)) as { code: string }
      return code === 'bon' ? Response.json({ appareil: 'd1' }) : Response.json({ erreur: 'Code de connexion incorrect.' }, { status: 403 })
    }
    if (url.endsWith('/widgets')) return Response.json(init?.method === 'POST' ? { jeton: 'a'.repeat(64) } : { widgets: null })
    return Response.json({ actions: url.endsWith('apres=0') ? [action] : [] })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('n’appelle rien sans relais, puis connecte, signale la tâche reçue et se déconnecte', async () => {
  window.location.hash = '#/reglages'
  render(<App />)
  const field = await screen.findByLabelText('Code de connexion', {}, { timeout: 5000 })
  expect(calls).toEqual([])

  await userEvent.type(field, 'https://relais.test#faux')
  await userEvent.click(screen.getByRole('button', { name: 'Connecter' }))
  expect(await screen.findByText('Code de connexion incorrect.')).toBeTruthy()
  await userEvent.clear(field)
  await userEvent.type(field, 'https://relais.test#bon')
  await userEvent.click(screen.getByRole('button', { name: 'Connecter' }))
  expect(await screen.findByText('Relais connecté.', { exact: false })).toBeTruthy()
  await waitFor(async () => expect(await db.tasks.count()).toBe(1))

  await userEvent.click(screen.getByRole('link', { name: 'Aujourd’hui' }))
  expect(await screen.findByText('Ajouté par Claude :')).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Vu' }))
  await waitFor(() => expect(screen.queryByText('Ajouté par Claude :')).toBeNull())
  expect(screen.getByRole('heading', { name: 'TD 8, exercice 3' })).toBeTruthy()

  await userEvent.click(screen.getAllByRole('link', { name: 'Réglages' })[0]!)
  await userEvent.click(await screen.findByRole('button', { name: 'Déconnecter cet appareil' }))
  await userEvent.click(screen.getByRole('button', { name: 'Confirmer la déconnexion ?' }))
  expect(await screen.findByLabelText('Code de connexion')).toBeTruthy()
  expect(await db.tasks.count()).toBe(1)
})

it('prépare le script des widgets, le copie, puis coupe l’accès', async () => {
  const user = userEvent.setup()
  window.location.hash = '#/reglages'
  render(<App />)
  expect(await screen.findByText('Les widgets passent par ton relais', { exact: false })).toBeTruthy()
  await user.type(await screen.findByLabelText('Code de connexion'), 'https://relais.test#bon')
  await user.click(screen.getByRole('button', { name: 'Connecter' }))

  await user.click(await screen.findByRole('button', { name: 'Préparer le script' }))
  await user.click(await screen.findByRole('button', { name: 'Copier le script' }))
  expect(await screen.findByText('Script copié. Colle-le dans Scriptable, étape 3.')).toBeTruthy()
  const copied = await navigator.clipboard.readText()
  expect(copied).toContain("const ADDRESS = 'https://relais.test'")
  expect(copied).toContain(`const TOKEN = '${'a'.repeat(64)}'`)

  // Copie refusée par le navigateur : le script s'affiche pour être copié à la main.
  vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('refusé'))
  await user.click(screen.getByRole('button', { name: 'Copier le script' }))
  expect((await screen.findByLabelText(/La copie est bloquée ici/)) as HTMLTextAreaElement).toHaveProperty('value', copied)

  await user.click(screen.getByRole('button', { name: 'Couper l’accès des widgets' }))
  await user.click(screen.getByRole('button', { name: 'Confirmer ?' }))
  expect(await screen.findByText('Accès coupé. Tu peux supprimer les widgets et le script.')).toBeTruthy()
  expect(calls).toContain('https://relais.test/widgets/arret')
  expect(screen.getByRole('button', { name: 'Préparer le script' })).toBeTruthy()
})
