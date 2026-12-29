// @vitest-environment jsdom
/** Écrans : envoyer sa réponse, fiche remplie par Claude, dictée, conversation, chrono d'un exercice. Micro et voix sont simulés. */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { loadFocus } from '../src/data/focus-store'
import { relayDb } from '../src/data/relay-db'
import { connectRelay } from '../src/relay/relay-service'
import { App } from '../src/ui/App'
import { chapter, exercise, skill, subject } from './factories'

const mic = vi.hoisted(() => ({ onLevel: (_: number) => {}, stopped: 0, cancelled: 0 }))
vi.mock('../src/audio/recorder', () => ({
  MicError: class extends Error {},
  canRecord: () => true,
  openAudio: () => undefined,
  audioMode: () => undefined,
  record: async (onLevel: (level: number) => void) => {
    mic.onLevel = onLevel
    return { stop: async () => { mic.stopped++; return new Float32Array(16_000) }, cancel: () => { mic.cancelled++ } }
  },
}))
const spoken: { text: string; end: () => void }[] = []
vi.mock('../src/audio/speech', () => ({
  canSpeak: () => true,
  unlockSpeech: () => undefined,
  say: (text: string, end: () => void) => { spoken.push({ text, end }); return () => undefined },
}))

interface Sent { id: string; text: string; subject: string; thread: string; report?: boolean; voice?: boolean }
let sent: Sent[]
let answers: object[]
let actions: object[]
let ended: number
const heard = 'j’ai trouvé deux'

const user = userEvent.setup()
const press = async (name: string | RegExp) => user.click(await screen.findByRole('button', { name }))
const open = (hash: string) => {
  window.location.hash = `#${hash}`
  render(<App />)
}

beforeEach(async () => {
  await deleteAllData()
  await relayDb.link.clear()
  await relayDb.messages.clear()
  await relayDb.threads.clear()
  localStorage.clear()
  sent = []
  answers = []
  actions = []
  ended = 0
  spoken.length = 0
  mic.stopped = mic.cancelled = 0
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const after = Number(/apres=(\d+)/.exec(url)?.[1] ?? 0)
    if (url.endsWith('/appairage')) return Response.json({ appareil: 'd1' })
    if (url.endsWith('/dictee')) return Response.json({ texte: heard })
    if (url.endsWith('/conversation/fin')) {
      ended++
      return Response.json({})
    }
    if (url.endsWith('/questions')) {
      sent.push(JSON.parse(String(init?.body)) as Sent)
      return Response.json({ etat: 'attente' })
    }
    if (url.includes('/reponses')) return Response.json({ reponses: answers.slice(after) })
    return Response.json({ actions: actions.slice(after) })
  })
  await db.subjects.add(subject({ id: 's' }))
  await db.chapters.add(chapter({ id: 'c', subjectId: 's', status: 'en_cours' }))
  await db.skills.add(skill({ id: 'k', chapterId: 'c', label: 'Étudier une suite' }))
  await db.exercises.add(exercise({ id: 'x', chapterId: 'c', title: 'Suite récurrente, ex. 3', skillIds: ['k'], statement: 'Étudier la suite.', origin: 'genere', transcribed: true }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const reply = (question: string, text: string) => ({ seq: answers.length + 1, question, text, createdAt: new Date().toISOString() })
const correct = () => {
  const { id } = sent[0]!
  actions.push({ id: 'fiche-1', seq: 1, createdAt: new Date().toISOString(), type: 'remplir_fiche', report: { question: id, title: 'Suite récurrente, ex. 3', result: 'partiel', writing: null, cause: 'methode', mistake: 'Il fallait montrer que la suite converge.', correction: 'Croissante et majorée, donc convergente.', skills: [] } })
  answers.push(reply(id, 'Incomplet, ligne 2.'))
}

it('envoie la réponse depuis le chrono, puis montre la fiche remplie et propose une nouvelle version', async () => {
  await connectRelay('https://relais.test#bon', 'iPhone')
  localStorage.setItem('majorant-focus', JSON.stringify({ key: 'exercise:x', title: 'Suite récurrente, ex. 3', method: 'Cherche seul.', minutes: 25, back: '/', elapsed: 12 * 60_000, startedAt: Date.now() }))
  open('/focus')
  // L'énoncé est dans son cadre ; un contenu généré reste signalé, en une ligne.
  expect(within(await screen.findByRole('region', { name: 'Énoncé' })).getByText('Étudier la suite.')).toBeTruthy()
  expect(screen.getByText('Relevé par Claude, à vérifier')).toBeTruthy()
  await press('J’ai fini')
  // La fiche à la main reste possible, sans s'imposer.
  expect(screen.queryByRole('group', { name: 'Résultat' })).toBeNull()
  await press('Remplir la fiche moi-même')
  expect(await screen.findByRole('group', { name: 'Résultat' })).toBeTruthy()
  await press('Envoyer ma réponse')

  await user.type(await screen.findByLabelText('Ta réponse, ou ce qui t’a bloqué'), 'La limite vaut 2.')
  await press('Envoyer')
  expect(await screen.findByText('Indique si tu as travaillé seul.')).toBeTruthy()
  await press('Dicter')
  await press('Terminer la dictée')
  expect(await screen.findByDisplayValue(`La limite vaut 2. ${heard}`)).toBeTruthy()
  await user.click(within(screen.getByRole('group', { name: 'Tu l’as fait comment ?' })).getByRole('button', { name: 'Seul' }))
  expect(screen.getByLabelText<HTMLInputElement>('Durée réelle (min), si tu la connais').value).toBe('12')
  await press('Envoyer')

  // Dans la discussion de travail, pas dans celle de Jarvis.
  expect(await screen.findByRole('heading', { level: 1, name: 'Travail' })).toBeTruthy()
  expect(await screen.findByRole('link', { name: 'Étudier une suite' })).toBeTruthy()
  expect(loadFocus()).toBeNull()
  await waitFor(() => expect(sent).toMatchObject([{ report: true, thread: 'competence:k', text: `La limite vaut 2. ${heard}`, subject: expect.stringContaining('Compétences : Étudier une suite') as string }]))
  // Il reste là : rien ne l'invite à partir, et la suite n'apparaît pas avant la fiche.
  expect(await screen.findByText('Claude corrige : moins de trente secondes.')).toBeTruthy()
  expect(document.body.textContent).not.toMatch(/fermer l’application|quitter/i)
  expect(screen.queryByRole('region', { name: 'La suite' })).toBeNull()

  correct()
  const card = within(await screen.findByRole('region', { name: 'Fiche de l’exercice' }, { timeout: 8000 }))
  expect(await card.findByText('Il fallait montrer que la suite converge.')).toBeTruthy()
  expect(await db.attempts.toArray()).toMatchObject([{ result: 'partiel', autonomy: 'seul', minutes: 12, origin: 'genere' }])
  // Il peut encore chercher : ce qu'il fallait faire reste replié.
  expect(card.getByText('Voir ce qu’il fallait faire').closest('details')!.open).toBe(false)

  // La reprise passe avant ; il n'y a pas d'autre exercice ici, il peut en choisir un.
  expect(within(screen.getByRole('region', { name: 'La suite' })).getByRole('link', { name: 'Choisir un exercice' })).toBeTruthy()

  await press('Envoyer une nouvelle version')
  expect(within(await screen.findByRole('group', { name: 'Tu l’as fait comment ?' })).getByRole('button', { name: 'Avec aide' }).getAttribute('aria-pressed')).toBe('true')
  await press('Fermer')
  await press('Corriger la fiche')
  const mistake = await screen.findByLabelText<HTMLTextAreaElement>('Ce qui n’a pas marché')
  await user.clear(mistake)
  await user.type(mistake, 'J’ai oublié la convergence.')
  await press('Enregistrer')
  await waitFor(async () => expect((await db.errors.toArray()).map((e) => e.description)).toEqual(['J’ai oublié la convergence.']))
  await press('Retirer')
  await press('Retirer l’essai ?')
  expect(await screen.findByText('Fiche retirée')).toBeTruthy()
  expect(await db.attempts.count()).toBe(0)
}, 20_000)

it('garde les questions justes et n’attend que la suite', async () => {
  await connectRelay('https://relais.test#bon', 'iPhone')
  const fiche = (n: number, report: object) => actions.push({ id: `fiche-${n}`, seq: n, createdAt: new Date().toISOString(), type: 'remplir_fiche', report: { question: sent[n - 1]!.id, title: 'Suite récurrente, ex. 3', writing: null, cause: null, mistake: '', correction: '', skills: [], ...report } })
  const answerWith = async (text: string) => {
    await user.type(await screen.findByLabelText('Ta réponse, ou ce qui t’a bloqué'), text)
    const how = within(screen.getByRole('group', { name: 'Tu l’as fait comment ?' })).getByRole('button', { name: 'Seul' })
    if (sent.length === 0) await user.click(how)
    // La saisie de la discussion, sous la feuille, a aussi son bouton.
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Envoyer' }))
  }
  localStorage.setItem('majorant-focus', JSON.stringify({ key: 'exercise:x', title: 'Suite récurrente, ex. 3', method: 'Cherche seul.', minutes: 25, back: '/', elapsed: 12 * 60_000, startedAt: Date.now() }))
  open('/focus')
  await press('J’ai fini')
  await press('Envoyer ma réponse')
  await answerWith('Mes trois questions.')
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]!.subject).not.toContain('Suite d’un envoi')
  fiche(1, { result: 'partiel', cause: 'methode', mistake: 'Il fallait montrer que la suite converge.', correction: 'Croissante et majorée.', parts: [{ name: '1', state: 'juste' }, { name: '2', state: 'juste' }, { name: '3', state: 'a_reprendre' }] })
  answers.push(reply(sent[0]!.id, 'La 3 est à reprendre.'))
  const questions = within(await screen.findByRole('list', { name: 'Questions' }, { timeout: 8000 }))
  expect(questions.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['1 juste', '2 juste', '3 à reprendre'])

  await press('Envoyer la suite')
  expect(await screen.findByText('Déjà juste : les questions 1 et 2. Envoie seulement la question 3, le reste est gardé.')).toBeTruthy()
  await answerWith('Je refais la 3.')
  await waitFor(() => expect(sent).toHaveLength(2))
  expect(sent[1]!.subject).toContain('Déjà juste, à compter comme acquis : les questions 1 et 2.')
  fiche(2, { result: 'reussi', parts: [{ name: '3', state: 'juste' }] })
  answers.push(reply(sent[1]!.id, 'La 3 est juste.'))
  expect(await screen.findByText('Gardé de ton envoi d’avant : les questions 1 et 2.', {}, { timeout: 8000 })).toBeTruthy()
  expect(screen.getByText('Fiche complétée par ton envoi suivant, plus bas.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /^Envoyer (la suite|une nouvelle)/ })).toBeNull()
}, 30_000)

it('enchaîne : l’exercice suivant est sous la fiche, et se lance d’un appui', async () => {
  await connectRelay('https://relais.test#bon', 'iPhone')
  await db.skills.add(skill({ id: 'k2', chapterId: 'c', label: 'Passer à la limite' }))
  await db.exercises.add(exercise({ id: 'y', chapterId: 'c', title: 'Limite d’un quotient', skillIds: ['k2'], statement: 'Calculer la limite.' }))
  localStorage.setItem('majorant-focus', JSON.stringify({ key: 'exercise:x', title: 'Suite récurrente, ex. 3', method: 'Cherche seul.', minutes: 25, back: '/', elapsed: 12 * 60_000, startedAt: Date.now() }))
  open('/focus')
  await press('J’ai fini')
  await press('Envoyer ma réponse')
  await user.type(await screen.findByLabelText('Ta réponse, ou ce qui t’a bloqué'), 'Elle converge vers 2.')
  await press('Seul')
  await press('Envoyer')
  await waitFor(() => expect(sent).toHaveLength(1))
  actions.push({ id: 'fiche-1', seq: 1, createdAt: new Date().toISOString(), type: 'remplir_fiche', report: { question: sent[0]!.id, title: 'Suite récurrente, ex. 3', result: 'reussi', writing: null, cause: null, mistake: '', correction: '', skills: [] } })
  answers.push(reply(sent[0]!.id, 'Juste.'))
  const next = within(await screen.findByRole('region', { name: 'La suite' }, { timeout: 8000 }))
  expect(next.getByText('Exercice suivant')).toBeTruthy()
  expect(next.getByRole('heading', { name: 'Limite d’un quotient' })).toBeTruthy()
  await user.click(next.getByRole('button', { name: 'Commencer l’exercice' }))
  expect(await screen.findByRole('button', { name: 'J’ai fini' })).toBeTruthy()
  expect(loadFocus()).toMatchObject({ key: 'exercise:y' })
}, 20_000)

it('enchaîne aussi quand il remplit la fiche lui-même', async () => {
  await db.skills.add(skill({ id: 'k2', chapterId: 'c', label: 'Passer à la limite' }))
  await db.exercises.add(exercise({ id: 'y', chapterId: 'c', title: 'Limite d’un quotient', skillIds: ['k2'], statement: 'Calculer la limite.' }))
  localStorage.setItem('majorant-focus', JSON.stringify({ key: 'exercise:x', title: 'Suite récurrente, ex. 3', method: 'Cherche seul.', minutes: 25, back: '/', elapsed: 12 * 60_000, startedAt: Date.now() }))
  open('/focus')
  await press('J’ai fini')
  await user.click(within(await screen.findByRole('group', { name: 'Résultat' })).getByRole('button', { name: 'Réussi' }))
  await press('Seul')
  await press('Enregistrer')
  expect(await screen.findByRole('heading', { name: 'C’est noté.' })).toBeTruthy()
  expect(within(screen.getByRole('region', { name: 'Ensuite' })).getByRole('heading', { name: 'Limite d’un quotient' })).toBeTruthy()
  await press('Commencer l’exercice')
  // La fiche de l'exercice d'avant ne se rouvre pas toute seule.
  expect(await screen.findByRole('button', { name: 'J’ai fini' })).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
}, 15_000)

it('demande seulement « seul ou aidé » quand la réponse a été écrite dans la discussion', async () => {
  await connectRelay('https://relais.test#bon', 'iPhone')
  open('/jarvis')
  await user.type(await screen.findByLabelText('Ta question'), 'Pour l’ex. 3 je trouve 2')
  await press('Envoyer')
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]!.report).toBeUndefined()
  correct()
  const card = within(await screen.findByRole('region', { name: 'Fiche de l’exercice' }, { timeout: 8000 }))
  expect(await db.attempts.count()).toBe(0)
  await user.click(card.getByRole('button', { name: 'Avec aide' }))
  await waitFor(async () => expect(await db.attempts.toArray()).toMatchObject([{ autonomy: 'indice', result: 'partiel' }]))
}, 15_000)

it('envoie sa réponse à un exercice proposé, depuis la conversation de Jarvis', async () => {
  await connectRelay('https://relais.test#bon', 'iPhone')
  await relayDb.messages.add({ id: 'reponse-q', author: 'claude', thread: 'jarvis', context: '', text: '[humeur:determine] Fais celui-ci.', subject: null, photos: [], createdAt: new Date().toISOString(), status: null, sentAt: null, error: '', unread: false })
  await db.exercises.update('x', { picked: { at: '2020-01-01T00:00:00.000Z', by: 'claude', question: 'q' } })
  open('/jarvis')
  await press('Envoyer ma réponse')
  await user.type(await screen.findByLabelText('Ta réponse, ou ce qui t’a bloqué'), 'Convergente')
  await press('Avec corrigé')
  await press('Envoyer')
  expect(await screen.findByRole('link', { name: 'Étudier une suite' })).toBeTruthy()
  cleanup()
  open('/jarvis')
  expect(await screen.findByText(/^Réponse envoyée/)).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Voir ma réponse' })).toBeTruthy()
})

it('parle avec Jarvis : écoute, réponse dite, tour suivant, puis fin', async () => {
  await connectRelay('https://relais.test#bon', 'iPhone')
  open('/jarvis')
  await press('Parler avec Jarvis')
  const call = within(await screen.findByRole('dialog', { name: 'Conversation avec Jarvis' }))
  await user.click(await call.findByRole('button', { name: 'J’ai fini de parler' }))
  expect(await call.findByText(heard)).toBeTruthy()
  await waitFor(() => expect(sent).toMatchObject([{ voice: true, thread: 'jarvis', text: heard }]))
  answers.push(reply(sent[0]!.id, '[humeur:fier] Bien. Pourquoi $u_n \\le 2$ ?'))
  await waitFor(() => expect(spoken).toHaveLength(1), { timeout: 4000 })
  expect(spoken[0]!.text).not.toMatch(/humeur|\$/)
  spoken[0]!.end()
  expect(await call.findByRole('button', { name: 'J’ai fini de parler' })).toBeTruthy()
  await user.click(call.getByRole('button', { name: 'Terminer la conversation' }))
  await waitFor(() => expect(ended).toBe(1))
  expect([mic.stopped, mic.cancelled]).toEqual([1, 1])
  // Ce qui a été dit reste dans la conversation, et compte comme lu.
  expect(await screen.findByText(heard)).toBeTruthy()
  expect(await relayDb.messages.filter((m) => m.unread).count()).toBe(0)
}, 15_000)
