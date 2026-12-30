import { defaultSettings, type Attempt, type Chapter, type Deadline, type DocumentMeta, type ErrorEntry, type Exercise, type Knowledge, type Signal, type Skill, type Slot, type Subject, type Task, type Workspace } from '../src/domain/schema'

let counter = 0
const entity = () => ({ id: `id-${++counter}`, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' })

export const subject = (v: Partial<Subject> = {}): Subject => ({ ...entity(), name: 'Maths', color: 'bleu', weight: 3, order: 1, ...v })
export const chapter = (v: Partial<Chapter> = {}): Chapter => ({
  ...entity(), subjectId: 's', title: 'Suites', order: 1, status: 'termine', notes: '', reviewStage: 0, nextReviewOn: null, ...v,
})
export const task = (v: Partial<Task> = {}): Task => ({
  ...entity(), title: 'Tâche', kind: 'td', status: 'a_faire', priority: 'normale', estimatedMinutes: 30, dueDate: null, plannedFor: null,
  completedAt: null, subjectId: null, chapterId: null, deadlineId: null, notes: '', ...v,
})
export const deadline = (v: Partial<Deadline> = {}): Deadline => ({
  ...entity(), title: 'DS', kind: 'ds', date: '2026-01-10', time: null, subjectId: null, chapterIds: [], notes: '', ...v,
})
export const slot = (v: Partial<Slot> = {}): Slot => ({
  ...entity(), title: '', kind: 'cours', weekday: 1, start: '08:00', end: '10:00', week: 'toutes', subjectId: null, location: '', ...v,
})
export const skill = (v: Partial<Skill> = {}): Skill => ({ ...entity(), chapterId: 'c', label: 'Savoir', level: 0, assessedAt: null, knowledgeIds: [], ...v })
export const errorEntry = (v: Partial<ErrorEntry> = {}): ErrorEntry => ({
  ...entity(), subjectId: null, chapterId: null, category: 'calcul', skillIds: [], stage: null, source: '', description: 'Erreur', correction: '', reviewStage: 0, nextReviewOn: null, ...v,
})
export const knowledge = (v: Partial<Knowledge> = {}): Knowledge => ({
  ...entity(), chapterId: 'c', kind: 'definition', title: 'Suite convergente', content: '', origin: 'personnel', documentId: null, page: null, ...v,
})
export const exercise = (v: Partial<Exercise> = {}): Exercise => ({
  ...entity(), chapterId: 'c', title: 'Exercice', stage: 'application', skillIds: ['k'], statement: '', solution: '', targetMinutes: null,
  origin: 'personnel', documentId: null, page: null, ...v,
})
/** Par défaut : application directe réussie seul, sur la compétence « k ». Chaque essai porte sur un exercice différent. */
export const attempt = (v: Partial<Attempt> = {}): Attempt => {
  const base = entity()
  return {
    ...base, chapterId: 'c', targetType: 'exercice', targetId: `ex-${base.id}`, label: 'Exercice', skillIds: ['k'], stage: 'application', result: 'reussi',
    autonomy: 'seul', writing: null, minutes: null, targetMinutes: null, cause: null, errorId: null, date: '2026-01-01', ...v,
  }
}
export const signal = (v: Partial<Signal> = {}): Signal => ({
  ...entity(), date: '2026-01-01', kind: 'depart', slot: null, text: '', stayed: null, minutes: null, reason: null, ...v,
})
export const document = (v: Partial<DocumentMeta> = {}): DocumentMeta => ({
  ...entity(), name: 'Poly', kind: 'cours', subjectId: null, chapterIds: [], origin: null, sha256: null, size: 1000, pageCount: 1, lastPage: 1, ...v,
})
export const workspace = (v: Partial<Workspace> = {}): Workspace => ({
  subjects: [], chapters: [], tasks: [], deadlines: [], slots: [], skills: [], errors: [], documents: [], reviews: [],
  knowledge: [], exercises: [], attempts: [], signals: [], spans: [], city: [], settings: defaultSettings, ...v,
})
