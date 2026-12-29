import { describe, expect, it } from 'vitest'
import { addDays } from '../src/domain/dates'
import type { Attempt, Exercise, Workspace } from '../src/domain/schema'
import { skillMastery, SOLID_LEVEL } from '../src/pedagogy/mastery'
import { skillSession } from '../src/pedagogy/session'
import { buildDayPlan, buildWorkItems } from '../src/planning/engine'
import { eveningMessage, eveningMessages } from '../src/planning/evening'
import { chapterPaces, recallDueOn, trainingOf } from '../src/planning/training'
import { attempt, chapter, deadline, errorEntry, exercise, knowledge, skill, task, workspace } from './factories'

const today = '2026-01-20' // mardi
const evening = (date: string) => new Date(`${date}T18:30:00`)
const training = (ws: Workspace) => trainingOf(ws, today, () => 0)
const recalled = (id: string, date: string, result: Attempt['result'] = 'reussi') =>
  attempt({ targetType: 'connaissance', targetId: id, stage: 'theorie', skillIds: [], chapterId: 'c', result, date })

/** Chapitre avec n compétences, chacune ayant un exercice par étape et un point de cours. */
function course(id: string, n: number, v: Parameters<typeof chapter>[0] = {}): Pick<Workspace, 'chapters' | 'skills' | 'knowledge' | 'exercises'> {
  const range = Array.from({ length: n }, (_, i) => `${id}${i}`)
  const stages: Exercise['stage'][] = ['application', 'intermediaire', 'intermediaire', 'difficile']
  return {
    chapters: [chapter({ id, title: `Chapitre ${id}`, status: 'en_cours', ...v })],
    skills: range.map((k) => skill({ id: `k-${k}`, chapterId: id, label: `Compétence ${k}`, knowledgeIds: [`n-${k}`] })),
    knowledge: range.map((k) => knowledge({ id: `n-${k}`, chapterId: id, title: `Point ${k}` })),
    exercises: range.flatMap((k) => stages.map((stage, i) => exercise({ id: `x-${k}-${i}`, chapterId: id, stage, skillIds: [`k-${k}`] }))),
  }
}
const merge = (...parts: Partial<Workspace>[]): Workspace =>
  workspace({
    chapters: parts.flatMap((p) => p.chapters ?? []),
    skills: parts.flatMap((p) => p.skills ?? []),
    knowledge: parts.flatMap((p) => p.knowledge ?? []),
    exercises: parts.flatMap((p) => p.exercises ?? []),
    deadlines: parts.flatMap((p) => p.deadlines ?? []),
    attempts: parts.flatMap((p) => p.attempts ?? []),
  })

/** Fait réellement les activités prévues ce soir-là, dans l'ordre proposé par la séance. */
function work(ws: Workspace, date: string, result: (id: string) => Attempt['result'] = () => 'reussi'): Workspace {
  let current = ws
  for (const item of buildDayPlan(ws, evening(date)).today) {
    if (item.source === 'recall') {
      const { recall } = trainingOf(current, date, () => 0)
      current = { ...current, attempts: [...current.attempts, ...recall.map((k) => ({ ...recalled(k.id, date), chapterId: k.chapterId }))] }
    }
    for (let i = 0; item.skillId && i < 10; i++) {
      const own = current.skills.find((s) => s.id === item.skillId)!
      const { next } = skillSession(current, own, date)
      if (!next || next.type === 'a_ajouter') break
      const done =
        next.type === 'connaissance'
          ? { ...recalled(next.item.id, date), chapterId: next.item.chapterId }
          : attempt({ targetId: next.exercise.id, chapterId: next.exercise.chapterId, skillIds: next.exercise.skillIds, stage: next.exercise.stage, date, result: result(next.exercise.id) })
      current = { ...current, attempts: [...current.attempts, done] }
      if (next.type === 'exercice') break
    }
  }
  return current
}

describe('couverture des compétences', () => {
  it('rend solides toutes les compétences d’un chapitre avant le DS', () => {
    let ws = merge(course('c', 9), { deadlines: [deadline({ date: addDays(today, 10), chapterIds: ['c'] })] })
    for (let day = 0; day < 10; day++) ws = work(ws, addDays(today, day))
    expect(ws.skills.map((s) => skillMastery(s.id, ws.attempts).level).every((level) => level >= SOLID_LEVEL)).toBe(true)
  })
  it('couvre aussi deux chapitres sans évaluation annoncée, en dix jours', () => {
    let ws = merge(course('a', 7), course('b', 7))
    for (let day = 0; day < 12; day++) ws = work(ws, addDays(today, day))
    expect(ws.skills.filter((s) => skillMastery(s.id, ws.attempts).level < SOLID_LEVEL)).toEqual([])
  })
  it('reprend une compétence échouée dès le lendemain, avant les nouvelles', () => {
    let ws = merge(course('c', 6))
    ws = work(ws, today, (id) => (id === 'x-c0-1' ? 'echec' : 'reussi'))
    const [first] = trainingOf(ws, addDays(today, 1), () => 0).items
    expect(first).toMatchObject({ skillId: 'k-c0', reason: 'Échec à rattraper' })
  })
  it('calcule le rythme nécessaire et signale les compétences sans exercice', () => {
    const base = merge(course('c', 6), { deadlines: [deadline({ title: 'DS 3', date: addDays(today, 4), chapterIds: ['c'] })] })
    const ws = { ...base, exercises: base.exercises.filter((e) => !e.skillIds.includes('k-c5')) }
    expect(chapterPaces(ws, today)).toMatchObject([{ skills: 6, solid: 0, remaining: 12, perDay: 3, exam: { title: 'DS 3' }, blocked: [{ id: 'k-c5' }] }])
    expect(training(ws).items.filter((i) => i.source === 'practice')).toHaveLength(3)
    expect(chapterPaces({ ...ws, chapters: ws.chapters.map((c) => ({ ...c, status: 'a_venir' as const })) }, today)).toEqual([])
  })
  it('ne propose plus rien dans un chapitre dont le compte du jour est fait', () => {
    const ws = work(merge(course('c', 6)), today)
    expect(training(ws).items).toEqual([])
  })
  it('alterne les chapitres au lieu de les enchaîner', () => {
    const ws = merge(course('a', 9), course('b', 9))
    const order = training(ws).items.map((i) => i.refId)
    expect(order.slice(0, 4).sort()).toEqual(['a', 'a', 'b', 'b'])
    expect(order[0]).not.toBe(order[1])
  })
  it('garde les exercices sans compétence, et laisse les erreurs dues au carnet', () => {
    const free = workspace({ chapters: [chapter({ id: 'c', title: 'Suites' })], exercises: [exercise({ title: 'Récurrence', skillIds: [] })] })
    expect(training(free).items).toMatchObject([{ key: 'practice:c', title: 'Récurrence', exerciseId: free.exercises[0]!.id }])
    const ws = merge(course('c', 1))
    const known = { ...ws, attempts: [recalled('n-c0', today)], errors: [errorEntry({ chapterId: 'c', skillIds: ['k-c0'], nextReviewOn: today })] }
    expect(training(known).items).toEqual([])
    expect(buildWorkItems(known, today).map((i) => i.source)).toEqual(['error-review'])
  })
  it('remplace la préparation générale d’un DS par des exercices précis', () => {
    const exam = deadline({ date: addDays(today, 3), chapterIds: ['c'] })
    expect(buildWorkItems(workspace({ deadlines: [exam] }), today).map((i) => i.source)).toEqual(['deadline-prep'])
    expect(buildWorkItems(merge(course('c', 3), { deadlines: [exam] }), today).some((i) => i.source === 'deadline-prep')).toBe(false)
  })
  it('dit comment travailler, pour chaque activité', () => {
    const ws = merge(course('c', 4), { knowledge: [knowledge({ id: 'libre', chapterId: 'c' })] })
    const items = buildWorkItems({ ...ws, tasks: [task()] }, today)
    expect(items.length).toBeGreaterThan(2)
    expect(items.every((i) => i.method.length > 20)).toBe(true)
  })
})

describe('récitation espacée', () => {
  it('éloigne chaque rappel, et recommence à un jour après un oubli', () => {
    const at = (...attempts: Attempt[]) => recallDueOn('n', { attempts })
    expect(at()).toBeNull()
    expect(at(recalled('n', '2026-01-01'))).toBe('2026-01-04')
    expect(at(recalled('n', '2026-01-01'), recalled('n', '2026-01-04'))).toBe('2026-01-11')
    expect(at(recalled('n', '2026-01-01'), recalled('n', '2026-01-04', 'echec'))).toBe('2026-01-05')
    expect(at(recalled('n', '2026-01-01', 'echec'), recalled('n', '2026-01-02'))).toBe('2026-01-05')
  })
  it('regroupe les points dus de plusieurs chapitres en vingt minutes au plus', () => {
    const chapters = ['a', 'b'].map((id) => chapter({ id, title: id }))
    const items = Array.from({ length: 30 }, (_, i) => knowledge({ id: `n${i}`, chapterId: i % 2 ? 'a' : 'b' }))
    const ws = workspace({ chapters, knowledge: items })
    const { recall, items: [block] } = training(ws)
    expect(recall).toHaveLength(10)
    expect(recall[0]!.chapterId).not.toBe(recall[1]!.chapterId)
    expect(block).toMatchObject({ source: 'recall', title: 'Réciter : 10 points de cours', minutes: 20, reason: '2 chapitres mélangés, sans support' })
    // Une fois récités, ils ne sont pas remplacés par dix autres.
    expect(training({ ...ws, attempts: recall.map((k) => recalled(k.id, today)) }).recall).toEqual([])
    expect(training({ ...ws, attempts: recall.slice(0, 4).map((k) => recalled(k.id, today)) }).recall).toHaveLength(6)
  })
  it('fait passer ce qui risque d’être oublié avant le cours jamais récité', () => {
    const items = Array.from({ length: 12 }, (_, i) => knowledge({ id: `n${i}` }))
    const ws = workspace({ chapters: [chapter({ id: 'c' })], knowledge: items, attempts: [recalled('n11', '2026-01-10')] })
    expect(training(ws).recall[0]!.id).toBe('n11')
  })
})

describe('message du soir', () => {
  const ws = merge(course('c', 6), { deadlines: [deadline({ title: 'DS de maths', date: addDays(today, 3), chapterIds: ['c'] })] })
  it('résume le programme et rappelle l’évaluation proche', () => {
    const message = eveningMessage(ws, buildDayPlan(ws, evening(today)), today)!
    expect(message.title).toMatch(/^📚 Ce soir : .+ de travail$/)
    expect(message.text).toMatch(/^• Cours puis exercice : Compétence c0 \(\d+ min\)\n/)
    expect(message.text).toMatch(/DS de maths dans 3 jours\.\n.+\n.+$/)
    expect(message.text.length).toBeLessThan(600)
  })
  it('propose deux activités quand aucun temps de travail n’est prévu', () => {
    const free = { ...ws, settings: { ...ws.settings, weekdayMinutes: 0 } }
    const message = eveningMessage(free, buildDayPlan(free, evening(today)), today)!
    expect(message.title).toBe('🌿 Ce soir, prends de l’avance')
    expect(message.text.match(/•/g)).toHaveLength(2)
  })
  it('prépare une semaine d’avance, sans les soirs passés ni les soirs vides', () => {
    expect(eveningMessages(ws, new Date(`${today}T12:00:00`), '18:30').map((m) => m.date)).toEqual(Array.from({ length: 7 }, (_, i) => addDays(today, i)))
    expect(eveningMessages(ws, new Date(`${today}T19:00:00`), '18:30')[0]!.date).toBe(addDays(today, 1))
    expect(eveningMessages(workspace(), new Date(`${today}T12:00:00`), '18:30')).toEqual([])
  })
  it('avoue, les soirs suivants, qu’elle ignore ce qui a été fait depuis', () => {
    const [first, second, third] = eveningMessages(ws, new Date(`${today}T12:00:00`), '18:30')
    expect(first!.text).not.toContain('calculé')
    expect(second!.text).toMatch(/\nProgramme calculé hier : ouvre Majorant pour noter ce que tu as déjà fait\.$/)
    expect(third!.text).toContain('Programme calculé il y a 2 jours')
  })
})
