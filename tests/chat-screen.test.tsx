// @vitest-environment jsdom
/** Écran du chat : question envoyée depuis un exercice, attente, réponse signalée puis lue. Le trajet réel est testé dans chat.test.ts. */
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { loadDemo } from '../src/data/demo'
import { relayDb } from '../src/data/relay-db'
import { toISODate } from '../src/domain/dates'
import { connectRelay } from '../src/relay/relay-service'
import { App } from '../src/ui/App'

let sent: { subject: string; text: string; id: string }[]
let answered: boolean

beforeEach(async () => {
  await deleteAllData()
  await relayDb.link.clear()
  await relayDb.messages.clear()
  sent = []
  answered = false
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/appairage')) return Response.json({ appareil: 'd1' })
    if (url.endsWith('/questions')) {
      sent.push(JSON.parse(String(init?.body)) as (typeof sent)[number])
      return Response.json({ etat: 'attente' })
    }
    if (url.includes('/reponses')) return Response.json({ reponses: answered && url.endsWith('apres=0') ? [{ seq: 1, question: sent[0]!.id, text: 'Ligne 2 : le signe est faux. On a $u_n \\le 2$, et $\\commandeInconnue$.', createdAt: new Date().toISOString() }] : [] })
    return Response.json({ actions: [] })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('n’affiche aucun accès au chat sans relais, et explique comment l’activer', async () => {
  window.location.hash = '#/'
  render(<App />)
  await screen.findByRole('heading', { level: 1, name: 'Aujourd’hui' })
  expect(screen.queryByRole('link', { name: 'Demander à Claude' })).toBeNull()
  cleanup()
  window.location.hash = '#/assistant'
  render(<App />)
  expect(await screen.findByText('Aucune IA n’est connectée')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Envoyer' })).toBeNull()
})

it('envoie une réponse à un exercice, attend, puis signale et affiche la correction', async () => {
  await loadDemo(toISODate(new Date()))
  await connectRelay('https://relais.test#bon', 'iPhone')
  const exercise = (await db.exercises.filter((e) => e.title === 'TD Suites, exercice 1').first())!
  window.location.hash = `#/chapitre/${exercise.chapterId}?vue=exercices`
  render(<App />)
  await userEvent.click(await screen.findByRole('button', { name: /TD Suites, exercice 1/ }))
  await userEvent.click(await screen.findByRole('button', { name: 'Montrer ma réponse à Claude' }))
  const field = await screen.findByLabelText('Ta réponse ou ta question')
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Envoyer' }).disabled).toBe(true)
  await userEvent.type(field, 'La suite est')
  // Aller vérifier son cours ne fait pas perdre la question commencée.
  await userEvent.click(screen.getByRole('link', { name: 'Travail' }))
  await screen.findByRole('heading', { level: 1, name: 'Travail' })
  window.history.back()
  await userEvent.type(await screen.findByDisplayValue('La suite est'), ' décroissante.')
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
  expect(await screen.findByText('Claude réfléchit…')).toBeTruthy()
  expect(sent).toMatchObject([{ text: 'La suite est décroissante.', subject: expect.stringContaining('TD Suites, exercice 1') as string }])
  // L'exercice joint ne reste pas collé à la question suivante.
  expect(await screen.findByLabelText('Ta question')).toBeTruthy()

  await userEvent.click(screen.getAllByRole('link', { name: 'Aujourd’hui' })[0]!)
  await screen.findByRole('heading', { level: 1, name: 'Aujourd’hui' })
  answered = true
  window.dispatchEvent(new Event('online'))
  await userEvent.click(await screen.findByText(/^Claude a répondu : /))
  const reply = await screen.findByText(/Ligne 2 : le signe est faux/)
  // La formule est composée ; une formule mal écrite reste lisible telle quelle.
  await waitFor(() => expect(reply.parentElement!.querySelectorAll('.katex')).toHaveLength(1))
  expect(screen.getByText('\\commandeInconnue')).toBeTruthy()
  await waitFor(async () => expect(await relayDb.messages.filter((m) => m.unread).count()).toBe(0))
  // Une correction n'est pas un essai : la maîtrise ne change que par le résultat que l'étudiant enregistre.
  expect(await db.attempts.filter((a) => a.targetId === exercise.id && !a.demo).count()).toBe(0)

  await userEvent.click(screen.getByRole('button', { name: 'Effacer la conversation' }))
  await userEvent.click(screen.getByRole('button', { name: 'Effacer de cet appareil ?' }))
  await waitFor(() => expect(screen.queryByText(/Ligne 2 : le signe est faux/)).toBeNull())
})

it('garde la conversation de Jarvis à part, et montre l’humeur qu’il a choisie', async () => {
  await connectRelay('https://relais.test#code-de-connexion-de-test', 'iPhone')
  window.location.hash = '#/jarvis'
  render(<App />)
  expect(await screen.findByRole('heading', { level: 1, name: 'Jarvis' })).toBeTruthy()
  expect(screen.getAllByRole('img', { name: /^Jarvis, / }).length).toBeGreaterThan(0)
  await userEvent.click(await screen.findByRole('button', { name: 'Qu’est-ce que je dois faire maintenant ?' }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]!.subject).toMatch(/^Conversation avec Jarvis/)
  const asked = await relayDb.messages.toArray()
  expect(asked.map((m) => m.thread)).toEqual(['jarvis'])
  await relayDb.messages.add({ ...asked[0]!, id: 'r:1', author: 'claude', text: '[humeur:fier] Trois soirs de suite, bravo.', status: null, unread: false })
  expect(await screen.findByText('Trois soirs de suite, bravo.')).toBeTruthy()
  expect(screen.getByRole('img', { name: 'Jarvis, fier de toi' })).toBeTruthy()
  expect(screen.queryByText(/\[humeur/)).toBeNull()

  // « Demander à Claude » ne la liste pas parmi les discussions de travail.
  cleanup()
  window.location.hash = '#/assistant'
  render(<App />)
  await screen.findByRole('heading', { level: 1, name: 'Demander à Claude' })
  expect(screen.queryByText(/Discussions par tâche/)).toBeNull()
  expect(screen.queryByText('Trois soirs de suite, bravo.')).toBeNull()
})
