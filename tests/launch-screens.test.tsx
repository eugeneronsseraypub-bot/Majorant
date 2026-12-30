// @vitest-environment jsdom
/** Départ en cinq minutes, blocage de l'iPhone, programme de khôlle. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { relayDb } from '../src/data/relay-db'
import { loadFocus, startFocus } from '../src/data/focus-store'
import { launchedOn, setGuard } from '../src/data/launch-store'
import { dodgeLines, quitLines } from '../src/planning/drive'
import { App } from '../src/ui/App'
import { defaultSettings } from '../src/domain/schema'
import { chapter, deadline, exercise, knowledge, signal, skill, subject, task } from './factories'

const today = '2027-01-05'
const setTime = (time: string) => vi.setSystemTime(new Date(`${today}T${time}`))
const user = userEvent.setup()
const open = (path: string) => {
  window.location.hash = `#${path}`
  return render(<App />)
}
const press = async (name: string | RegExp) => user.click(await screen.findByRole('button', { name }))
const setVisible = (visible: boolean) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: visible ? 'visible' : 'hidden' })
  fireEvent(document, new Event('visibilitychange'))
}

/** Ce que dit Jarvis, espaces insécables ramenées à l'ordinaire. */
const saidLine = async () => {
  const lines = [...quitLines, ...dodgeLines]
  const plain = (e: Element) => (e.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ')
  return waitFor(() => {
    const found = [...document.querySelectorAll('[aria-live=polite]')].map(plain).find((t) => lines.includes(t))
    if (!found) throw new Error('Jarvis n’a rien dit')
    return found
  })
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  setTime('18:00:00')
  localStorage.clear()
  await deleteAllData()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  Reflect.deleteProperty(document, 'visibilityState')
  Reflect.deleteProperty(navigator, 'wakeLock')
})

it('mène cinq minutes au bout, puis le même minuteur continue', async () => {
  await db.tasks.add(task({ id: 'a', title: 'TD 4', kind: 'td', dueDate: today, estimatedMinutes: 40 }))
  open('/')
  await press(/^Je m’y mets : 5 minutes/)
  expect(await screen.findByRole('heading', { name: 'Prends une feuille et un stylo.' })).toBeTruthy()
  expect(screen.queryByRole('navigation', { name: 'Navigation principale' })).toBeNull()
  await press('C’est bon, on y va')
  expect(await screen.findByRole('heading', { name: 'Recopie l’énoncé du premier exercice.' })).toBeTruthy()
  expect((await db.tasks.get('a'))!.status).toBe('en_cours')
  expect(launchedOn(today)).toBe(false)
  setTime('18:05:01')
  expect(await screen.findByRole('heading', { name: 'C’est lancé. On continue.' })).toBeTruthy()
  await waitFor(() => expect(JSON.parse(localStorage.getItem('majorant-departs')!)).toMatchObject({ days: { [today]: 1 } }))
  // Partir avant l'objectif : Jarvis répond d'abord, le minuteur tourne toujours.
  await press('Arrêter')
  expect(quitLines).toContain(await saidLine())
  await press('Je reste')
  await press('Je continue')
  expect(await screen.findByRole('heading', { level: 1, name: 'TD 4' })).toBeTruthy()
  setTime('18:30:00')
  await press('Terminer')
  expect(await screen.findByText('TD 4, 30 min au minuteur.')).toBeTruthy()
})

it('retient avant l’objectif, sans jamais bloquer la sortie', async () => {
  await db.tasks.add(task({ id: 'a', title: 'TD 4', dueDate: today }))
  open('/depart')
  await press('Pas maintenant')
  expect(dodgeLines).toContain(await saidLine())
  await press('Repousser quand même')
  expect(await screen.findByRole('button', { name: /^Je m’y mets/ })).toBeTruthy()
  cleanup()
  localStorage.setItem('majorant-focus', JSON.stringify({ key: 'task:a', title: 'TD 4', method: '', minutes: 40, back: '/', launch: false, first: '', points: [], elapsed: 0, startedAt: new Date(`${today}T17:40:00`).getTime() }))
  open('/focus')
  await press('Arrêter')
  expect(quitLines).toContain(await saidLine())
  expect(loadFocus()).not.toBeNull()
  await press('Je reste')
  await press('Arrêter')
  await saidLine()
  await press('Arrêter quand même')
  expect(await screen.findByRole('button', { name: /^Je m’y mets/ })).toBeTruthy()
  expect(loadFocus()).toBeNull()
  // Jarvis demande pourquoi, une fois, et retient ce qui s'est passé.
  await press('C’était trop dur')
  expect(await screen.findByText(/pile au moment où tu apprenais/)).toBeTruthy()
  const seen = (await db.signals.toArray()).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const of = (kind: string) => seen.filter((s) => s.kind === kind)
  expect(of('report')).toMatchObject([{ stayed: false }])
  expect(of('arret').map((s) => s.stayed).sort()).toEqual([false, true])
  expect(of('arret').every((s) => s.minutes === 20 && quitLines.includes(s.text))).toBe(true)
  expect(of('raison')).toMatchObject([{ reason: 'difficulte' }])
})

it('montre ce que Jarvis a compris, se laisse corriger, et pose des questions à la demande', async () => {
  const about = {
    name: 'Camille', facts: [], skipped: [], days: [{ date: today, form: 'ca_va' as const }], holidayUntil: today,
    portrait: { date: '2027-01-03', traits: [{ theme: 'frein' as const, text: 'Tu lâches après un calcul faux.', proof: 'Quatre arrêts sur cinq.', trust: 'probable' as const, confirmed: false }], evolution: '', talk: 'Une question courte.', questions: [{ id: 'claude-2027-01-03-1', text: 'Que fais-tu juste après une erreur ?', use: 'Tout se joue là.' }] },
  }
  await db.settings.put({ ...defaultSettings, about })
  // Un arrêt à expliquer passe avant les questions du jour, en haut de son onglet.
  await db.signals.add(signal({ id: 'stop', kind: 'arret', date: today, stayed: false, minutes: 20 }))
  open('/jarvis')
  await press('C’était trop dur')
  expect(await screen.findByText(/pile au moment où tu apprenais/)).toBeTruthy()
  await press('Une question')
  await user.type(await screen.findByRole('textbox', { name: /^Tu vises quoi/ }), 'une école')
  await press('Répondre')
  await user.type(await screen.findByRole('textbox', { name: 'Que fais-tu juste après une erreur ?' }), 'je ferme le cahier')
  await press('Répondre')
  await waitFor(async () => expect((await db.settings.get('app'))!.about!.facts).toMatchObject([{ id: 'but' }, { text: 'je ferme le cahier', question: 'Que fais-tu juste après une erreur ?' }]))
  // Deux questions par jour ; davantage seulement s'il en redemande.
  await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Que fais-tu juste après une erreur ?' })).toBeNull())
  await press('Plus tard')
  await waitFor(async () => expect((await db.settings.get('app'))!.about!.skipped).toHaveLength(1))
  // Ce qu'il sait de l'étudiant n'encombre plus sa conversation : c'est derrière le bouton « … ».
  expect(screen.queryByRole('button', { name: 'C’est faux' })).toBeNull()
  fireEvent.click(screen.getByRole('link', { name: 'Personnaliser Jarvis' }))
  await screen.findByRole('heading', { level: 1, name: 'Personnalisation' })
  expect(within(screen.getByRole('main')).getByRole('link', { name: 'Jarvis' }).getAttribute('href')).toBe('#/jarvis')
  await press('Pose-moi une question')
  await press('C’est bon pour aujourd’hui')
  expect(await screen.findByText(/Je ne sais pas encore/)).toBeTruthy()
  await press('C’est faux')
  await user.type(screen.getByRole('textbox', { name: 'Et en vrai ?' }), 'je lâche quand je suis à plat')
  await press('Corriger')
  await waitFor(async () => expect((await db.settings.get('app'))!.about).toMatchObject({ portrait: { traits: [] }, refused: [{ text: 'Tu lâches après un calcul faux.', truth: 'je lâche quand je suis à plat' }] }))
  await press('Effacer le portrait')
  await press('Effacer pour de bon ?')
  await waitFor(async () => expect((await db.settings.get('app'))!.about!.portrait).toBeUndefined())
  expect((await db.settings.get('app'))!.about!.facts).toHaveLength(2)
})

it('arrête le compte quand Majorant quitte l’écran, et le reprend au retour', async () => {
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: () => Promise.resolve({ release: () => Promise.resolve() }) } })
  await db.tasks.add(task({ id: 'a', title: 'TD 4', dueDate: today }))
  open('/depart')
  await press('C’est bon, on y va')
  await screen.findByRole('timer')
  setTime('18:02:00')
  setVisible(false)
  expect(loadFocus()).toMatchObject({ elapsed: 120_000, startedAt: null })
  setTime('18:20:00')
  setVisible(true)
  expect(await screen.findByText('Te revoilà. Le compte t’a attendu, on reprend.')).toBeTruthy()
  expect(loadFocus()).toMatchObject({ elapsed: 120_000 })
  expect(screen.getByRole('timer').textContent).toBe('3:00')
  // Arrêter demande une confirmation, puis ramène à l'accueil sans rien compter.
  await press('Arrêter')
  expect(await screen.findByText(/^Plus que 3:00/)).toBeTruthy()
  await press('Je reste')
  expect(screen.queryByText(/^Plus que/)).toBeNull()
  await press('Arrêter')
  await press('Arrêter quand même')
  expect(await screen.findByRole('button', { name: /^Je m’y mets/ })).toBeTruthy()
  expect(loadFocus()).toBeNull()
  expect(launchedOn(today)).toBe(false)
})

it('laisse terminer une tâche avant la fin des cinq minutes', async () => {
  await db.tasks.add(task({ id: 'a', title: 'TD 4', dueDate: today }))
  open('/depart')
  await press('C’est bon, on y va')
  await screen.findByRole('timer')
  setTime('18:03:00')
  await press('J’ai fini')
  expect(await screen.findByText('TD 4, 3 min au minuteur.')).toBeTruthy()
  await waitFor(async () => expect(await db.tasks.get('a')).toMatchObject({ status: 'termine', spentMinutes: 3 }))
  expect([loadFocus(), launchedOn(today)]).toEqual([null, true])
})

it('laisse passer au minuteur ordinaire, ou à la fiche d’un exercice fini en avance', async () => {
  await db.subjects.add(subject({ id: 's' }))
  await db.chapters.add(chapter({ id: 'c', subjectId: 's', status: 'en_cours' }))
  await db.skills.add(skill({ id: 'k', label: 'Encadrer' }))
  await db.exercises.add(exercise({ id: 'x', title: 'TD 1', skillIds: ['k'], statement: 'Encadrer la suite.' }))
  open('/')
  await press(/^Je m’y mets/)
  await press('C’est bon, on y va')
  expect(await screen.findByRole('heading', { name: /^Recopie l’énoncé/ })).toBeTruthy()
  setTime('18:02:00')
  await press('J’ai fini')
  const sheet = await screen.findByRole('dialog')
  expect(loadFocus()).toMatchObject({ launch: false, startedAt: null, elapsed: 120_000 })
  // Fiche refermée : le minuteur ordinaire attend, rien n'est perdu.
  await user.click(within(sheet).getByRole('button', { name: 'Fermer' }))
  await press('Continuer')
  expect(loadFocus()).toMatchObject({ launch: false, elapsed: 120_000 })
  expect(loadFocus()!.startedAt).not.toBeNull()
  cleanup()

  localStorage.clear()
  open('/depart')
  await press('C’est bon, on y va')
  setTime('18:03:00')
  await press('Je continue')
  expect(await screen.findByRole('button', { name: 'Pause' })).toBeTruthy()
  expect(loadFocus()).toMatchObject({ key: 'exercise:x', launch: false })
  expect(launchedOn(today)).toBe(true)
})

it('oublie un départ abandonné, sans le compter', async () => {
  await db.tasks.add(task({ id: 'a', title: 'TD 4', dueDate: today }))
  localStorage.setItem('majorant-focus', JSON.stringify({ key: 'task:a', title: 'TD 4', method: '', minutes: 40, back: '/', launch: true, first: 'Go', points: [], elapsed: 0, startedAt: new Date(`${today}T15:00:00`).getTime() }))
  open('/focus')
  expect(await screen.findByRole('button', { name: /^Je m’y mets/ })).toBeTruthy()
  expect(loadFocus()).toBeNull()
  expect(launchedOn(today)).toBe(false)
})

it('lance l’exercice de la séance, ou fait écrire les énoncés de mémoire', async () => {
  await db.subjects.add(subject({ id: 's' }))
  await db.chapters.add(chapter({ id: 'c', subjectId: 's', status: 'en_cours' }))
  await db.knowledge.bulkAdd([knowledge({ id: 'd1', title: 'Borne supérieure' }), knowledge({ id: 'd2', title: 'Théorème de la borne', kind: 'theoreme' })])
  await db.skills.add(skill({ id: 'k', label: 'Encadrer', knowledgeIds: ['d1', 'd2'] }))
  await db.exercises.add(exercise({ id: 'x', title: 'Exercice 1', skillIds: ['k'] }))
  open('/')
  await press(/^Je m’y mets/)
  await press('C’est bon, on y va')
  expect(await screen.findByRole('heading', { name: 'Cours fermé, écris de mémoire :' })).toBeTruthy()
  expect(screen.getByText('Borne supérieure')).toBeTruthy()
  // Tout écrit en deux minutes : rien n'oblige à attendre la fin du compte.
  setTime('18:02:00')
  await press('Comparer et continuer')
  expect(await screen.findByRole('heading', { level: 1, name: 'Encadrer' })).toBeTruthy()
  expect(await db.attempts.count()).toBe(0)
})

it('explique comment bloquer l’iPhone et mémorise le rappel', async () => {
  await db.tasks.add(task({ id: 'a', title: 'TD 4', dueDate: today }))
  open('/depart')
  await press('Bloquer l’iPhone')
  const sheet = await screen.findByRole('dialog', { name: 'Bloquer l’iPhone' })
  expect(within(sheet).getByText(/Majorant ne peut pas bloquer ton iPhone/)).toBeTruthy()
  expect(within(sheet).getByText(/appel d’urgence/)).toBeTruthy()
  // Sur l'iPhone, le rappel est actif d'office ; l'éteindre tient.
  const phone = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)')
  cleanup()
  open('/depart')
  expect(await screen.findByText(/^Trois appuis sur le bouton latéral/)).toBeTruthy()
  setGuard(false)
  cleanup()
  open('/depart')
  expect(await screen.findByText(/^Pose l’iPhone à côté/)).toBeTruthy()
  phone.mockRestore()
})

it('rappelle l’Accès guidé à chaque exercice lancé, tant que l’iPhone n’est pas bloqué', async () => {
  const phone = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)')
  const begin = async (id: string) => {
    startFocus({ key: `exercise:${id}`, title: id, method: '', minutes: 20, back: '/' })
    open('/focus')
    await screen.findByRole('button', { name: 'J’ai fini' })
  }
  await db.subjects.add(subject({ id: 's' }))
  await db.chapters.add(chapter({ id: 'c', subjectId: 's' }))
  await db.exercises.bulkAdd(['x1', 'x2', 'x3'].map((id) => exercise({ id, title: id })))
  await begin('x1')
  const sheet = within(screen.getByRole('dialog', { name: 'Bloque l’iPhone' }))
  expect(sheet.getByText('Trois appuis rapides sur le bouton latéral')).toBeTruthy()
  await user.click(sheet.getByRole('button', { name: 'Pas cette fois' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Bloque l’iPhone' })).toBeNull())
  cleanup()
  await begin('x2')
  await user.click(screen.getByRole('button', { name: 'C’est bloqué' }))
  cleanup()
  // Toujours bloqué sur Majorant : rien à redemander.
  await begin('x3')
  expect(screen.queryByRole('dialog', { name: 'Bloque l’iPhone' })).toBeNull()
  cleanup()
  // Majorant a quitté l'écran : l'iPhone n'est plus bloqué.
  setVisible(false)
  setVisible(true)
  await begin('x1')
  expect(screen.getByRole('dialog', { name: 'Bloque l’iPhone' })).toBeTruthy()
  phone.mockRestore()
})

it('note les questions de cours d’une khôlle et suit celles qui sont sues', async () => {
  await db.subjects.add(subject({ id: 's' }))
  await db.chapters.add(chapter({ id: 'c', subjectId: 's', title: 'Réels', status: 'en_cours' }))
  await db.knowledge.bulkAdd([knowledge({ id: 'd1', title: 'Borne supérieure' }), knowledge({ id: 'd2', title: 'Preuve de la borne', kind: 'demonstration' })])
  await db.deadlines.add(deadline({ id: 'k', title: 'Khôlle 5', kind: 'colle', date: '2027-01-08', subjectId: 's', chapterIds: ['c'] }))
  open('/travail/echeances')
  expect(await screen.findByText(/Énoncés sus : 0 sur 2/)).toBeTruthy()
  await user.click(screen.getByRole('button', { name: /Khôlle 5/ }))
  await user.click(await screen.findByRole('checkbox', { name: 'Preuve de la borne' }))
  await press('Enregistrer')
  expect(await screen.findByText(/Questions sues : 0 sur 1/)).toBeTruthy()
  expect((await db.deadlines.get('k'))!.knowledgeIds).toEqual(['d2'])
  cleanup()
  open('/chapitre/c')
  await user.click(await screen.findByRole('button', { name: 'Cours' }))
  expect((await screen.findAllByText(/Khôlle : par cœur/)).length).toBeGreaterThan(0)
})

it('ouvre le compte à rebours depuis une notification du soir, l’accueil le reste du temps', async () => {
  await db.tasks.add(task({ id: 'a', title: 'TD 4', dueDate: today }))
  await relayDb.link.put({ id: 'app', url: 'http://localhost:9', deviceId: 'd', privateKey: {} as CryptoKey, cursor: 0, lastSyncAt: null, unseen: [], reminder: { time: '18:30', sent: '{"messages":[]}' } })
  open('/notification')
  expect(await screen.findByRole('button', { name: /^Je m’y mets/ })).toBeTruthy()
  cleanup()
  setTime('18:41:00')
  open('/notification')
  expect(await screen.findByRole('heading', { name: 'Prends une feuille et un stylo.' })).toBeTruthy()
  cleanup()
  await relayDb.link.clear()
})
