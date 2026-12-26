import { describe, expect, it, vi } from 'vitest'
import { AIError, type AIProvider } from '../src/ai/provider'
import { AIService } from '../src/ai/service'
import { addDays, daysBetween, formatDueDate, formatMinutes, mondayOf, weekdayOf, weekLetter } from '../src/domain/dates'
import { chapterMastery, errorBreakdown, subjectMastery } from '../src/pedagogy/mastery'
import { nextReview } from '../src/pedagogy/spaced-repetition'
import { buildDayPlan, buildWorkItems } from '../src/planning/engine'
import { currentAndNext, remainingStudyMinutes, slotsOn } from '../src/planning/timetable'
import { attempt, chapter, deadline, errorEntry, skill, slot, subject, task, workspace } from './factories'

// Lundi 5 janvier 2026, 18 h.
const today = '2026-01-05'
const now = new Date(2026, 0, 5, 18, 0)

describe('dates', () => {
  it('traverse les changements d’heure et d’année', () => {
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30')
    expect(addDays('2025-12-31', 1)).toBe('2026-01-01')
    expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2)
  })
  it('fait commencer la semaine le lundi', () => {
    expect(weekdayOf('2026-01-04')).toBe(7)
    expect(mondayOf('2026-01-04')).toBe('2025-12-29')
  })
  it('alterne les semaines A et B, y compris avant la référence', () => {
    expect(weekLetter('2026-01-08', today)).toBe('A')
    expect(weekLetter('2026-01-12', today)).toBe('B')
    expect(weekLetter('2025-12-31', today)).toBe('B')
    expect(weekLetter(today, null)).toBeNull()
  })
  it('écrit des échéances et des durées lisibles', () => {
    expect(formatDueDate('2026-01-03', today)).toBe('En retard de 2 j')
    expect(formatDueDate(today, today)).toBe('Aujourd’hui')
    expect(formatDueDate('2026-01-08', today)).toBe('Jeudi')
    expect([45, 60, 95].map(formatMinutes)).toEqual(['45 min', '1 h', '1 h 35'])
  })
})

describe('emploi du temps', () => {
  const slots = [
    slot({ start: '10:00', end: '12:00', week: 'B' }),
    slot({ start: '08:00', end: '10:00' }),
    slot({ start: '17:00', end: '19:00', kind: 'etude' }),
    slot({ weekday: 2 }),
  ]
  it('filtre par jour et par semaine, dans l’ordre', () => {
    expect(slotsOn(today, slots, today).map((s) => s.start)).toEqual(['08:00', '17:00'])
    expect(slotsOn(today, slots, null).map((s) => s.start)).toEqual(['08:00', '10:00', '17:00'])
  })
  it('trouve le créneau en cours ; une fin de créneau est exclue', () => {
    const day = slotsOn(today, slots, null)
    expect(currentAndNext(day, 9 * 60).current?.start).toBe('08:00')
    expect(currentAndNext(day, 10 * 60).current?.start).toBe('10:00')
    expect(currentAndNext(day, 13 * 60)).toMatchObject({ current: null, next: { start: '17:00' } })
  })
  it('ne compte que le temps d’étude restant', () => {
    expect(remainingStudyMinutes(slotsOn(today, slots, null), 18 * 60)).toBe(60)
    expect(remainingStudyMinutes([slot()], 0)).toBeNull()
  })
})

describe('moteur de planification', () => {
  it('classe retard, aujourd’hui, demain, puis sans date', () => {
    const ws = workspace({
      tasks: [
        task({ title: 'sans date' }),
        task({ title: 'demain', dueDate: '2026-01-06' }),
        task({ title: 'retard', dueDate: '2026-01-02' }),
        task({ title: 'aujourd’hui', dueDate: today }),
        task({ title: 'finie', dueDate: today, status: 'termine' }),
      ],
    })
    expect(buildWorkItems(ws, today).map((i) => i.title)).toEqual(['retard', 'aujourd’hui', 'demain', 'sans date'])
  })
  it('tient compte de l’importance de la matière et de la fragilité du chapitre', () => {
    const minor = subject({ weight: 1 })
    const major = subject({ weight: 5 })
    const fragile = chapter({ subjectId: minor.id })
    const base = { dueDate: '2026-01-08' }
    const byWeight = workspace({ subjects: [minor, major], tasks: [task({ ...base, subjectId: minor.id }), task({ ...base, subjectId: major.id })] })
    expect(buildWorkItems(byWeight, today)[0]!.subjectId).toBe(major.id)
    const byMastery = workspace({
      subjects: [minor],
      chapters: [fragile],
      skills: [skill({ chapterId: fragile.id, level: 1 })],
      tasks: [task({ ...base, title: 'solide', subjectId: minor.id }), task({ ...base, title: 'fragile', subjectId: minor.id, chapterId: fragile.id })],
    })
    expect(buildWorkItems(byMastery, today)[0]!.title).toBe('fragile')
  })
  it('utilise la date de l’échéance liée, sauf si elle est passée', () => {
    const soon = deadline({ title: 'DS n°3', date: '2026-01-06' })
    const past = deadline({ date: '2026-01-01' })
    const ws = workspace({ deadlines: [soon, past], tasks: [task({ deadlineId: soon.id }), task({ deadlineId: past.id })] })
    const [first, second] = buildWorkItems(ws, today)
    expect(first).toMatchObject({ dueDate: '2026-01-06', reason: 'DS n°3 : demain' })
    expect(second).toMatchObject({ dueDate: null, mandatory: false })
  })
  it('signale une échéance proche sans tâche, et cesse dès qu’une tâche existe', () => {
    const ds = deadline({ date: '2026-01-09' })
    expect(buildWorkItems(workspace({ deadlines: [ds] }), today)[0]).toMatchObject({ source: 'deadline-prep' })
    expect(buildWorkItems(workspace({ deadlines: [ds], tasks: [task({ deadlineId: ds.id, status: 'termine' })] }), today)).toEqual([])
    expect(buildWorkItems(workspace({ deadlines: [deadline({ date: '2026-02-20' })] }), today)).toEqual([])
  })
  it('ne propose plus de préparer une épreuve du jour déjà commencée', () => {
    const ds = deadline({ date: '2026-01-09', time: '08:00' })
    const plan = (hour: number, d = ds) => buildDayPlan(workspace({ deadlines: [d] }), new Date(2026, 0, 9, hour, 0)).today.map((i) => i.source)
    expect(plan(7)).toEqual(['deadline-prep'])
    expect(plan(18)).toEqual([])
    // Heure inconnue : rien ne dit qu'elle est passée.
    expect(plan(18, { ...ds, time: null })).toEqual(['deadline-prep'])
  })
  it('propose les révisions dues et regroupe les erreurs', () => {
    const due = chapter({ nextReviewOn: today })
    const ws = workspace({
      chapters: [due, chapter({ nextReviewOn: '2026-01-06' })],
      errors: [errorEntry({ nextReviewOn: today }), errorEntry({ nextReviewOn: '2026-01-01' }), errorEntry({ nextReviewOn: null })],
      deadlines: [deadline({ date: '2026-01-08', chapterIds: [due.id] })],
      tasks: [],
    })
    const items = buildWorkItems(ws, today)
    expect(items.find((i) => i.source === 'chapter-review')).toMatchObject({ refId: due.id, reason: 'Au programme : DS, jeudi' })
    expect(items.filter((i) => i.source === 'chapter-review')).toHaveLength(1)
    expect(items.find((i) => i.source === 'error-review')).toMatchObject({ title: 'Revoir 2 erreurs', minutes: 10 })
  })
  it('masque une tâche planifiée plus tard, sauf si elle est due', () => {
    const ws = workspace({ tasks: [task({ plannedFor: '2026-01-07' }), task({ title: 'due', plannedFor: '2026-01-07', dueDate: today })] })
    expect(buildWorkItems(ws, today).map((i) => i.title)).toEqual(['due'])
  })
  it('remplit la journée sans dépasser la capacité, mais garde l’obligatoire', () => {
    const settings = { ...workspace().settings, weekdayMinutes: 60 }
    const optional = workspace({
      settings,
      tasks: [task({ title: 'a', dueDate: '2026-01-06', estimatedMinutes: 45 }), task({ title: 'b', dueDate: '2026-01-07', estimatedMinutes: 45 }), task({ title: 'c', estimatedMinutes: 15 })],
    })
    const plan = buildDayPlan(optional, now)
    expect(plan.today.map((i) => i.title)).toEqual(['a', 'c'])
    expect(plan.later.map((i) => i.title)).toEqual(['b'])
    const overloaded = buildDayPlan(workspace({ settings, tasks: [task({ dueDate: today, estimatedMinutes: 90 })] }), now)
    expect(overloaded).toMatchObject({ plannedMinutes: 90, capacityMinutes: 60 })
  })
  it('déduit le travail déjà fait, sauf avec des créneaux d’étude', () => {
    const done = task({ status: 'termine', completedAt: now.toISOString(), estimatedMinutes: 50 })
    expect(buildDayPlan(workspace({ tasks: [done] }), now)).toMatchObject({ doneMinutes: 50, capacityMinutes: 130 })
    const study = slot({ kind: 'etude', start: '17:30', end: '19:00' })
    expect(buildDayPlan(workspace({ tasks: [done], slots: [study] }), now).capacityMinutes).toBe(60)
  })
})

describe('pédagogie', () => {
  it('ignore l’auto-évaluation et compte pour zéro ce qui n’a jamais été testé', () => {
    const c = chapter({ subjectId: 's1' })
    const skills = [skill({ id: 'k', chapterId: c.id, level: 4 }), skill({ chapterId: c.id, level: 4 })]
    expect(chapterMastery(c, skills, [])).toBeNull()
    // Une compétence au niveau 2 sur 4, l'autre jamais testée.
    expect(chapterMastery(c, skills, [attempt()])).toBe(0.25)
    expect(subjectMastery('s1', [c], skills, [attempt()])).toBe(0.25)
    expect(subjectMastery('s1', [{ ...c, status: 'a_venir' }], skills, [attempt()])).toBeNull()
    expect(chapterMastery({ id: 'autre', status: 'en_cours' }, skills, [attempt()])).toBeNull()
  })
  it('espace les révisions selon le résultat', () => {
    expect(nextReview(1, 'acquis', today)).toEqual({ reviewStage: 2, nextReviewOn: '2026-01-12' })
    expect(nextReview(3, 'difficile', today)).toEqual({ reviewStage: 3, nextReviewOn: '2026-01-19' })
    expect(nextReview(4, 'oublie', today)).toEqual({ reviewStage: 0, nextReviewOn: '2026-01-06' })
    expect(nextReview(5, 'acquis', today).reviewStage).toBe(5)
  })
  it('classe les causes d’erreur par fréquence', () => {
    const errors = [errorEntry({ category: 'temps' }), errorEntry(), errorEntry()]
    expect(errorBreakdown(errors)).toEqual([{ category: 'calcul', count: 2 }, { category: 'temps', count: 1 }])
  })
})

describe('service IA', () => {
  const provider = (available = true): AIProvider => ({
    id: 'test',
    label: 'Test',
    tasks: ['expliquer'],
    isAvailable: async () => available,
    complete: vi.fn(async () => ({ text: 'ok', providerId: 'test' })),
  })
  const request = { task: 'expliquer' as const, instruction: 'Pourquoi ?', context: [] }

  it('transmet la demande au fournisseur choisi', async () => {
    const service = new AIService()
    service.register(provider())
    await expect(service.run('test', request)).resolves.toEqual({ text: 'ok', providerId: 'test' })
    expect(() => service.register(provider())).toThrow()
  })
  it('échoue proprement sans fournisseur, hors compétence ou hors ligne', async () => {
    const service = new AIService()
    await expect(service.run(null, request)).rejects.toMatchObject({ code: 'aucun_fournisseur' })
    service.register(provider(false))
    await expect(service.run('test', request)).rejects.toMatchObject({ code: 'indisponible' })
    await expect(service.run('test', { ...request, task: 'planifier' })).rejects.toBeInstanceOf(AIError)
  })
})
