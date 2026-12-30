/** Prévision des jours, bilan du soir, minuteur, défis et activité : les règles des nouveaux écrans. */
import { describe, expect, it } from 'vitest'
import { isLate } from '../src/domain/dates'
import { clockOf, elapsedMs, isForgotten, workedMinutes, type FocusTimer } from '../src/data/focus-store'
import { activityWeeks } from '../src/pedagogy/activity'
import { badgeBoard, challengeOptions, weeklyChallenge } from '../src/pedagogy/mascot'
import { skillGaps } from '../src/pedagogy/mastery'
import { dayReview, tomorrowOf } from '../src/planning/day-review'
import { doneMinutesBetween } from '../src/pedagogy/work-time'
import { buildDayPlan } from '../src/planning/engine'
import { forecast, placeInSlots } from '../src/planning/forecast'
import { attempt, chapter, deadline, exercise, skill, slot, task, workspace } from './factories'

// Mardi 5 janvier 2027.
const today = '2027-01-05'
const at = (day: string, time = '18:00') => new Date(`${day}T${time}:00`)

describe('prévision', () => {
  const ws = workspace({
    slots: [slot({ id: 'mar', weekday: 2, kind: 'etude', start: '18:00', end: '19:00' }), slot({ id: 'mer1', weekday: 3, kind: 'etude', start: '14:00', end: '15:00' }), slot({ id: 'mer2', weekday: 3, kind: 'etude', start: '17:00', end: '19:00' })],
    tasks: [
      task({ id: 'a', title: 'A', estimatedMinutes: 50, dueDate: '2027-01-06' }),
      task({ id: 'b', title: 'B', estimatedMinutes: 60, dueDate: '2027-01-07' }),
      task({ id: 'c', title: 'C', estimatedMinutes: 90, dueDate: '2027-01-08' }),
    ],
  })
  it('place chaque activité une seule fois, le premier jour où elle tient', () => {
    const days = forecast(ws, at(today), 3)
    expect(days.map((d) => [d.date, d.items.map((i) => i.title), d.minutes, d.capacityMinutes])).toEqual([
      ['2027-01-05', ['A'], 50, 60],
      ['2027-01-06', ['B', 'C'], 150, 180],
      // Jeudi : aucun créneau de travail, l'objectif des jours de semaine s'applique.
      ['2027-01-07', [], 0, ws.settings.weekdayMinutes],
    ])
    expect(days[0]!.items).toEqual(buildDayPlan(ws, at(today)).today)
  })
  it('range les activités dans les créneaux libres', () => {
    const [first, second] = forecast(ws, at(today), 2)
    const placed = placeInSlots(ws, second!, at(today))
    expect([...placed.bySlot].map(([id, items]) => [id, items.map((i) => i.title)])).toEqual([['mer1', ['B']], ['mer2', ['C']]])
    // À 18:20, il ne reste plus que 40 minutes ce soir.
    expect(placeInSlots(ws, first!, at(today, '18:20')).rest.map((i) => i.title)).toEqual(['A'])
  })
  it('garde la date limite d’une tâche repoussée, et la repousse vraiment', () => {
    const moved = { ...ws, tasks: ws.tasks.map((t) => (t.id === 'c' ? { ...t, plannedFor: '2027-01-07' } : t)) }
    expect(forecast(moved, at(today), 3).map((d) => d.items.map((i) => i.title))).toEqual([['A'], ['B'], ['C']])
  })
})

describe('bilan', () => {
  it('distingue une journée sans trace d’une journée sans travail', () => {
    const review = dayReview(workspace(), today)
    expect(review).toMatchObject({ noted: false, minutes: 0, attempts: 0 })
    expect(review.advice[0]!.text).toContain('Si tu as travaillé, note-le')
  })
  it('compte les faits du jour et en tire des conseils', () => {
    const ws = workspace({
      chapters: [chapter({ id: 'c' })],
      skills: [skill({ id: 'k', label: 'Encadrer' }), skill({ id: 'k2', label: 'Majorer' })],
      exercises: [exercise({ skillIds: ['k'] })],
      deadlines: [deadline({ title: 'Khôlle de maths', kind: 'colle', date: '2027-01-06', time: '17:00' })],
      tasks: [task({ title: 'Fiche', estimatedMinutes: 40, status: 'termine', completedAt: at(today).toISOString() }), task({ title: 'Hier', status: 'termine', completedAt: at('2027-01-04').toISOString() })],
      attempts: [
        attempt({ skillIds: ['k'], date: today, result: 'echec', cause: 'calcul', minutes: 10 }),
        attempt({ skillIds: ['k'], date: today, result: 'echec', cause: 'calcul', minutes: 10 }),
        attempt({ skillIds: ['k2'], date: today, minutes: 15 }),
        attempt({ skillIds: ['k2'], date: today, label: 'TD 2', autonomy: 'indice' }),
      ],
    })
    const review = dayReview(ws, today)
    expect(review).toMatchObject({ noted: true, minutes: 75, attempts: 4, alone: 1 })
    expect(review.tasks.map((t) => t.title)).toEqual(['Fiche'])
    expect(review.improved.map((i) => i.skill.label)).toEqual(['Majorer'])
    expect(review.advice.map((a) => a.text)).toEqual([
      'Khôlle de maths demain, 17:00 : revois tes points fragiles, sans rien commencer de nouveau.',
      '« Encadrer » a résisté deux fois : laisse reposer, reprends le cours, elle revient demain.',
      expect.stringContaining('Calcul : 2 erreurs de ce type en une semaine.') as string,
    ])
  })
  it('prépare demain à partir de l’emploi du temps et du travail connu', () => {
    const ws = workspace({
      slots: [slot({ weekday: 3, start: '08:00', end: '12:00' }), slot({ weekday: 3, kind: 'colle', start: '17:00', end: '18:00' }), slot({ weekday: 3, kind: 'etude', start: '18:30', end: '20:00' })],
      deadlines: [deadline({ title: 'Khôlle', kind: 'colle', date: '2027-01-06' })],
      tasks: [task({ title: 'TD 3', plannedFor: '2027-01-06', deadlineId: null })],
    })
    expect(tomorrowOf(ws, at(today, '21:00'))).toMatchObject({ date: '2027-01-06', classes: { start: '08:00', end: '18:00' }, exams: [{ title: 'Khôlle' }], items: [{ title: 'TD 3' }], minutes: 30 })
    expect(tomorrowOf(workspace(), at(today)).classes).toBeNull()
  })
  it('sait quand la journée est finie', () => {
    expect([isLate(at(today, '22:29')), isLate(at(today, '22:30')), isLate(at(today, '04:59')), isLate(at(today, '05:00'))]).toEqual([false, true, true, false])
  })
})

describe('minuteur', () => {
  const timer = (v: Partial<FocusTimer> = {}): FocusTimer => ({ key: 'task:a', title: 'A', method: '', minutes: 40, elapsed: 60_000, startedAt: 1_000_000, back: '/', ...v })
  it('compte le temps réel, même application fermée, et s’arrête en pause', () => {
    expect(elapsedMs(timer(), 1_000_000 + 30 * 60_000)).toBe(31 * 60_000)
    expect(elapsedMs(timer({ startedAt: null }), 9_999_999)).toBe(60_000)
    // Une horloge remise en arrière ne retire pas de temps.
    expect(elapsedMs(timer(), 0)).toBe(60_000)
  })
  it('ne note pas la durée d’un minuteur oublié', () => {
    expect(workedMinutes(timer(), 1_000_000 + 24.4 * 60_000)).toBe(25)
    expect(workedMinutes(timer({ elapsed: 0 }), 1_005_000)).toBe(1)
    const night = 1_000_000 + 9 * 3_600_000
    expect([isForgotten(timer(), night), workedMinutes(timer(), night)]).toEqual([true, null])
  })
  it('écrit l’heure lisiblement', () => expect([0, 125_000, 3_725_000].map(clockOf)).toEqual(['0:00', '2:05', '1:02:05']))
})

describe('défis et récompenses', () => {
  const ws = workspace({
    chapters: [chapter({ id: 'c', title: 'Suites' })],
    skills: [skill({ id: 'k' }), skill({ id: 'k2' }), skill({ id: 'k3' })],
    attempts: [attempt({ date: '2027-01-04', stage: 'intermediaire' }), attempt({ date: today, targetType: 'connaissance', stage: 'theorie', skillIds: [] })],
  })
  it('mesure chaque défi sur la semaine, et respecte le choix de l’étudiant', () => {
    expect(challengeOptions(ws, today).map((c) => [c.id, c.done, c.goal])).toEqual([['soirs', 2, 4], ['difficiles', 1, 3], ['cours', 1, 10], ['progres', 1, 2]])
    expect(weeklyChallenge(ws, today).id).toBe('soirs')
    expect(weeklyChallenge(ws, today, 'cours')).toMatchObject({ id: 'cours', done: 1 })
  })
  it('montre l’avancement réel vers les récompenses restantes', () => {
    const board = badgeBoard(ws)
    expect(board.filter((b) => b.earned).map((b) => b.id)).toEqual(['premier-essai'])
    expect(board.find((b) => b.id === 'regulier-5')).toMatchObject({ done: 2, goal: 5, earned: false })
    expect(board.find((b) => b.id === 'chapitre-solide')).toMatchObject({ goal: 3, how: 'Rends solides toutes les compétences de « Suites ».' })
  })
})

it('classe les lacunes : l’échec à rattraper d’abord, jamais une compétence non testée', () => {
  const ws = workspace({
    skills: [skill({ id: 'neuve', label: 'Neuve' }), skill({ id: 'partielle', label: 'Partielle' }), skill({ id: 'ratee', label: 'Ratée' })],
    attempts: [attempt({ skillIds: ['partielle'], date: '2027-01-04' }), attempt({ skillIds: ['ratee'], date: '2027-01-04', result: 'echec', cause: 'calcul' })],
  })
  expect(skillGaps(ws).map((g) => g.skill.label)).toEqual(['Ratée', 'Partielle'])
})

it('compte la durée du minuteur plutôt que la durée prévue', () => {
  const done = { status: 'termine', estimatedMinutes: 40, completedAt: at(today).toISOString() } as const
  const ws = workspace({ tasks: [task({ ...done, spentMinutes: 25 }), task(done), task({ ...done, completedAt: at('2027-01-03').toISOString() })] })
  expect(dayReview(ws, today).minutes).toBe(65)
  expect(doneMinutesBetween(ws, '2027-01-03', today)).toBe(105)
})

it('dessine l’activité en semaines entières, du lundi au dimanche', () => {
  const ws = workspace({ attempts: [attempt({ date: today }), attempt({ date: today }), attempt({ date: '2026-12-28' })], tasks: [task({ status: 'termine', completedAt: at('2027-01-04').toISOString() })] })
  const weeks = activityWeeks(ws, today, 2)
  expect(weeks.map((w) => w.map((d) => (d.future ? '-' : d.count)))).toEqual([[1, 0, 0, 0, 0, 0, 0], [1, 2, '-', '-', '-', '-', '-']])
  expect(weeks[0]![0]!.date).toBe('2026-12-28')
})
