/** Une seule liste à faire : ce que l'étudiant ou Claude y met s'y retrouve partout, sous le même nom. */
import { describe, expect, it } from 'vitest'
import type { Workspace } from '../src/domain/schema'
import { exerciseState, isPicked, pickedExercises } from '../src/pedagogy/picked'
import { chapterProgress } from '../src/pedagogy/progress'
import { skillSession } from '../src/pedagogy/session'
import { chapterNext, doneToday, exerciseGroups, listedToday, nextUp, proposedIn, subjectChoices } from '../src/planning/day-list'
import { buildDossier } from '../src/planning/dossier'
import { buildDayPlan } from '../src/planning/engine'
import { describeThread } from '../src/relay/threads'
import { attempt, chapter, errorEntry, exercise, skill, subject, task, workspace } from './factories'

const today = '2027-01-05'
const now = new Date(`${today}T17:00:00`)
const at = (time: string, date = today) => new Date(`${date}T${time}:00`).toISOString()

/** Deux matières, deux chapitres ouverts chacune, deux compétences et trois exercices par chapitre. */
const base = (v: Partial<Workspace> = {}): Workspace => {
  const chapters = ['m1', 'm2', 'p1', 'p2'].map((id, i) => chapter({ id, title: `Chapitre ${id}`, subjectId: id[0]!, order: i, status: 'en_cours' }))
  const settings = { ...workspace().settings, weekdayMinutes: 90 }
  return workspace({
    settings, chapters,
    subjects: [subject({ id: 'm', name: 'Maths', weight: 8 }), subject({ id: 'p', name: 'Physique', weight: 2 })],
    skills: chapters.flatMap((c) => [0, 1].map((n) => skill({ id: `k-${c.id}-${n}`, chapterId: c.id, label: `Compétence ${c.id} ${n}` }))),
    exercises: chapters.flatMap((c) => [0, 1, 2].map((n) => exercise({ id: `x-${c.id}-${n}`, chapterId: c.id, title: `Exercice ${c.id} ${n}`, skillIds: [`k-${c.id}-${n % 2}`], targetMinutes: 20 }))),
    ...v,
  })
}
const pick = (ws: Workspace, id: string, v: object = {}): Workspace => ({ ...ws, exercises: ws.exercises.map((e) => (e.id === id ? { ...e, picked: { at: at('16:00'), by: 'etudiant' as const, ...v } } : e)) })
const keys = (ws: Workspace) => buildDayPlan(ws, now).today.map((i) => i.key)

describe('exercice mis dans la liste', () => {
  it('passe en tête, sous son titre exact, et une seule fois', () => {
    const ws = pick(base(), 'x-p2-2')
    const [first, ...rest] = buildDayPlan(ws, now).today
    expect(first).toMatchObject({ exerciseId: 'x-p2-2', title: 'Exercice p2 2', detail: 'Compétence p2 0', reason: 'Choisi par toi, Chapitre p2', minutes: 20, picked: 'etudiant' })
    // La même compétence n'est pas proposée une deuxième fois sous un autre nom.
    expect(rest.some((i) => i.skillId === 'k-p2-0')).toBe(false)
    expect(new Set(keys(ws)).size).toBe(keys(ws).length)
  })
  it('reste derrière ce qui est à rendre le jour même', () => {
    const ws = pick(base({ tasks: [task({ title: 'DM 3', kind: 'dm', dueDate: today, estimatedMinutes: 30 })] }), 'x-p2-2')
    expect(buildDayPlan(ws, now).today.slice(0, 2).map((i) => i.title)).toEqual(['DM 3', 'Exercice p2 2'])
  })
  it('entre dans la liste même quand la journée est pleine', () => {
    const full = base({ settings: { ...workspace().settings, weekdayMinutes: 20 } })
    expect(keys(pick(pick(full, 'x-p2-2'), 'x-m2-1'))).toEqual(expect.arrayContaining(['picked:x-p2-2', 'picked:x-m2-1']))
  })
  it('est le même exercice à l’accueil, dans le chapitre et dans la séance', () => {
    const ws = pick(base(), 'x-p2-2', { by: 'claude' })
    expect(chapterNext(ws, 'p2', now)).toMatchObject({ listed: true, next: { exercise: { id: 'x-p2-2' }, reason: 'Proposé par Jarvis.' } })
    expect(chapterProgress(ws, 'p2', today).next).toMatchObject({ exercise: { id: 'x-p2-2' } })
    expect(skillSession(ws, ws.skills.find((s) => s.id === 'k-p2-0')!, today).next).toMatchObject({ exercise: { id: 'x-p2-2' } })
  })
  it('en sort une fois essayé, ou retiré, et y revient s’il est choisi de nouveau', () => {
    const ws = pick(base(), 'x-m1-0')
    const chosen = ws.exercises.find((e) => e.id === 'x-m1-0')!
    const tried = (time: string) => ({ ...ws, attempts: [attempt({ targetId: 'x-m1-0', chapterId: 'm1', skillIds: ['k-m1-0'], date: today, createdAt: at(time) })] })
    expect([isPicked(chosen, ws), isPicked(chosen, tried('15:00')), isPicked(chosen, tried('16:30'))]).toEqual([true, true, false])
    expect(isPicked({ ...chosen, picked: { ...chosen.picked!, removed: true } }, ws)).toBe(false)
    expect(isPicked({ ...chosen, picked: { at: at('17:00'), by: 'etudiant' } }, tried('16:30'))).toBe(true)
  })
  it('laisse tomber l’application directe de Jarvis une fois un autre exercice du chapitre réussi seul, jamais celle de l’étudiant', () => {
    const waits = (by: 'claude' | 'etudiant', stage: 'application' | 'intermediaire', v: Parameters<typeof attempt>[0] = {}) => {
      const ws = pick(base(), 'x-m1-0', { by })
      const chosen = { ...ws.exercises.find((e) => e.id === 'x-m1-0')!, stage }
      return isPicked(chosen, { attempts: [attempt({ targetId: 'x-m1-1', chapterId: 'm1', skillIds: ['k-m1-1'], date: today, createdAt: at('16:30'), ...v })] })
    }
    expect(waits('claude', 'application')).toBe(false)
    expect([waits('etudiant', 'application'), waits('claude', 'intermediaire')]).toEqual([true, true])
    // Raté, aidé, plus ancien ou dans un autre chapitre : elle sert encore.
    for (const v of [{ result: 'echec' as const }, { autonomy: 'indice' as const }, { createdAt: at('15:00') }, { chapterId: 'm2' }]) expect(waits('claude', 'application', v)).toBe(true)
  })
  it('garde l’ordre des choix, les plus récents d’abord d’un jour à l’autre', () => {
    const ws = pick(pick(pick(base(), 'x-m1-0', { at: at('20:00', '2027-01-04') }), 'x-m2-0', { at: at('16:30') }), 'x-p1-0', { at: at('16:00') })
    expect(pickedExercises(ws).map((e) => e.id)).toEqual(['x-p1-0', 'x-m2-0', 'x-m1-0'])
  })
  it('ne rouvre pas un chapitre connu : l’exercice s’y discute seul', () => {
    const ws = pick(base(), 'x-m1-0')
    const known = { ...ws, chapters: ws.chapters.map((c) => (c.id === 'm1' ? { ...c, status: 'connu' as const } : c)) }
    expect(buildDayPlan(known, now).today[0]).toMatchObject({ exerciseId: 'x-m1-0' })
    expect(buildDayPlan(known, now).today[0]!.skillId).toBeUndefined()
  })
})

describe('annale du jour', () => {
  const hard = exercise({ id: 'annale', title: 'DS 4, exercice 5', chapterId: 'm1', skillIds: ['k-m1-0'], stage: 'transversal', targetMinutes: 50, origin: 'genere', transcribed: true })
  const errors = Array.from({ length: 9 }, (_, i) => errorEntry({ id: `e${i}`, subjectId: 'p', chapterId: 'p1', nextReviewOn: today }))
  const ready = attempt({ targetId: 'gagne', chapterId: 'm1', skillIds: ['k-m1-0'], stage: 'intermediaire', date: '2027-01-04', createdAt: at('17:00', '2027-01-04') })
  const ws = base({ errors, attempts: [ready], subjects: ['m', 'p'].map((id) => subject({ id, name: id, weight: 4 })) })
  const full = { ...ws, exercises: [...ws.exercises, hard] }

  it('garde sa place dans la journée, même quand les erreurs la rempliraient', () => {
    expect(keys(ws)).toContain('errors')
    const plan = buildDayPlan(full, now)
    expect(plan.today.map((i) => i.key)).toContain('challenge:annale')
    expect(plan.plannedMinutes).toBeLessThanOrEqual(plan.capacityMinutes)
  })
  it('ne s’impose ni l’objectif atteint, ni dans une matière qu’il n’a pas choisie', () => {
    const spent = { ...full, attempts: [ready, attempt({ targetId: 'x-p2-0', chapterId: 'p2', skillIds: ['k-p2-0'], date: today, minutes: 90 })] }
    expect(keys(spent)).not.toContain('challenge:annale')
    expect(buildDayPlan({ ...full, settings: { ...full.settings, focus: { date: today, subjectId: 'p' } } }, now).today[0]!.subjectId).toBe('p')
  })
})

describe('matière choisie pour la journée', () => {
  const focused = (subjectId: string, date = today) => ({ ...base(), settings: { ...base().settings, focus: { date, subjectId } } })
  const subjects = (ws: Workspace) => buildDayPlan(ws, now).today.map((i) => i.subjectId)
  it('passe devant et remplit la journée, pour ce jour seulement', () => {
    expect(subjects(base())[0]).toBe('m')
    expect(new Set(subjects(focused('p')))).toEqual(new Set(['p']))
    expect(subjects(focused('p', '2027-01-04'))).toEqual(subjects(base()))
    expect(subjects(focused('disparue'))).toEqual(subjects(base()))
  })
  it('laisse voir ce qui presse ailleurs, derrière', () => {
    const ws = { ...focused('p'), tasks: [task({ title: 'DM 3', kind: 'dm' as const, subjectId: 'm', dueDate: today, estimatedMinutes: 30 })] }
    const plan = buildDayPlan(ws, now)
    expect(plan.today[0]!.subjectId).toBe('p')
    expect(plan.today.map((i) => i.title)).toContain('DM 3')
  })
  it('propose les matières où il reste à faire', () => {
    const ws = { ...base(), subjects: [...base().subjects, subject({ id: 'v', name: 'Vide' })] }
    expect(subjectChoices(ws, buildDayPlan(ws, now), today).map((s) => s.name)).toEqual(['Maths', 'Physique'])
  })
})

describe('chapitre et liste du jour', () => {
  it('annoncent le même exercice', () => {
    const ws = base()
    const item = buildDayPlan(ws, now).today.find((i) => i.refId === 'm1')!
    expect(chapterNext(ws, 'm1', now)).toMatchObject({ listed: true, next: { exercise: { id: item.exerciseId } } })
    expect(listedToday(buildDayPlan(ws, now)).has(item.exerciseId!)).toBe(true)
  })
  it('laissent la correction d’une erreur au carnet', () => {
    const ws = base({ errors: [errorEntry({ chapterId: 'm1', skillIds: ['k-m1-0'], nextReviewOn: today, createdAt: at('10:00', '2027-01-01') })] })
    expect(chapterNext(ws, 'm1', now).listed).toBe(false)
  })
})

describe('exercice suivant', () => {
  const rendu = (ws: Workspace, id: string, result: 'reussi' | 'echec' = 'reussi'): Workspace => {
    const { chapterId, skillIds } = ws.exercises.find((e) => e.id === id)!
    return { ...ws, attempts: [...ws.attempts, attempt({ targetId: id, chapterId, skillIds, result, date: today, createdAt: at('16:50') })] }
  }
  it('est le premier exercice de la liste du jour, jamais celui qu’il vient de rendre', () => {
    const ws = rendu(base(), 'x-m1-0')
    const next = nextUp(ws, now, 'x-m1-0')!
    expect(next).toEqual(buildDayPlan(ws, now).today.find((i) => i.source === 'practice'))
    expect(next.exerciseId).not.toBe('x-m1-0')
    // Pas encore noté, ou choisi de nouveau : il ne revient pas juste après.
    expect(nextUp(pick(base(), 'x-m1-0'), now, 'x-m1-0')!.exerciseId).not.toBe('x-m1-0')
  })
  it('laisse passer devant ce qui est à rendre le jour même', () => {
    const ws = base({ tasks: [task({ title: 'DM 3', kind: 'dm', dueDate: today, estimatedMinutes: 30 })] })
    expect(nextUp(rendu(ws, 'x-m1-0'), now, 'x-m1-0')!.title).toBe('DM 3')
  })
  it('continue dans la même matière quand la journée est remplie, sans jamais laisser sans suite', () => {
    let ws = base({ settings: { ...workspace().settings, weekdayMinutes: 0, weekendMinutes: 0 } })
    const seen: string[] = []
    for (let id = 'x-p1-0'; ; ) {
      ws = rendu(ws, id)
      seen.push(id)
      const next = nextUp(ws, now, id)
      if (!next?.exerciseId) break
      expect(seen).not.toContain(next.exerciseId)
      id = next.exerciseId
    }
    // Une compétence par jour : les huit y passent, puis plus rien n'est à proposer.
    expect(seen).toHaveLength(8)
  })
  it('n’invente rien quand il n’y a plus d’exercice', () => {
    expect(nextUp(workspace(), now, 'x')).toBeNull()
  })
})

it('retient ce qui est fait aujourd’hui, exercices et récitations compris', () => {
  const ws = base({
    tasks: [task({ title: 'Fiche', completedAt: at('16:00') }), task({ title: 'Hier', completedAt: at('16:00', '2027-01-04') })],
    attempts: [attempt({ targetId: 'x-m1-0', label: 'Exercice m1 0', date: today }), attempt({ targetId: 'x-m1-1', label: 'Exercice m1 1', date: today }), attempt({ targetId: 'n', targetType: 'connaissance', date: today }), attempt({ date: '2027-01-04' })],
  })
  const done = doneToday(ws, today)
  expect([done.tasks.map((t) => t.title), done.exercises.map((a) => a.label), done.recited]).toEqual([['Fiche'], ['Exercice m1 1', 'Exercice m1 0'], 1])
})

it('retrouve un exercice par son titre, son chapitre ou sa compétence, avec son résultat', () => {
  const ws = base({ attempts: [attempt({ targetId: 'x-m1-0', chapterId: 'm1', date: today, result: 'reussi', autonomy: 'indice' })] })
  const found = (subjectId: string | null, word: string) => exerciseGroups(ws, today, subjectId, (text) => text.includes(word)).map((g) => [g.chapterId, g.exercises.length])
  expect(found(null, '')).toEqual([['m1', 3], ['m2', 3], ['p1', 3], ['p2', 3]])
  expect([found('p', ''), found(null, 'Exercice m1 0'), found(null, 'Compétence p1 1'), found(null, 'Chapitre m2')]).toEqual([[['p1', 3], ['p2', 3]], [['m1', 1]], [['p1', 1]], [['m2', 3]]])
  // Matière par matière, et les chapitres ouverts sont marqués.
  const later = { ...ws, chapters: [...ws.chapters].reverse().map((c) => (c.id === 'm1' ? { ...c, status: 'connu' as const } : c)) }
  expect(exerciseGroups(later, today, null, () => true).map((g) => [g.chapterId, g.current])).toEqual([['m1', false], ['m2', true], ['p1', true], ['p2', true]])
  expect(ws.exercises.slice(0, 2).map((e) => exerciseState(e, ws))).toEqual(['Réussi avec aide', 'Pas encore fait'])
})

describe('ce que Claude en sait', () => {
  it('la liste de l’accueil, dans l’ordre et avec les mêmes titres', () => {
    const ws = pick(base(), 'x-p2-2')
    const { programme_du_jour: list } = buildDossier(ws, now, today)
    expect(list.a_faire.map((i) => i.quoi)).toEqual(buildDayPlan(ws, now).today.map((i) => i.title))
    expect(list.a_faire[0]).toEqual({ quoi: 'Exercice p2 2', competence: 'Compétence p2 0', chapitre: 'Chapitre p2', minutes: 20, pourquoi: 'Choisi par toi, Chapitre p2', matiere: 'Physique' })
  })
  it('ce qui passera en premier dans chaque matière', () => {
    const ws = base()
    const { programme_du_jour: list } = buildDossier(ws, now, today)
    expect(list.matiere_choisie).toBeNull()
    for (const { matiere, quoi } of list.premier_si_matiere_choisie) {
      const subjectId = ws.subjects.find((s) => s.name === matiere)!.id
      expect(buildDayPlan({ ...ws, settings: { ...ws.settings, focus: { date: today, subjectId } } }, now).today[0]!.title).toBe(quoi)
    }
    expect(list.premier_si_matiere_choisie.map((s) => s.matiere)).toEqual(['Maths', 'Physique'])
  })
  it('les exercices enregistrés de la compétence dont on parle', () => {
    expect(describeThread(base(), 'competence:k-m1-0', today)!.context).toContain('- Exercice m1 2 (application directe, pas encore fait)')
  })
  it('et l’exercice donné dans une réponse s’y rattache', () => {
    const ws = pick(base(), 'x-p1-0', { by: 'claude', question: 'q-1' })
    expect(proposedIn(ws, 'q-1').map(({ exercise: e, waiting }) => [e.id, waiting])).toEqual([['x-p1-0', true]])
    expect(proposedIn(ws, 'q-2')).toEqual([])
  })
})
