import { expect, it } from 'vitest'
import { redirect, sameContent } from '../src/backup/merge'
import { addDays } from '../src/domain/dates'
import type { Attempt, Exercise, Workspace } from '../src/domain/schema'
import { pick } from '../src/pedagogy/choice'
import { streakIn } from '../src/pedagogy/mastery'
import { nextExercise, sheetsLeft, skillSession } from '../src/pedagogy/session'
import { placeInSheet, sourceRank } from '../src/pedagogy/source'
import { trainingOf } from '../src/planning/training'
import { attempt, chapter, document, exercise, knowledge, skill, subject, workspace } from './factories'

const today = '2026-01-20'
const td = { origin: 'genere', transcribed: true, documentId: 'td', page: 1 } as const
const done = (e: Exercise, days: number, v: Partial<Attempt> = {}) =>
  attempt({ targetId: e.id, skillIds: e.skillIds, chapterId: e.chapterId, stage: e.stage, date: addDays(today, -days), createdAt: `${addDays(today, -days)}T10:00:00.000Z`, ...v })
/** Un exercice de Claude par étape, et trois exercices du TD, dont aucun n'est une application directe. */
const base = (v: Partial<Workspace> = {}): Workspace => workspace({
  subjects: [subject({ id: 's' })],
  chapters: [chapter({ id: 'c', subjectId: 's', status: 'en_cours' })],
  documents: [document({ id: 'td', kind: 'td' }), document({ id: 'cours', kind: 'cours' })],
  skills: [skill({ id: 'k', chapterId: 'c' })],
  exercises: [
    ...(['comprehension', 'application', 'intermediaire', 'difficile'] as const).map((stage) => exercise({ id: `claude-${stage}`, chapterId: 'c', skillIds: ['k'], stage, origin: 'genere' })),
    exercise({ id: 'cours', chapterId: 'c', skillIds: ['k'], stage: 'intermediaire', ...td, documentId: 'cours' }),
    ...[1, 2].map((n) => exercise({ id: `td-${n}`, chapterId: 'c', skillIds: ['k'], stage: 'intermediaire', ...td })),
    exercise({ id: 'td-3', chapterId: 'c', skillIds: ['k'], stage: 'difficile', ...td }),
  ],
  ...v,
})
const find = (ws: Workspace, id: string) => ws.exercises.find((e) => e.id === id)!
const next = (ws: Workspace, day = today) => {
  const found = nextExercise(ws, ws.skills[0]!, day)
  return found?.type === 'exercice' ? found.exercise.id : (found?.type ?? null)
}

it('reconnaît une feuille du prof, même relevée en photo', () => {
  const ws = base()
  expect(['td-1', 'cours', 'claude-application'].map((id) => sourceRank(find(ws, id), ws.documents))).toEqual([0, 1, 2])
  const photo = { origin: 'genere', transcribed: true, documentId: null, page: null } as const
  expect(sourceRank(exercise({ ...photo, title: 'TD 8, exercice 3' }), [])).toBe(0)
  expect(sourceRank(exercise({ ...photo, title: 'Méthode du TD' }), [])).toBe(1)
  // Un titre ne suffit pas : ce que Claude a écrit reste à Claude.
  expect(sourceRank(exercise({ origin: 'genere', title: 'TD 8, comme l’exercice 3' }), [])).toBe(2)
})

it('fait passer le TD devant le cours, et le cours devant Claude', () => {
  const ws = base()
  const some = (...ids: string[]) => pick(ws, ids.map((id) => find(ws, id)), 'intermediaire', today)?.id
  expect(some('claude-intermediaire', 'cours', 'td-1')).toBe('td-1')
  expect(some('claude-intermediaire', 'cours')).toBe('cours')
})

it('commence par le TD, sans question de compréhension', () => {
  expect(next(base())).toBe('td-1')
})

it('propose le TD avant de faire réciter le cours', () => {
  const course = [knowledge({ id: 'n', chapterId: 'c', kind: 'theoreme' })]
  const ws = base({ knowledge: course, skills: [skill({ id: 'k', chapterId: 'c', knowledgeIds: ['n'] })] })
  expect(skillSession(ws, ws.skills[0]!, today).next).toMatchObject({ type: 'exercice', exercise: { id: 'td-1' } })
  expect(trainingOf(ws, today, () => 0).items.find((i) => i.source === 'practice')).toMatchObject({ exerciseId: 'td-1' })
  // Sans exercice du prof, le cours reste la première étape.
  ws.exercises = ws.exercises.filter((e) => !e.id.startsWith('td'))
  expect(skillSession(ws, ws.skills[0]!, today).next).toMatchObject({ type: 'connaissance', item: { id: 'n' } })
})

it('redescend à une application directe quand le TD a bloqué, puis revient au TD', () => {
  const ws = base()
  ws.attempts = [done(find(ws, 'td-1'), 2, { result: 'echec' })]
  expect(next(ws)).toBe('claude-application')
  ws.attempts.push(done(find(ws, 'claude-application'), 1))
  expect(next(ws)).toBe('td-2')
})

it('fait le plus dur d’abord, puis le reste du TD jusqu’au dernier exercice', () => {
  const ws = base()
  ws.attempts = [done(find(ws, 'td-1'), 9), done(find(ws, 'td-3'), 5)]
  expect(sheetsLeft(ws, ws.skills[0]!).map((e) => e.id)).toEqual(['td-2'])
  expect(next(ws)).toBe('claude-difficile')
  ws.attempts.push(done(find(ws, 'claude-difficile'), 4))
  expect(next(ws)).toBe('td-2')
  expect(trainingOf(ws, today, () => 0).items.map((i) => i.exerciseId)).toEqual(['td-2'])
  ws.attempts.push(done(find(ws, 'td-2'), 3))
  expect(sheetsLeft(ws, ws.skills[0]!)).toEqual([])
})

it('commence au niveau intermédiaire même sans TD, puis redescend d’un seul cran', () => {
  const ws = base()
  ws.exercises = ws.exercises.filter((e) => !e.id.startsWith('td') && e.id !== 'cours')
  expect(next(ws)).toBe('claude-intermediaire')
  ws.exercises.push(exercise({ id: 'claude-autre', chapterId: 'c', skillIds: ['k'], stage: 'intermediaire', origin: 'genere' }))
  ws.attempts = [done(find(ws, 'claude-difficile'), 3, { result: 'echec' })]
  expect(next(ws)).toBe('claude-intermediaire')
  // Rien de neuf juste en dessous : le cran suivant.
  ws.exercises = ws.exercises.filter((e) => e.stage !== 'intermediaire')
  expect(next(ws)).toBe('claude-application')
})

it('passe au difficile quand le chapitre se passe bien, et y renonce dès qu’il bloque', () => {
  const ws = base({ skills: [skill({ id: 'k', chapterId: 'c' }), skill({ id: 'autre', chapterId: 'c' })] })
  const won = [1, 2].map((n) => attempt({ targetId: `gagne-${n}`, skillIds: ['autre'], chapterId: 'c', stage: 'intermediaire', date: addDays(today, -4 + n) }))
  ws.attempts = won.slice(0, 1)
  expect([streakIn('c', ws.attempts), next(ws)]).toEqual([1, 'td-1'])
  ws.attempts = won
  expect([streakIn('c', ws.attempts), next(ws)]).toEqual([2, 'td-3'])
  expect(streakIn('ailleurs', ws.attempts)).toBe(0)
  ws.attempts = [...won, attempt({ targetId: 'rate', skillIds: ['autre'], chapterId: 'c', stage: 'difficile', result: 'partiel', date: today })]
  expect([streakIn('c', ws.attempts), next(ws)]).toEqual([0, 'td-1'])
})

it('garde l’annale pour après un premier exercice, même quand le chapitre se passe bien', () => {
  const ws = base({ skills: [skill({ id: 'k', chapterId: 'c' }), skill({ id: 'autre', chapterId: 'c' })] })
  const annale = exercise({ id: 'ds', title: 'DS 5, exercice 2', chapterId: 'c', skillIds: ['k'], stage: 'transversal', ...td })
  ws.exercises = [annale, ...ws.exercises.filter((e) => e.id === 'td-1')]
  ws.attempts = [1, 2].map((n) => attempt({ targetId: `gagne-${n}`, skillIds: ['autre'], chapterId: 'c', stage: 'intermediaire', date: addDays(today, -6 + n) }))
  expect(next(ws)).toBe('td-1')
  ws.attempts.push(done(find(ws, 'td-1'), 2))
  expect(next(ws)).toBe('ds')
  // Rien d'autre d'un niveau suffisant : elle ouvre la compétence.
  ws.exercises = [annale]
  ws.attempts = []
  expect(next(ws)).toBe('ds')
})

it('prend la fin de la feuille avant son début, puis les annales, puis le hors programme', () => {
  const sheet = (n: number, stage: Exercise['stage'] = 'difficile') => exercise({ id: `t${n}`, title: `TD 8, exercice ${n}`, chapterId: 'c', skillIds: ['k'], stage, ...td })
  const ws = base({ exercises: [sheet(1, 'application'), sheet(2, 'intermediaire'), sheet(9, 'intermediaire'), sheet(12), sheet(20),
    exercise({ id: 'ds-a', title: 'DS 5, exercice 2, questions 1 à 5', chapterId: 'c', skillIds: ['k'], stage: 'transversal', ...td, documentId: null, page: null }),
    exercise({ id: 'ds-b', title: 'DS 5, exercice 2, questions 6 à 9', chapterId: 'c', skillIds: ['k'], stage: 'transversal', ...td, documentId: null, page: null }),
    exercise({ id: 'hors', title: 'Hors programme : un théorème', chapterId: 'c', skillIds: ['k'], stage: 'transversal', origin: 'genere' })] })
  expect(placeInSheet({ title: 'TD 8, exercice 12' })).toBe(12)
  const seen: string[] = []
  for (let day = 12; day > 0; day--) {
    const id = next(ws, addDays(today, -day))
    const chosen = ws.exercises.find((e) => e.id === id)
    if (!chosen) break
    seen.push(chosen.id)
    ws.attempts.push(done(chosen, day))
  }
  // L'application directe n'est jamais demandée.
  expect(seen).toEqual(['t9', 't20', 'ds-a', 'ds-b', 't12', 'hors', 't2'])
})

it('relie un TD ajouté ailleurs aux compétences de l’appareil, par leur nom', () => {
  const there = { subjects: [], chapters: [chapter({ id: 'c' })], documents: [], exercises: [], skills: [skill({ id: 'ailleurs', chapterId: 'c', label: 'Prolonger  une fonction' }), skill({ id: 'autre', chapterId: 'd', label: 'Prolonger une fonction' })] }
  const here = { ...there, skills: [skill({ id: 'ici', chapterId: 'c', label: 'Prolonger une fonction' })] }
  const alias = sameContent(there, here)
  expect([...alias]).toEqual([['ailleurs', 'ici']])
  expect(redirect(exercise({ skillIds: ['ailleurs', 'x'] }), alias).skillIds).toEqual(['ici', 'x'])
})

it('n’ajoute pas deux fois un exercice de TD déjà relevé sur l’appareil', () => {
  const side = (id: string, v: Partial<Exercise> = {}) => ({ subjects: [], chapters: [], documents: [], skills: [], exercises: [exercise({ id, chapterId: 'c', title: 'TD 8, exercice 3', ...td, ...v })] })
  expect(sameContent(side('ailleurs'), side('ici')).get('ailleurs')).toBe('ici')
  expect(sameContent(side('ailleurs'), side('ici', { chapterId: 'd' })).size).toBe(0)
  expect(sameContent(side('ailleurs'), side('ici', { transcribed: undefined })).size).toBe(0)
})
