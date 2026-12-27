// @vitest-environment jsdom
/** Écran du chat : question envoyée depuis un exercice, attente, réponse signalée puis lue. Le trajet réel est testé dans chat.test.ts. */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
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
  await relayDb.threads.clear()
  localStorage.clear()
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
  await userEvent.click(await screen.findByRole('button', { name: 'Demander à Claude' }))
  const field = await screen.findByLabelText('Ta réponse ou ta question')
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Envoyer' }).disabled).toBe(true)
  await userEvent.type(field, 'La suite est')
  // Aller vérifier son cours ne fait pas perdre la question commencée.
  await userEvent.click(screen.getByRole('link', { name: 'Planning' }))
  await screen.findByRole('heading', { level: 1, name: 'Planning' })
  window.history.back()
  await userEvent.type(await screen.findByDisplayValue('La suite est'), ' décroissante.')
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
  expect(await screen.findByText('Claude réfléchit…')).toBeTruthy()
  expect(sent).toMatchObject([{ text: 'La suite est décroissante.', subject: expect.stringContaining('TD Suites, exercice 1') as string }])
  // L'exercice joint ne reste pas collé à la question suivante.
  expect(await screen.findByLabelText('Ta question')).toBeTruthy()

  await userEvent.click(screen.getAllByRole('link', { name: 'Accueil' })[0]!)
  await screen.findByRole('heading', { level: 1, name: 'Aujourd’hui' })
  answered = true
  window.dispatchEvent(new Event('online'))
  await userEvent.click(await screen.findByText(/^Claude a répondu : /))
  const reply = await screen.findByText(/Ligne 2 : le signe est faux/)
  // La formule est composée ; une formule mal écrite reste lisible telle quelle.
  await waitFor(() => expect(reply.parentElement!.querySelectorAll('.katex')).toHaveLength(1))
  expect(screen.getByText('\\commandeInconnue')).toBeTruthy()
  await waitFor(async () => expect(await relayDb.messages.filter((m) => m.unread).count()).toBe(0))
  // Une simple question n'est pas un essai : sans fiche, la maîtrise ne change pas.
  expect(await db.attempts.filter((a) => a.targetId === exercise.id && !a.demo).count()).toBe(0)

  // Rien ne traîne sous la saisie : tout le reste est derrière un seul bouton.
  expect(screen.queryByText(/passent par ton relais/)).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Options de la conversation' }))
  expect(screen.getByText(/passent par ton relais/)).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Effacer toutes les discussions' }))
  await userEvent.click(screen.getByRole('button', { name: 'Tout effacer de cet appareil ?' }))
  await waitFor(() => expect(screen.queryByText(/Ligne 2 : le signe est faux/)).toBeNull())
}, 15_000)

it('ouvre Travail sur le dernier message et Jarvis en haut, puis descend quand un message arrive', async () => {
  await connectRelay('https://relais.test#code-de-connexion-de-test', 'iPhone')
  const message = (id: string, thread: string) => ({ id, thread, author: 'moi' as const, text: `Message ${id}`, photos: [], subject: null, context: '', createdAt: new Date().toISOString(), sentAt: null, status: 'repondu' as const, error: '', unread: false })
  await relayDb.messages.bulkAdd([message('travail-1', ''), message('jarvis-1', 'jarvis')])
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 5000 })
  const scroll = vi.spyOn(window, 'scrollTo')
  const last = () => scroll.mock.calls.at(-1)
  window.location.hash = '#/assistant'
  render(<App />)
  expect(await screen.findByText('Message travail-1')).toBeTruthy()
  await waitFor(() => expect(last()).toEqual([0, 5000]))

  // Même avec un échange tout récent, Jarvis s'ouvre en haut.
  await userEvent.click(within(screen.getByRole('main')).getByRole('link', { name: 'Jarvis' }))
  expect(await screen.findByText('Message jarvis-1')).toBeTruthy()
  expect(last()).toEqual([0, 0])
  await relayDb.messages.add(message('jarvis-2', 'jarvis'))
  expect(await screen.findByText('Message jarvis-2')).toBeTruthy()
  await waitFor(() => expect(last()).toEqual([0, 5000]))
  scroll.mockRestore()
  Reflect.deleteProperty(document.documentElement, 'scrollHeight')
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
  await relayDb.messages.add({ ...asked[0]!, id: 'reponse-1', author: 'claude', text: '[humeur:fier] Trois soirs de suite, bravo.', status: null, unread: false })
  expect(await screen.findByText('Trois soirs de suite, bravo.')).toBeTruthy()
  expect(screen.getByRole('img', { name: 'Jarvis, fier de toi' })).toBeTruthy()
  expect(screen.queryByText(/\[humeur/)).toBeNull()

  // Le travail est juste à côté, sans rien de cette conversation.
  await userEvent.click(screen.getByRole('link', { name: 'Travail' }))
  await screen.findByRole('heading', { level: 1, name: 'Travail' })
  expect(screen.queryByText(/Retrouver un sujet/)).toBeNull()
  expect(screen.queryByText('Trois soirs de suite, bravo.')).toBeNull()
  // Le choix reste à l'écran, sous la saisie, des deux côtés : c'est le dernier élément de la page, et il colle en bas.
  const choice = () => within(screen.getByRole('main')).getByRole('navigation', { name: 'Rubriques' }).parentElement!
  const stays = () => {
    expect(choice().className).toMatch(/\bsticky\b/)
    expect(screen.getByRole('main').lastElementChild).toBe(choice())
  }
  stays()
  // Un brouillon commencé ici attend, le temps d'aller voir Jarvis.
  await userEvent.type(screen.getByRole('textbox', { name: 'Ta question' }), 'Pourquoi majorer ?')
  await userEvent.click(within(choice()).getByRole('link', { name: 'Jarvis' }))
  await screen.findByRole('heading', { level: 1, name: 'Jarvis' })
  stays()
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Ta question' }).value).toBe('')
  await userEvent.click(within(choice()).getByRole('link', { name: 'Travail' }))
  await screen.findByRole('heading', { level: 1, name: 'Travail' })
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Ta question' }).value).toBe('Pourquoi majorer ?')
  // L'onglet ramène au dernier côté regardé, ou à celui où une réponse attend.
  const tab = () => within(screen.getByRole('navigation', { name: 'Navigation principale' })).getByRole('link', { name: /^Jarvis/ })
  await waitFor(() => expect(tab().getAttribute('href')).toBe('#/assistant'))
  await relayDb.messages.update('reponse-1', { unread: true })
  await waitFor(() => expect(tab().getAttribute('href')).toBe('#/jarvis'))
  // L'ancienne adresse de cette conversation mène au même endroit.
  cleanup()
  window.location.hash = '#/assistant/jarvis'
  render(<App />)
  expect(await screen.findByText('Trois soirs de suite, bravo.')).toBeTruthy()
  expect(window.location.hash).toBe('#/jarvis')
})
