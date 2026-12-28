import { expect, it } from 'vitest'
import { redirect, sameContent } from '../src/backup/merge'
import { addDays } from '../src/domain/dates'
import type { Attempt, Exercise, Workspace } from '../src/domain/schema'
import { pick } from '../src/pedagogy/choice'
import { nextExercise, sheetsLeft, skillSession } from '../src/pedagogy/session'
import { sourceRank } from '../src/pedagogy/source'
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

it('continue le TD une fois les étapes franchies, jusqu’au dernier exercice', () => {
  const ws = base()
  ws.attempts = [done(find(ws, 'td-1'), 9), done(find(ws, 'td-3'), 5)]
  expect(sheetsLeft(ws, ws.skills[0]!).map((e) => e.id)).toEqual(['td-2'])
  expect(next(ws)).toBe('td-2')
  expect(trainingOf(ws, today, () => 0).items.map((i) => i.exerciseId)).toEqual(['td-2'])
  ws.attempts.push(done(find(ws, 'td-2'), 3))
  expect(sheetsLeft(ws, ws.skills[0]!)).toEqual([])
})

it('ne change rien à une compétence sans TD', () => {
  const ws = base()
  ws.exercises = ws.exercises.filter((e) => !e.id.startsWith('td'))
  expect(next(ws)).toBe('claude-comprehension')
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
