// @vitest-environment jsdom
/** Écrans du programme : récitation, avancement, discussion propre à une tâche, relecture d'une analyse. */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { ANSWER_PREFIX, relayDb, type ChatMessage } from '../src/data/relay-db'
import { connectRelay } from '../src/relay/relay-service'
import { App } from '../src/ui/App'
import { chapter, exercise, knowledge, skill, subject, task } from './factories'

let sent: { id: string; thread: string; subject: string; text: string }[]

beforeEach(async () => {
  await deleteAllData()
  await relayDb.link.clear()
  await relayDb.messages.clear()
  await relayDb.threads.clear()
  sent = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/appairage')) return Response.json({ appareil: 'd1' })
    if (url.endsWith('/questions')) {
      sent.push(JSON.parse(String(init?.body)) as (typeof sent)[number])
      return Response.json({ etat: 'attente' })
    }
    return Response.json(url.includes('/reponses') ? { reponses: [] } : { actions: [] })
  })
  await db.subjects.add(subject({ id: 's', name: 'Maths' }))
  await db.chapters.add(chapter({ id: 'c', subjectId: 's', title: 'Suites', status: 'en_cours' }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const open = (path: string) => {
  window.location.hash = `#${path}`
  render(<App />)
}
const connect = () => connectRelay('https://relais.test#bon', 'iPhone')

it('récite les points dus l’un après l’autre, puis s’arrête', async () => {
  await db.knowledge.bulkAdd([knowledge({ id: 'n1', title: 'Suite bornée', content: 'Majorée et minorée.' }), knowledge({ id: 'n2', title: 'Suite monotone' })])
  open('/')
  expect(await screen.findByRole('heading', { level: 2, name: /^Réciter\s: 2 points de cours$/ })).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Commencer à réciter' }))
  expect(await screen.findByText('1 sur 2')).toBeTruthy()
  // La méthode de travail accompagne toujours la tâche.
  expect(screen.getByText(/sans support. Compare ensuite/)).toBeTruthy()
  expect(screen.queryByText('Majorée et minorée.')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Comparer' }))
  expect(screen.getByText('Majorée et minorée.')).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Exact' }))
  expect(await screen.findByText('2 sur 2')).toBeTruthy()
  await userEvent.click(await screen.findByRole('button', { name: 'Comparer' }))
  await userEvent.click(screen.getByRole('button', { name: 'Pas su' }))
  expect(await screen.findByText('Récitation terminée')).toBeTruthy()
  expect((await db.attempts.toArray()).map((a) => a.result).sort()).toEqual(['echec', 'reussi'])
})

it('montre l’avancement de chaque chapitre et ce qui empêche de le couvrir', async () => {
  await db.skills.bulkAdd([skill({ id: 'k1', label: 'Encadrer' }), skill({ id: 'k2', label: 'Majorer' })])
  await db.exercises.add(exercise({ skillIds: ['k1'] }))
  await db.chapters.add(chapter({ id: 'vide', subjectId: 's', title: 'Limites', status: 'en_cours' }))
  open('/progression')
  await userEvent.click(await screen.findByText('Avancement des chapitres (2)'))
  expect(screen.getByText('Compétences à relever dans ton cours')).toBeTruthy()
  expect(screen.getByText('Solides : 0 sur 2')).toBeTruthy()
  expect(screen.getByText('1 compétence sans exercice adapté')).toBeTruthy()
})

it('retrouve la même conversation de travail partout, chaque sujet gardant son fil', async () => {
  await db.tasks.add(task({ id: 't', title: 'DM 4', subjectId: 's' }))
  await connect()
  open('/')
  await userEvent.click(await screen.findByRole('link', { name: 'Demander à Claude : DM 4' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Travail' })).toBeTruthy()
  expect(screen.getByText('À propos de :').textContent).toBe('À propos de : DM 4')
  await userEvent.type(screen.getByLabelText('Ta question'), 'Par où commencer ?')
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
  await waitFor(() => expect(sent).toMatchObject([{ thread: 'tache:t', text: 'Par où commencer ?', subject: expect.stringContaining('Tâche : DM 4') as string }]))
  await relayDb.messages.put({ ...(await relayDb.messages.toArray())[0]!, id: ANSWER_PREFIX + sent[0]!.id, author: 'claude', text: 'Par la question 1.', status: null, unread: true })
  expect(await screen.findByText('Par la question 1.')).toBeTruthy()

  cleanup()
  open('/assistant')
  // Ouvert depuis l'onglet : la conversation est là, et la suite part sur le même sujet.
  expect(await screen.findByText('Par où commencer ?')).toBeTruthy()
  expect(screen.getByText('À propos de :').textContent).toBe('À propos de : DM 4')
  await userEvent.click(screen.getByRole('button', { name: 'Changer de sujet : question libre' }))
  await userEvent.type(screen.getByLabelText('Ta question'), 'Et une question à part')
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
  await waitFor(() => expect(sent.at(-1)).toMatchObject({ thread: '', text: 'Et une question à part' }))
  expect(await screen.findByText('Question libre')).toBeTruthy()
  expect(screen.getByText('Par où commencer ?')).toBeTruthy()

  // Un sujet seul, puis tout de nouveau.
  await userEvent.click(screen.getByRole('button', { name: 'Options de la conversation' }))
  await userEvent.click(screen.getByRole('link', { name: /^DM 4.+/ }))
  expect(await screen.findByText('Tout voir')).toBeTruthy()
  expect(screen.getByText('Par où commencer ?')).toBeTruthy()
  expect(screen.queryByText('Et une question à part')).toBeNull()
  await userEvent.click(screen.getByText('Tout voir'))
  expect(await screen.findByText('Et une question à part')).toBeTruthy()

  // Le chapitre ouvre la même conversation, et « Retour » y ramène.
  cleanup()
  open('/chapitre/c')
  await userEvent.click(await screen.findByRole('link', { name: 'Demander à Claude : Suites' }))
  expect(await screen.findByText('Par où commencer ?')).toBeTruthy()
  expect(screen.getByText('À propos de :').textContent).toBe('À propos de : Suites')
  await userEvent.click(screen.getByRole('link', { name: 'Retour' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Suites' })).toBeTruthy()
})

it('fait relire le contenu relevé, puis n’ajoute que ce qui est gardé', async () => {
  const reply: ChatMessage = {
    id: 'reponse-1', author: 'claude', thread: 'chapitre:c', context: '', text: 'Voici ce que j’ai relevé.', subject: null, photos: [], createdAt: '2027-01-05T18:00:00.000Z',
    status: null, sentAt: null, error: '', unread: true, analysis: { chapterId: 'c', sources: [{ documentId: null, name: 'Photo 1', page: null }] },
    proposal: {
      knowledge: [{ key: 'c1', kind: 'definition', title: 'Suite bornée', content: 'Majorée et minorée.', page: 1 }],
      skills: [{ key: 'k1', label: 'Montrer qu’une suite est bornée', knowledge: ['c1'] }],
      exercises: [
        { title: 'TD 1, exercice 2', stage: 'application', skills: ['k1'], statement: 'Étudier la suite.', solution: '', minutes: 10, page: 1 },
        { title: 'Hors programme', stage: 'difficile', skills: ['k1'], statement: 'Autre.', solution: '', minutes: 40, page: null },
      ],
    },
  }
  await relayDb.messages.add(reply)
  await relayDb.threads.add({ id: 'chapitre:c', title: 'Suites', updatedAt: reply.createdAt })
  await connect()
  open('/')
  await userEvent.click(await screen.findByText('Claude a répondu : Suites'))
  await userEvent.click(await screen.findByRole('link', { name: 'Relire et ajouter (4)' }))
  expect(await screen.findByText(/peut se tromper ou en oublier/)).toBeTruthy()
  expect(screen.getByText('2 exercices')).toBeTruthy()
  await userEvent.click(screen.getByRole('checkbox', { name: 'Hors programme' }))
  expect(screen.getByText('1 seul exercice')).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Ajouter 3 éléments' }))
  expect(await screen.findByText('Ajouté au chapitre')).toBeTruthy()
  expect((await db.exercises.toArray()).map((e) => [e.title, e.origin])).toEqual([['TD 1, exercice 2', 'genere']])
  await userEvent.click(screen.getByRole('link', { name: 'Voir mon programme' }))
  const first = await screen.findByRole('region', { name: 'En priorité' })
  expect(within(first).getByText('Cours puis exercice : Montrer qu’une suite est bornée')).toBeTruthy()
  expect((await relayDb.messages.get('reponse-1'))!.added).toBe(true)
})

it('n’ajoute une démonstration manuscrite qu’après comparaison, et exige de compléter ce qui est illisible', async () => {
  const reply: ChatMessage = {
    id: 'reponse-2', author: 'claude', thread: 'chapitre:c', context: '', text: 'Relevé.', subject: null, photos: [], createdAt: '2027-01-05T18:00:00.000Z',
    status: null, sentAt: null, error: '', unread: true, analysis: { chapterId: 'c', sources: [{ documentId: null, name: 'Cours manuscrit', page: 1 }] },
    proposal: {
      knowledge: [
        { key: 'c1', kind: 'definition', title: 'Suite bornée', content: 'Majorée et minorée.', page: 1, handwritten: true },
        { key: 'c2', kind: 'demonstration', title: 'Preuve de la limite', content: 'On pose [?].', page: 1, handwritten: true, doubts: ['Ligne 1 : epsilon ou e'] },
      ],
      skills: [], exercises: [],
    },
  }
  await relayDb.messages.add(reply)
  open('/proposition/reponse-2')
  expect(await screen.findByText(/À comparer avec ta page avant l’ajout\s: 1\./)).toBeTruthy()
  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Preuve de la limite' }).disabled).toBe(true)
  expect(screen.getByRole('button', { name: 'Ajouter 1 élément' })).toBeTruthy()
  const summary = screen.getByText('Comparer avec ma page')
  expect(summary.textContent).toContain('1 passage illisible, 1 lecture incertaine, démonstration manuscrite')
  await userEvent.click(summary)
  expect(await screen.findByText('Ligne 1 : epsilon ou e')).toBeTruthy()
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'C’est conforme' }).disabled).toBe(true)
  await userEvent.click(screen.getAllByRole('button', { name: 'Corriger' }).at(-1)!)
  const text = screen.getByLabelText(/Texte à corriger/)
  await userEvent.clear(text)
  await userEvent.type(text, 'On pose N = 2.')
  await userEvent.click(screen.getByRole('button', { name: 'C’est conforme' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Ajouter 2 éléments' }))
  expect(await screen.findByText('Ajouté au chapitre')).toBeTruthy()
  expect((await db.knowledge.toArray()).find((k) => k.kind === 'demonstration')?.content).toBe('On pose N = 2.')
})

it('n’affirme jamais que la notification est possible quand elle ne l’est pas', async () => {
  open('/reglages')
  expect(await screen.findByText('Connecte d’abord ton relais, dans la rubrique Assistant IA.')).toBeTruthy()
  cleanup()
  await connect()
  open('/reglages')
  expect(await screen.findByText('Cet appareil n’accepte pas les notifications.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Activer la notification du soir' })).toBeNull()
})

it('dit qu’aucune notification n’arrivera tant que le programme est vide', async () => {
  await connect()
  const reminder = (messages: object[]) => relayDb.link.update('app', { reminder: { time: '20:00', sent: JSON.stringify({ messages }) } })
  await reminder([])
  open('/reglages')
  expect(await screen.findByText(/La notification est réglée à 20:00, mais ton programme est vide\./)).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Faire analyser un cours' })).toBeTruthy()
  await reminder([{ date: '2027-01-05', title: 'Ce soir', text: 'x' }])
  expect(await screen.findByText(/Chaque soir à 20:00, ton programme arrive/)).toBeTruthy()
})

it('oriente vers l’analyse d’un cours quand il n’y a aucune compétence à travailler', async () => {
  await connect()
  open('/')
  expect(await screen.findByText('Ton programme attend tes cours')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Faire analyser un cours' })).toBeTruthy()
})

it('rappelle de sauvegarder après une semaine de travail sans copie', async () => {
  await db.knowledge.add(knowledge({ createdAt: '2026-01-01T10:00:00.000Z' }))
  open('/')
  expect(await screen.findByText(/n’existe que sur cet appareil, sans copie depuis \d+ jours/)).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Sauvegarder' })).toBeTruthy()
})
