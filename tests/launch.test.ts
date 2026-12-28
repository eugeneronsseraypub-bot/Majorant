import { describe, expect, it } from 'vitest'
import { addDays } from '../src/domain/dates'
import { relayReminderSchema } from '../src/domain/relay'
import type { Workspace } from '../src/domain/schema'
import { courseRole, isToLearn, kholleProgress } from '../src/pedagogy/course-role'
import { chapterProgress } from '../src/pedagogy/progress'
import { skillSession } from '../src/pedagogy/session'
import { balanceOf } from '../src/planning/balance'
import { coachMessages } from '../src/planning/coach'
import { buildDayPlan } from '../src/planning/engine'
import { eveningMessages } from '../src/planning/evening'
import { isLaunchTime, launchLine, launchTarget } from '../src/planning/launch'
import { trainingOf } from '../src/planning/training'
import { attempt, chapter, deadline, exercise, knowledge, skill, task, workspace } from './factories'

const today = '2027-01-05' // mardi
const evening = new Date(`${today}T18:00:00`)
const recall = (targetId: string, date: string, v = {}) => attempt({ targetType: 'connaissance', targetId, skillIds: [], stage: 'theorie', date, ...v })
const active = chapter({ id: 'c', status: 'en_cours' })
const colle = (v = {}) => deadline({ id: 'k', title: 'Khôlle de maths', kind: 'colle', date: addDays(today, 2), chapterIds: ['c'], ...v })
const course = [
  knowledge({ id: 'def', kind: 'definition', title: 'Borne supérieure' }),
  knowledge({ id: 'th', kind: 'theoreme', title: 'Théorème de la borne' }),
  knowledge({ id: 'demo', kind: 'demonstration', title: 'Preuve du théorème' }),
  knowledge({ id: 'met', kind: 'methode', title: 'Encadrer' }),
]
const targetOf = (ws: Workspace) => launchTarget(ws, buildDayPlan(ws, evening).today[0]!, today)

describe('départ en cinq minutes', () => {
  it('donne un premier geste précis pour chaque activité', () => {
    expect(targetOf(workspace({ tasks: [task({ id: 't', kind: 'td', title: 'TD 4', dueDate: today })] }))).toMatchObject({ key: 'task:t', back: '/', first: 'Recopie l’énoncé du premier exercice.' })
    const skilled = { chapters: [active], skills: [skill({ id: 'k', knowledgeIds: ['def', 'th'] })], exercises: [exercise({ id: 'x', skillIds: ['k'], title: 'Exercice 1' })] }
    // Le cours utile d'abord, puis l'exercice.
    expect(targetOf(workspace({ ...skilled, knowledge: course }))).toMatchObject({ key: 'depart:skill:k', back: '/seance/k', points: ['Borne supérieure', 'Théorème de la borne'] })
    expect(targetOf(workspace(skilled))).toMatchObject({ key: 'exercise:x', title: 'Exercice 1', back: '/', points: [] })
    // Un exercice du prof passe avant la récitation.
    expect(targetOf(workspace({ ...skilled, knowledge: course, exercises: [exercise({ id: 'x', skillIds: ['k'], title: 'TD 1' })] }))).toMatchObject({ key: 'exercise:x', points: [] })
    const reciting = targetOf(workspace({ chapters: [active], knowledge: course }))
    expect(reciting).toMatchObject({ back: '/recitation', points: ['Borne supérieure', 'Théorème de la borne'] })
  })
  it('parle à chaque minute, sans plaisanter à l’approche d’une épreuve', () => {
    const said = [0, 1, 2, 3, 4, 5].map((m) => launchLine(m * 60_000, today, 2, 'normal'))
    expect(new Set(said).size).toBe(6)
    expect(said[5]).toMatch(/^Cinq minutes/)
    expect(launchLine(60_000, today, 2, 'examen')).toBe(launchLine(60_000, today, 1, 'normal'))
    expect(launchLine(12 * 60_000, today, 0, 'normal')).toBe('Cinq minutes. Le plus dur est fait.')
  })
  it('part d’une notification du soir seulement', () => {
    const at = (time: string) => isLaunchTime(new Date(`${today}T${time}:00`), '18:30')
    expect([at('07:00'), at('18:29'), at('18:30'), at('20:30'), at('22:30')]).toEqual([false, false, true, true, false])
    expect(isLaunchTime(evening, null)).toBe(false)
  })
  it('n’accuse jamais et ne compare jamais, quel que soit le jour', () => {
    const all = Array.from({ length: 6 }, (_, day) => [0, 1, 2, 3, 4, 5].flatMap((m) => ([0, 1, 2] as const).map((humor) => launchLine(m * 60_000, addDays(today, day), humor, 'normal')))).flat()
    for (const line of all) expect(line).not.toMatch(/honte|déçu|décevoir|les autres|paresseu|fainéant|encore rien/i)
  })
})

describe('relances du soir', () => {
  const ws = workspace({ tasks: [task({ title: 'TD 4', dueDate: today })] })
  const nudges = (v = {}, coach = {}) => coachMessages(ws, evening, '18:30', { morning: null, nudge: true, review: null, ...coach }, 1, v).filter((m) => m.date === today).map((m) => m.time)
  it('insistent trois fois, sauf réglage contraire ou travail commencé', () => {
    expect(nudges()).toEqual(['18:40', '18:55', '19:15'])
    expect(nudges({}, { strong: false })).toEqual(['19:00'])
    expect(nudges({}, { nudge: false })).toEqual([])
    // Départ fait, rien de noté : une seule visite, plus tard. Aucune en exigence douce.
    expect(nudges({ launched: true })).toEqual(['19:30'])
    expect(nudges({ launched: true, demand: 1 })).toEqual([])
    // Un minuteur tourne jusqu'à 18:45 : seule la première est retirée.
    expect(nudges({ quietMinutes: 45 })).toEqual(['18:55', '19:15'])
  })
  it('restent dans ce que le relais accepte, même avec tous les messages activés', () => {
    const busy = workspace({ chapters: [active], knowledge: Array.from({ length: 80 }, (_, i) => knowledge({ id: `n${i}` })), tasks: Array.from({ length: 7 }, (_, i) => task({ dueDate: addDays(today, i) })) })
    const messages = [...eveningMessages(busy, evening, '18:30'), ...coachMessages(busy, evening, '18:30', { morning: '07:00', nudge: true, review: '22:30' })]
    expect(messages.length).toBeGreaterThan(30)
    const parsed = relayReminderSchema.shape.messages.safeParse(messages)
    expect(parsed.error?.issues ?? []).toEqual([])
  })
})

describe('juste milieu entre cours, exercices et khôlle', () => {
  it('ne fait réciter une démonstration que pour une khôlle proche', () => {
    const roles = (ws: Partial<Workspace>) => course.map((k) => courseRole(k, workspace(ws), today))
    expect(roles({})).toEqual(['connaitre', 'connaitre', 'comprendre', 'comprendre'])
    expect(roles({ deadlines: [colle()] })).toEqual(['kholle', 'kholle', 'kholle', 'comprendre'])
    expect(roles({ deadlines: [colle({ date: addDays(today, 20) })] })).toEqual(['connaitre', 'connaitre', 'comprendre', 'comprendre'])
    expect(roles({ deadlines: [colle({ kind: 'ds' })] })).toEqual(['connaitre', 'connaitre', 'comprendre', 'comprendre'])
    // Le programme donné par le professeur remplace la règle générale, et s'apprend plus tôt.
    expect(roles({ deadlines: [colle({ date: addDays(today, 20), knowledgeIds: ['demo'] })] })).toEqual(['connaitre', 'connaitre', 'kholle', 'comprendre'])
    expect(roles({ deadlines: [colle({ knowledgeIds: ['met'] })] })).toEqual(['connaitre', 'connaitre', 'comprendre', 'kholle'])
  })
  it('fait revenir chaque question de khôlle tous les jours, jusqu’à la savoir', () => {
    const ws = workspace({ chapters: [active], knowledge: course, deadlines: [colle({ knowledgeIds: ['demo'] })], attempts: [recall('demo', addDays(today, -1))] })
    const { recall: due, items } = trainingOf(ws, today, () => 0)
    expect(due[0]!.id).toBe('demo')
    expect(items.find((i) => i.source === 'recall')).toMatchObject({ reason: expect.stringContaining('Khôlle de maths') as string })
    expect(kholleProgress(ws, ws.deadlines[0]!)).toEqual({ total: 1, known: 0, chosen: true })
    const known = { ...ws, attempts: [...ws.attempts, recall('demo', today)] }
    expect(kholleProgress(known, ws.deadlines[0]!)).toMatchObject({ known: 1 })
    expect(trainingOf(known, addDays(today, 1), () => 0).recall.map((k) => k.id)).not.toContain('demo')
  })
  it('fait réciter les questions cochées même dans un chapitre pas encore commencé', () => {
    const later = { chapters: [chapter({ id: 'c', status: 'a_venir' })], knowledge: course }
    expect(trainingOf(workspace({ ...later, deadlines: [colle()] }), today, () => 0).recall).toEqual([])
    const { recall: due, items } = trainingOf(workspace({ ...later, deadlines: [colle({ knowledgeIds: ['demo'] })] }), today, () => 0)
    expect(due.map((k) => k.id)).toEqual(['demo'])
    expect(items[0]).toMatchObject({ title: 'Réciter : Preuve du théorème' })
  })
  it('lance l’exercice dès la moitié des énoncés, et dispense de réciter ce qui a servi', () => {
    const k = skill({ id: 'k', knowledgeIds: ['def', 'th', 'demo'] })
    const ws = workspace({ chapters: [active], skills: [k], knowledge: course, exercises: [exercise({ id: 'x', skillIds: ['k'] })], attempts: [recall('def', addDays(today, -1))] })
    expect(skillSession(ws, k, today).next).toMatchObject({ type: 'exercice' })
    const solved = { ...ws, attempts: [...ws.attempts, attempt({ targetId: 'x', skillIds: ['k'], date: today })] }
    const byId = new Map(chapterProgress(solved, 'c', today).knowledge.map((p) => [p.item.id, p]))
    expect(byId.get('th')).toMatchObject({ used: true, role: 'connaitre' })
    // Un oubli noté ensuite le remet au programme.
    const forgotten = { ...solved, attempts: [...solved.attempts, recall('th', addDays(today, 1), { result: 'echec', createdAt: '2027-01-06T10:00:00.000Z' })] }
    expect(chapterProgress(forgotten, 'c', addDays(today, 1)).knowledge.find((p) => p.item.id === 'th')).toMatchObject({ used: false })
  })
  it('garde consultable ce qui ne se récite pas', () => {
    const progress = chapterProgress(workspace({ chapters: [active], knowledge: course }), 'c', today)
    expect(progress.knowledge).toHaveLength(4)
    expect(progress.recallable).toBe(2)
    expect(isToLearn(course[2]!, workspace({}), today)).toBe(false)
  })
  it('mesure la part du cours sur sept jours, et la moitié avant une khôlle', () => {
    const exercises = (n: number) => Array.from({ length: n }, (_, i) => attempt({ targetId: `x${i}`, minutes: 20, date: addDays(today, -1) }))
    const recalls = (n: number) => Array.from({ length: n }, (_, i) => recall(`n${i}`, addDays(today, -1), { minutes: 10 }))
    expect(balanceOf(workspace({ attempts: exercises(2) }), today)).toMatchObject({ share: null, state: 'inconnu' })
    expect(balanceOf(workspace({ attempts: [...exercises(4), ...recalls(4)] }), today)).toMatchObject({ course: 40, practice: 80, state: 'equilibre' })
    expect(balanceOf(workspace({ attempts: [...exercises(2), ...recalls(8)] }), today).state).toBe('trop_de_cours')
    expect(balanceOf(workspace({ attempts: exercises(4) }), today).state).toBe('trop_d_exercices')
    expect(balanceOf(workspace({ attempts: [...exercises(4), ...recalls(7)], deadlines: [colle()] }), today)).toMatchObject({ target: 0.5, state: 'equilibre' })
    // Le travail trop ancien ne compte plus.
    expect(balanceOf(workspace({ attempts: exercises(4) }), addDays(today, 10)).practice).toBe(0)
  })
})
