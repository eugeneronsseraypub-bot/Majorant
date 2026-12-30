// @vitest-environment jsdom
/** Chapitre trié à l'écran : chercher cinq minutes, voir le corrigé puis refaire avec d'autres valeurs, garder l'épreuve finale pour la fin, demander une autre explication. */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { loadFocus } from '../src/data/focus-store'
import { relayDb } from '../src/data/relay-db'
import { connectRelay } from '../src/relay/relay-service'
import { App } from '../src/ui/App'
import { attempt, chapter, exercise, skill, subject } from './factories'

const user = userEvent.setup()
const open = (path: string) => {
  window.location.hash = `#${path}`
  return render(<App />)
}
const press = async (name: string | RegExp) => user.click(await screen.findByRole('button', { name }))
const at = (time: string) => vi.setSystemTime(new Date(`2027-01-05T${time}`))

beforeEach(async () => {
  // jsdom n'ouvre pas les fenêtres modales.
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
  vi.useFakeTimers({ toFake: ['Date'] })
  at('17:00:00')
  localStorage.clear()
  await deleteAllData()
  await Promise.all([relayDb.link.clear(), relayDb.messages.clear(), relayDb.threads.clear()])
  await db.subjects.add(subject({ id: 'm', name: 'Maths' }))
  await db.chapters.add(chapter({ id: 'c', title: 'Suites', subjectId: 'm', status: 'en_cours' }))
  const example = { statement: 'Énoncé de l’exemple', solution: 'Étapes de l’exemple' }
  await db.skills.bulkAdd([
    skill({ id: 'k1', chapterId: 'c', label: 'Première méthode', rank: 'essentiel', serves: 'Tombé au devoir 5', cue: 'Le premier geste', example }),
    skill({ id: 'k2', chapterId: 'c', label: 'Méthode d’après', rank: 'utile' }),
  ])
  await db.exercises.bulkAdd([
    ...[1, 2].map((n) => exercise({ id: `x${n}`, chapterId: 'c', title: `Exercice ${n}`, skillIds: ['k1'], statement: 'Étudier la limite.', targetMinutes: 20 })),
    exercise({ id: 'y', chapterId: 'c', title: 'Exercice d’après', skillIds: ['k2'] }),
    exercise({ id: 'fin', chapterId: 'c', title: 'Épreuve finale des suites', skillIds: ['k1'], statement: 'Sujet secret', stage: 'difficile', final: true }),
  ])
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('dit à quoi sert l’exercice, n’ouvre l’exemple qu’après cinq minutes, et ne le compte plus comme fait seul', async () => {
  open('/')
  const lead = within(await screen.findByRole('region', { name: 'En priorité' }))
  expect(lead.getByRole('heading', { name: 'Exercice 1' })).toBeTruthy()
  expect(lead.getByText(/Tombé au devoir 5/)).toBeTruthy()
  await user.click(lead.getByRole('button', { name: 'Commencer l’exercice' }))
  expect(await screen.findByText('Tombé au devoir 5')).toBeTruthy()
  expect(screen.getByText(/Un exemple dans 5:00/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Je bloque/ })).toBeNull()
  at('17:05:30')
  await user.click(await screen.findByRole('button', { name: 'Je bloque : voir un exemple corrigé' }, { timeout: 3000 }))
  const page = within(screen.getByRole('dialog', { name: 'Exemple corrigé' }))
  expect(page.getByText('Étapes de l’exemple')).toBeTruthy()
  expect(page.getByText(/Écrit par Claude/)).toBeTruthy()
  expect(page.getByText('Le premier geste')).toBeTruthy()
  await user.click(page.getByRole('button', { name: 'Fermer et reprendre seul' }))
  expect(loadFocus()?.hint).toBe(true)
  await press('J’ai fini')
  expect(within(await screen.findByRole('group', { name: 'Autonomie' })).getByRole('button', { name: 'Avec aide' }).getAttribute('aria-pressed')).toBe('true')
})

it('bloqué : ouvre le corrigé de l’exercice, puis fait refaire le même avec d’autres valeurs, seule preuve qui compte', async () => {
  await db.exercises.update('x1', { solution: 'Corrigé de l’exercice 1' })
  let sent: { id: string; text: string; subject: string; thread: string } | null = null
  let answered = false
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/appairage')) return Response.json({ appareil: 'd1' })
    if (url.endsWith('/questions')) { sent = JSON.parse(String(init!.body)); return Response.json({ etat: 'attente' }) }
    if (answered && url.endsWith('/reponses?apres=0')) return Response.json({ reponses: [{ seq: 1, question: sent!.id, text: 'D’abord, factorise.', createdAt: '2027-01-05T17:06:00.000Z' }] })
    if (answered && url.endsWith('/actions?apres=0')) return Response.json({ actions: [{ seq: 1, id: 'v1', createdAt: '2027-01-05T17:06:00.000Z', type: 'lister_exercice', exercise: { title: 'Titre libre', chapter: '', skill: '', statement: 'Étudier l’autre limite.', solution: 'Corrigé de la variante', stage: 'application', minutes: 5, question: sent!.id } }] })
    return Response.json(url.includes('/reponses') ? { reponses: [] } : { actions: [] })
  })
  await connectRelay('https://relais.test#bon', 'iPhone')
  open('/')
  await user.click(within(await screen.findByRole('region', { name: 'En priorité' })).getByRole('button', { name: 'Commencer l’exercice' }))
  expect(await screen.findByText(/Le corrigé dans 5:00/)).toBeTruthy()
  at('17:06:00')
  await user.click(await screen.findByRole('button', { name: 'Je bloque : voir le corrigé' }, { timeout: 3000 }))
  const page = within(screen.getByRole('dialog', { name: 'Corrigé' }))
  expect(page.getByText('Corrigé de l’exercice 1')).toBeTruthy()
  expect(page.queryByText(/exemple/)).toBeNull()
  expect(((await page.findByRole('button', { name: 'Claude change les valeurs…' })) as HTMLButtonElement).disabled).toBe(true)
  await waitFor(() => expect(sent?.text).toMatch(/autres valeurs/))
  expect(sent!.subject).toMatch(/mettre_dans_la_liste[\s\S]*Étudier la limite\.[\s\S]*Corrigé de l’exercice 1/)
  answered = true
  const again = await page.findByRole('button', { name: 'Refaire avec d’autres valeurs' }, { timeout: 5000 })
  expect(page.getByText('D’abord, factorise.')).toBeTruthy()
  await user.click(again)
  // Le minuteur repart sur la variante ; l'original est noté « corrigé lu », sans erreur au carnet.
  expect(await screen.findByRole('heading', { name: 'Exercice 1 (autres valeurs)' })).toBeTruthy()
  expect(screen.getByText('Étudier l’autre limite.')).toBeTruthy()
  expect(loadFocus()).toMatchObject({ key: 'exercise:v1', minutes: 20 })
  expect(loadFocus()?.corrected).toBeUndefined()
  await waitFor(async () => expect(await db.attempts.toArray()).toMatchObject([{ targetId: 'x1', result: 'partiel', autonomy: 'corrige', minutes: 6, cause: null }]))
  expect(await db.errors.count()).toBe(0)
  expect(await db.exercises.get('v1')).toMatchObject({ variantOf: 'x1', origin: 'genere', skillIds: ['k1'], stage: 'application', targetMinutes: 20 })
  // Arrêtée en route, elle attend en tête de liste.
  cleanup()
  localStorage.clear()
  open('/')
  const lead = within(await screen.findByRole('region', { name: 'En priorité' }))
  expect(lead.getByRole('heading', { name: 'Exercice 1 (autres valeurs)' })).toBeTruthy()
  expect(lead.getByText(/Même exercice, autres valeurs/)).toBeTruthy()
})

it('sans relais, le corrigé s’ouvre quand même et l’exercice se refait sans lui', async () => {
  await db.exercises.update('x1', { solution: 'Corrigé de l’exercice 1' })
  open('/')
  await user.click(within(await screen.findByRole('region', { name: 'En priorité' })).getByRole('button', { name: 'Commencer l’exercice' }))
  at('17:06:00')
  await user.click(await screen.findByRole('button', { name: 'Je bloque : voir le corrigé' }, { timeout: 3000 }))
  await press('Refaire sans le corrigé')
  await press('J’ai fini')
  expect(within(await screen.findByRole('group', { name: 'Autonomie' })).getByRole('button', { name: 'Avec corrigé' }).getAttribute('aria-pressed')).toBe('true')
})

it('range le chapitre : l’essentiel devant, le reste replié, l’épreuve finale scellée', async () => {
  open('/chapitre/c')
  const essential = within((await screen.findByRole('heading', { name: 'L’essentiel d’abord' })).closest('section')!)
  expect(essential.getByText('Première méthode')).toBeTruthy()
  expect(essential.queryByText('Méthode d’après')).toBeNull()
  expect(screen.getByText('Ensuite (1)')).toBeTruthy()
  await user.click(essential.getByText('Épreuve finale des suites'))
  const sheet = within(await screen.findByRole('dialog'))
  expect(sheet.getByText(/0 méthode sur 1/)).toBeTruthy()
  expect(screen.queryByText('Sujet secret')).toBeNull()
  await user.click(sheet.getByRole('button', { name: 'L’ouvrir maintenant' }))
  await user.click(sheet.getByRole('button', { name: /Il ne servira qu’une fois/ }))
  expect(await screen.findByText('Sujet secret')).toBeTruthy()
})

it('propose l’épreuve finale quand l’essentiel est solide', async () => {
  await db.attempts.bulkAdd([
    attempt({ targetId: 'x1', chapterId: 'c', skillIds: ['k1'], date: '2027-01-01' }),
    attempt({ targetId: 'x2', chapterId: 'c', skillIds: ['k1'], stage: 'intermediaire', date: '2027-01-03' }),
  ])
  open('/')
  expect(within(await screen.findByRole('region', { name: 'En priorité' })).getByRole('heading', { name: 'Épreuve finale des suites' })).toBeTruthy()
})

it('après deux échecs partout, prépare la question à Claude au lieu de redonner l’exercice', async () => {
  await db.attempts.bulkAdd(['x1', 'x2'].flatMap((id) => ['2027-01-01', '2027-01-03'].map((date) => attempt({ targetId: id, chapterId: 'c', skillIds: ['k1'], date, result: 'echec' }))))
  open('/seance/k1')
  expect(await screen.findByText(/Raté deux fois/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Comprendre avec Claude' })).toBeNull()
  cleanup()
  vi.stubGlobal('fetch', async (url: string) => Response.json(url.endsWith('/appairage') ? { appareil: 'd1' } : url.includes('/reponses') ? { reponses: [] } : { actions: [] }))
  await connectRelay('https://relais.test#bon', 'iPhone')
  open('/seance/k1')
  await press('Comprendre avec Claude')
  await waitFor(() => expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toMatch(/J’ai raté deux fois/))
})

it('dit ce qui reste avant l’épreuve finale, et garde le réflexe pour après le premier essai', async () => {
  open('/chapitre/c')
  const facts = (await screen.findByText('Pour l’essentiel')).closest('dl')!
  expect(facts.textContent).toMatch(/Essentiel tenu\s*0\/1/)
  expect(within(facts).getByText('Exercices encore').parentElement!.textContent).toMatch(/2$/)
  expect(within(facts).getByText('Pour l’essentiel').parentElement!.textContent).toMatch(/1 h 30$/)
  expect(screen.queryByText(/Les réflexes/)).toBeNull()
  cleanup()
  await db.attempts.add(attempt({ targetId: 'x1', chapterId: 'c', skillIds: ['k1'], date: '2027-01-04', result: 'echec' }))
  open('/chapitre/c')
  expect(await screen.findByText('Les réflexes (1)')).toBeTruthy()
  expect(screen.getByText('Le premier geste')).toBeTruthy()
})
