/** Accueil : une chose à faire par matière. Et le chat : un seul côté travail, retrouvé partout. */
import { describe, expect, it } from 'vitest'
import type { Workspace } from '../src/domain/schema'
import { homeCards } from '../src/planning/day-list'
import { buildDossier } from '../src/planning/dossier'
import { buildDayPlan } from '../src/planning/engine'
import { pollDelay } from '../src/relay/chat-service'
import { lastTopic, sideToOpen, threadPath } from '../src/relay/threads'
import { attempt, chapter, exercise, skill, subject, task, workspace } from './factories'

const today = '2027-01-05'
const now = new Date(`${today}T17:00:00`)

/** Trois matières travaillées dans Majorant, et une autre sans aucun cours. */
const base = (v: Partial<Workspace> = {}): Workspace => {
  const chapters = ['m', 'p', 'c'].map((id, order) => chapter({ id: `${id}1`, title: `Chapitre ${id}`, subjectId: id, order, status: 'en_cours' }))
  return workspace({
    chapters,
    subjects: [subject({ id: 'm', name: 'Maths', weight: 8 }), subject({ id: 'p', name: 'Physique', weight: 4 }), subject({ id: 'c', name: 'Chimie', weight: 2 }), subject({ id: 'f', name: 'Français', weight: 1 })],
    skills: chapters.map((c) => skill({ id: `k-${c.id}`, chapterId: c.id, label: `Compétence ${c.id}` })),
    exercises: chapters.flatMap((c) => [0, 1].map((n) => exercise({ id: `x-${c.id}-${n}`, chapterId: c.id, title: `Exercice ${c.id} ${n}`, skillIds: [`k-${c.id}`], targetMinutes: 20 }))),
    settings: { ...workspace().settings, weekdayMinutes: 90 },
    ...v,
  })
}
const shown = (ws: Workspace) => homeCards(ws, now).map((c) => [c.subject?.name ?? null, c.items[0]?.title ?? null])

describe('accueil', () => {
  it('montre une carte par matière travaillée, dans l’ordre de la liste', () => {
    const cards = homeCards(base(), now)
    expect(cards.map((c) => c.subject?.name).sort()).toEqual(['Chimie', 'Maths', 'Physique'])
    expect(cards[0]!.items[0]!.key).toBe(buildDayPlan(base(), now).today[0]!.key)
    expect(cards.every((c) => c.items.every((i) => i.subjectId === c.subject!.id))).toBe(true)
  })
  it('garde les trois matières même quand la journée n’a de place que pour une', () => {
    const ws = base({ settings: { ...workspace().settings, weekdayMinutes: 20 } })
    expect(homeCards(ws, now).map((c) => c.items.length > 0)).toEqual([true, true, true])
  })
  it('propose encore la suite dans une matière déjà travaillée aujourd’hui, et dit ce qui est fait', () => {
    const skills = [...base().skills, skill({ id: 'k-p1-bis', chapterId: 'p1', label: 'Autre compétence' })]
    const exercises = [...base().exercises, exercise({ id: 'x-bis', chapterId: 'p1', title: 'Exercice bis', skillIds: ['k-p1-bis'], targetMinutes: 20 })]
    const attempts = [attempt({ targetId: 'x-p1-0', targetType: 'exercice', chapterId: 'p1', skillIds: ['k-p1'], date: today, result: 'reussi', autonomy: 'seul' })]
    const card = homeCards(base({ skills, exercises, attempts }), now).find((c) => c.subject?.id === 'p')!
    expect(card.done).toBe(1)
    expect(card.items.length).toBeGreaterThan(0)
  })
  it('n’ajoute une autre matière que si quelque chose y est dû', () => {
    const later = base({ tasks: [task({ title: 'Lire la préface', subjectId: 'f', dueDate: '2027-01-20', estimatedMinutes: 30 })] })
    expect(shown(later).map(([name]) => name)).not.toContain('Français')
    const due = base({ tasks: [task({ title: 'Rendre la dissertation', subjectId: 'f', dueDate: today, estimatedMinutes: 30 }), task({ title: 'Rendre un papier', subjectId: null, dueDate: today, estimatedMinutes: 5 })] })
    expect(shown(due)).toEqual(expect.arrayContaining([['Français', 'Rendre la dissertation'], [null, 'Rendre un papier']]))
  })
  it('demande où il en est dans une matière jamais commencée', () => {
    const ws = base()
    const card = homeCards({ ...ws, chapters: ws.chapters.map((c) => (c.subjectId === 'c' ? { ...c, status: 'a_venir' as const } : c)) }, now).find((c) => c.subject?.id === 'c')
    expect(card).toMatchObject({ unplaced: true, items: [] })
  })
  it('sans aucun cours, montre au plus trois groupes de tâches', () => {
    const subjects = ['a', 'b', 'c', 'd'].map((id) => subject({ id, name: id }))
    const ws = workspace({ subjects, tasks: subjects.map((s) => task({ title: `Tâche ${s.id}`, subjectId: s.id, dueDate: '2027-01-08', estimatedMinutes: 10 })) })
    expect(homeCards(ws, now)).toHaveLength(3)
    expect(homeCards(workspace(), now)).toEqual([])
  })
  it('donne à Jarvis ce que l’étudiant a sous les yeux', () => {
    const ws = base()
    expect(buildDossier(ws, now, today).accueil.map((i) => i.quoi)).toEqual(homeCards(ws, now).map((c) => c.items[0]!.title))
  })
})

describe('chat retrouvé partout', () => {
  it('mène Jarvis à une seule adresse, et le travail à l’autre', () => {
    expect([threadPath('jarvis'), threadPath(''), threadPath('tache:a b')]).toEqual(['/jarvis', '/assistant', '/assistant/tache%3Aa%20b'])
  })
  it('ouvre le côté où une réponse attend, sinon le dernier regardé', () => {
    expect(sideToOpen([], 'travail')).toBe('travail')
    expect(sideToOpen(['jarvis'], 'travail')).toBe('jarvis')
    expect(sideToOpen(['chapitre:c', 'tache:t'], 'jarvis')).toBe('travail')
    expect(sideToOpen(['jarvis', 'tache:t'], 'jarvis')).toBe('jarvis')
  })
  it('continue sur le sujet du jour, pas sur celui d’hier', () => {
    const said = (thread: string, day: string) => ({ thread, createdAt: new Date(`${day}T16:00:00`).toISOString() })
    expect(lastTopic([said('chapitre:a', today), said('tache:t', today)], today)).toBe('tache:t')
    expect(lastTopic([said('tache:t', '2027-01-04')], today)).toBe('')
    expect(lastTopic([], today)).toBe('')
  })
  it('relève la réponse de près au début, puis de loin, puis plus du tout', () => {
    expect([pollDelay(0), pollDelay(100_000), pollDelay(10 * 60_000), pollDelay(60 * 60_000)]).toEqual([1200, 3000, 10_000, null])
  })
})
