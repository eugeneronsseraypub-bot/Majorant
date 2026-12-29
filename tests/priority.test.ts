import { describe, expect, it } from 'vitest'
import { mergeRecord } from '../src/backup/merge'
import { addDays } from '../src/domain/dates'
import type { Attempt, Exercise, Workspace } from '../src/domain/schema'
import { pick } from '../src/pedagogy/choice'
import { errorCycle } from '../src/pedagogy/error-cycle'
import { skillMastery, SOLID_LEVEL } from '../src/pedagogy/mastery'
import { exerciseState } from '../src/pedagogy/picked'
import { chapterFocus, exampleOf, isHidden, isSpent, servesOf } from '../src/pedagogy/priority'
import { chapterProgress } from '../src/pedagogy/progress'
import { nextExercise, skillSession } from '../src/pedagogy/session'
import { exerciseGroups, homeCards } from '../src/planning/day-list'
import { buildDossier } from '../src/planning/dossier'
import { buildDayPlan } from '../src/planning/engine'
import { openChapters } from '../src/planning/pathway'
import { chapterPaces, trainingOf } from '../src/planning/training'
import { describeThread } from '../src/relay/threads'
import { attempt, chapter, errorEntry, exercise, knowledge, skill, subject, workspace } from './factories'

const today = '2026-01-20'
const noon = (date: string) => new Date(`${date}T12:00:00`)
const items = (ws: Workspace, date = today) => trainingOf(ws, date, () => 0).items.filter((i) => i.source === 'practice')

/** Deux méthodes essentielles, une utile, une bonus, et l'épreuve finale. `n` énoncés par étape. */
function sorted(v: Partial<Workspace> = {}, n = 3): Workspace {
  const ranks = ['essentiel', 'essentiel', 'utile', 'bonus'] as const
  const stages: Exercise['stage'][] = ['comprehension', 'application', 'intermediaire', 'difficile']
  return workspace({
    subjects: [subject({ id: 's' })],
    chapters: [chapter({ id: 'c', status: 'en_cours', title: 'Chapitre trié' })],
    knowledge: [0, 1, 2, 3].map((i) => knowledge({ id: `n${i}`, title: `Point ${i}` })),
    skills: ranks.map((rank, i) => skill({ id: `k${i}`, label: `Méthode ${i}`, rank, serves: `Tombé au devoir ${i}`, knowledgeIds: [`n${i}`] })),
    exercises: [
      ...ranks.flatMap((_, k) => stages.flatMap((stage) => Array.from({ length: n }, (_, i) => exercise({ id: `x${k}-${stage}-${i}`, title: `Exercice ${k} ${stage} ${i}`, stage, skillIds: [`k${k}`] })))),
      exercise({ id: 'fin', title: 'Épreuve finale', stage: 'difficile', skillIds: ['k0', 'k1'], statement: 'Sujet secret', final: true, targetMinutes: 40 }),
    ],
    ...v,
  })
}
const solid = (k: string): Attempt[] => [
  attempt({ skillIds: [k], date: addDays(today, -4) }),
  attempt({ skillIds: [k], stage: 'intermediaire', date: addDays(today, -2) }),
]
const tried = (e: Exercise, date: string, result: Attempt['result'], autonomy: Attempt['autonomy'] = 'seul') =>
  attempt({ targetId: e.id, label: e.title, chapterId: e.chapterId, skillIds: e.skillIds, stage: e.stage, date, result, autonomy, createdAt: `${date}T10:00:00.000Z` })

describe('chapitre trié', () => {
  it('ne travaille que l’essentiel tant qu’il n’est pas solide', () => {
    const ws = sorted()
    expect(new Set(items(ws).map((i) => i.skillId))).toEqual(new Set(['k0']))
    const ahead = trainingOf(ws, today, () => 0).ahead(600, new Set())
    expect([...items(ws), ...ahead].map((i) => i.skillId)).toEqual(['k0', 'k1'])
    expect(chapterFocus(ws, 'c')).toMatchObject({ solid: 0, waiting: [{ id: 'k2' }, { id: 'k3' }], final: { state: 'cachee' } })
    expect(chapterPaces(ws, today)).toMatchObject([{ skills: 2, sorted: true }])
  })
  it('commence par l’exercice, sans récitation ni question de compréhension, et dit à quoi il sert', () => {
    const ws = sorted()
    expect(items(ws)[0]).toMatchObject({ exerciseId: 'x0-intermediaire-0', title: 'Exercice 0 intermediaire 0', detail: 'Méthode 0', reason: 'Tombé au devoir 0' })
    expect(skillSession(ws, ws.skills[0]!, today).next).toMatchObject({ type: 'exercice', exercise: { stage: 'intermediaire' } })
    expect(chapterProgress(ws, 'c', today).next).toMatchObject({ type: 'exercice', exercise: { id: 'x0-intermediaire-0' } })
  })
  it('fait passer un exercice tombé à un devoir devant les autres', () => {
    const ws = sorted()
    ws.exercises.find((e) => e.id === 'x0-intermediaire-2')!.serves = 'TD, exercice 8'
    expect(items(ws)[0]).toMatchObject({ exerciseId: 'x0-intermediaire-2', reason: 'TD, exercice 8' })
  })
  it('ouvre l’épreuve finale quand l’essentiel est solide, puis l’utile, puis le bonus', () => {
    const ready = sorted({ attempts: [...solid('k0'), ...solid('k1')] })
    expect(items(ready)[0]).toMatchObject({ key: 'final:fin', exerciseId: 'fin', minutes: 40 })
    expect(items(ready).some((i) => i.skillId === 'k2')).toBe(false)
    expect(chapterProgress(ready, 'c', today).next).toMatchObject({ type: 'exercice', exercise: { id: 'fin' } })
    const final = ready.exercises.find((e) => e.id === 'fin')!
    const after = { ...ready, attempts: [...ready.attempts, tried(final, addDays(today, -1), 'reussi')] }
    expect(chapterFocus(after, 'c')).toMatchObject({ final: { state: 'faite' }, waiting: [{ id: 'k3' }] })
    expect(items(after)[0]).toMatchObject({ skillId: 'k2' })
    expect(chapterFocus({ ...after, attempts: [...after.attempts, ...solid('k2')] }, 'c')!.waiting).toEqual([])
  })
  it('n’attend pas l’utile pour ouvrir le chapitre suivant', () => {
    const more = [1, 2].map((n) => chapter({ id: `d${n}`, order: n + 1, status: 'en_cours' }))
    const base = sorted()
    const ws = { ...base, chapters: [...base.chapters, ...more], skills: [...base.skills, ...more.map((c) => skill({ id: `k-${c.id}`, chapterId: c.id }))], exercises: [...base.exercises, ...more.map((c) => exercise({ chapterId: c.id, skillIds: [`k-${c.id}`] }))] }
    expect(openChapters(ws, today)).toEqual(new Set(['c', 'd1']))
    expect(openChapters({ ...ws, attempts: [...solid('k0'), ...solid('k1')] }, today)).toEqual(new Set(['c', 'd1', 'd2']))
  })
  it('cache l’épreuve finale partout avant l’heure', () => {
    const ws = sorted()
    const final = ws.exercises.find((e) => e.final)!
    expect(isHidden(final, ws)).toBe(true)
    expect(pick(ws, [final], 'difficile', today)).toBeNull()
    expect(exerciseGroups(ws, today, null, () => true)[0]!.exercises).not.toContain(final)
    for (const thread of ['chapitre:c', 'competence:k0', 'exercice:fin']) expect(describeThread(ws, thread, today)?.context ?? '').not.toMatch(/Épreuve finale|Sujet secret/)
    expect(JSON.stringify(buildDossier(ws, noon(today), today))).not.toContain('Sujet secret')
    expect(isHidden(final, { ...ws, attempts: [...solid('k0'), ...solid('k1')] })).toBe(false)
  })
  it('transmet le tri à Jarvis', () => {
    const [own] = buildDossier(sorted(), noon(today), today).chapitres
    expect(own).toMatchObject({ tri: { essentiels: 2, essentiels_solides: 0 }, competences: [{ rang: 'essentiel', sert_a: 'Tombé au devoir 0' }, { rang: 'essentiel' }, { rang: 'utile' }, { rang: 'bonus' }] })
    expect(describeThread(sorted(), 'competence:k0', today)!.context).toContain('Rang dans le chapitre : essentiel. Tombé au devoir 0.')
  })
  it('laisse un chapitre non trié comme avant', () => {
    const base = sorted()
    const ws = { ...base, skills: base.skills.map(({ rank: _rank, serves: _serves, ...s }) => s) }
    expect(chapterFocus(ws, 'c')).toBeNull()
    expect(items(ws)[0]!.title).toMatch(/^Cours puis exercice/)
    expect(JSON.stringify(buildDossier(ws, noon(today), today))).not.toMatch(/"tri"|"rang"/)
  })
})

describe('fin des boucles', () => {
  it('propose le jour même un exercice proche, seul, après une aide ou un échec, une seule fois', () => {
    const ws = sorted()
    const [first, second] = ws.exercises.filter((e) => e.id.startsWith('x0-application'))
    for (const done of [tried(first!, today, 'reussi', 'indice'), tried(first!, today, 'echec')]) {
      expect(items({ ...ws, attempts: [done] })[0]).toMatchObject({ skillId: 'k0', exerciseId: second!.id, reason: 'Un exercice proche, seul cette fois' })
    }
    expect(items({ ...ws, attempts: [tried(first!, today, 'echec'), tried(second!, today, 'echec')] }).some((i) => i.skillId === 'k0')).toBe(false)
    expect(items({ ...ws, attempts: [tried(first!, today, 'reussi')] }).some((i) => i.skillId === 'k0')).toBe(false)
  })
  it('ne redonne jamais une troisième fois un énoncé raté deux fois', () => {
    let ws = sorted({}, 2)
    for (let day = 0; day < 25; day++) {
      const date = addDays(today, day)
      for (const item of buildDayPlan(ws, noon(date)).today) {
        const chosen = ws.exercises.find((e) => e.id === item.exerciseId)
        if (chosen) ws = { ...ws, attempts: [...ws.attempts, tried(chosen, date, 'echec')] }
      }
    }
    const counts = ws.exercises.map((e) => ws.attempts.filter((a) => a.targetId === e.id).length)
    expect(Math.max(...counts)).toBe(2)
    const [k0] = ws.skills
    const later = addDays(today, 30)
    expect(nextExercise(ws, k0!, later)).toMatchObject({ type: 'a_ajouter', spent: true })
    expect(items(ws, later)[0]).toMatchObject({ skillId: 'k0', title: 'Comprendre autrement : Méthode 0' })
    expect(describeThread(ws, 'competence:k0', later)!.context).toContain('il lui faut une autre explication')
    // Un nouvel énoncé, écrit par Claude par exemple, relance la compétence.
    const fresh = exercise({ id: 'neuf', skillIds: ['k0'], origin: 'genere' })
    expect(items({ ...ws, exercises: [...ws.exercises, fresh] }, later)[0]).toMatchObject({ exerciseId: 'neuf' })
  })
  it('compte les échecs depuis la dernière réussite seulement', () => {
    const x = exercise({ id: 'x' })
    const fails = [tried(x, '2026-01-01', 'echec'), tried(x, '2026-01-02', 'partiel')]
    expect(isSpent('x', fails)).toBe(true)
    expect(exerciseState(x, { attempts: fails })).toBe('Raté deux fois')
    expect(isSpent('x', [...fails, tried(x, '2026-01-03', 'reussi')])).toBe(false)
    expect(isSpent('x', [tried(x, '2026-01-03', 'reussi', 'indice'), fails[0]!])).toBe(false)
  })
  it('mène au bout en travaillant un peu chaque jour, sans rien refaire pour rien', () => {
    let ws = sorted()
    let finalDay: number | null = null
    for (let day = 0; day < 14 && finalDay === null; day++) {
      const date = addDays(today, day)
      for (const item of buildDayPlan(ws, noon(date)).today) {
        const chosen = ws.exercises.find((e) => e.id === item.exerciseId)
        if (!chosen) continue
        if (chosen.final) finalDay = day
        ws = { ...ws, attempts: [...ws.attempts, tried(chosen, date, 'reussi')] }
      }
    }
    expect(finalDay).not.toBeNull()
    expect(finalDay!).toBeLessThanOrEqual(6)
    expect(ws.skills.slice(0, 2).every((s) => skillMastery(s.id, ws.attempts).level >= SOLID_LEVEL)).toBe(true)
  })
  it('fait revenir une méthode solide après une semaine, quitte à refaire un ancien exercice', () => {
    const base = sorted({}, 1)
    const own = base.exercises.filter((e) => e.skillIds[0] === 'k0' && !e.final && e.stage !== 'comprehension')
    const ws = { ...base, attempts: own.map((e, i) => tried(e, addDays(today, i - 12), 'reussi')) }
    expect(items(ws)[0]).toMatchObject({ skillId: 'k0', exerciseId: expect.stringMatching(/^x0-/) })
    expect(items(ws, addDays(today, -8))[0]).toMatchObject({ skillId: 'k1' })
  })
  it('ne renvoie réciter le cours que si l’erreur vient du cours', () => {
    const ws = sorted()
    const error = (category: 'cours' | 'methode' | 'comprehension') => errorEntry({ skillIds: ['k0'], stage: 'application', category, nextReviewOn: today })
    expect(errorCycle(ws, error('cours'), today).next).toMatchObject({ type: 'connaissance' })
    expect(errorCycle(ws, error('comprehension'), today).next).toMatchObject({ type: 'exercice' })
  })
  it('montre toujours une chose à faire dans la matière', () => {
    const cards = homeCards(sorted(), noon(today))
    expect(cards).toHaveLength(1)
    expect(cards[0]!.items[0]).toMatchObject({ exerciseId: 'x0-intermediaire-0', reason: 'Tombé au devoir 0' })
  })
})

describe('« ça sert à » et exemple corrigé', () => {
  const example = { statement: 'Énoncé', solution: 'Corrigé' }
  it('prend celui de l’exercice, sinon celui de sa compétence', () => {
    const skills = [skill({ id: 'a' }), skill({ id: 'b', serves: 'TD', example })]
    const x = exercise({ skillIds: ['a', 'b'] })
    expect(servesOf(x, skills)).toBe('TD')
    expect(exampleOf(x, skills)).toBe(example)
    expect(servesOf({ ...x, serves: 'DS' }, skills)).toBe('DS')
    expect(exampleOf({ ...x, final: true }, skills)).toBeUndefined()
  })
})

describe('fusion d’un tri', () => {
  const at = (day: string) => `2026-01-${day}T00:00:00.000Z`
  it('complète la compétence de l’appareil sans rien y remplacer', () => {
    const local = skill({ id: 'k', label: 'Mon intitulé', level: 3, assessedAt: at('09'), updatedAt: at('09') })
    const merged = mergeRecord('skills', local, { ...local, label: 'Autre', level: 0, assessedAt: null, updatedAt: at('01'), rank: 'essentiel', serves: 'DS' })
    expect(merged).toEqual({ ...local, rank: 'essentiel', serves: 'DS' })
    expect(mergeRecord('skills', merged!, { ...local, rank: 'bonus', updatedAt: at('01') })).toBeNull()
  })
  it('garde le ressenti et la liste à faire quand la version reçue est plus récente', () => {
    const own = skill({ level: 2, assessedAt: at('02'), updatedAt: at('02') })
    expect(mergeRecord('skills', own, { ...own, label: 'Nouveau', level: 0, assessedAt: null, updatedAt: at('05') })).toMatchObject({ label: 'Nouveau', level: 2, assessedAt: at('02') })
    const x = exercise({ picked: { at: at('02'), by: 'etudiant' }, updatedAt: at('02') })
    const { picked, ...rest } = x
    expect(mergeRecord('exercises', x, { ...rest, title: 'Corrigé', updatedAt: at('05') })).toMatchObject({ title: 'Corrigé', picked })
    expect(mergeRecord('exercises', x, { ...rest, updatedAt: at('01') })).toBeNull()
  })
})
