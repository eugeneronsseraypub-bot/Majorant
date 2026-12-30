import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { readBackup } from '../src/backup/backup-service'
import { mergeRecord } from '../src/backup/merge'
import { MajorantDatabase } from '../src/data/db'
import { addDays } from '../src/domain/dates'
import type { Attempt, Exercise, Workspace } from '../src/domain/schema'
import { pick } from '../src/pedagogy/choice'
import { errorCycle } from '../src/pedagogy/error-cycle'
import { isFluent, skillMastery, SOLID_LEVEL } from '../src/pedagogy/mastery'
import { exerciseState } from '../src/pedagogy/picked'
import { chapterFocus, cueOf, cuesOf, exampleOf, isHidden, isSpent, servesOf, sortedShare } from '../src/pedagogy/priority'
import { chapterProgress } from '../src/pedagogy/progress'
import { realPace, roadToFinal } from '../src/pedagogy/road'
import { nextExercise, skillSession } from '../src/pedagogy/session'
import { exerciseGroups, homeCards } from '../src/planning/day-list'
import { buildDossier } from '../src/planning/dossier'
import { buildDayPlan } from '../src/planning/engine'
import { openChapters } from '../src/planning/pathway'
import { chapterPaces, trainingOf } from '../src/planning/training'
import { describeThread } from '../src/relay/threads'
import { attempt, chapter, deadline, errorEntry, exercise, knowledge, skill, subject, workspace } from './factories'

const today = '2026-01-20'
const noon = (date: string) => new Date(`${date}T12:00:00`)
const items = (ws: Workspace, date = today) => trainingOf(ws, date, () => 0).items.filter((i) => i.source === 'practice')
/** La suite, quand il reste du temps après les activités du jour. */
const rest = (ws: Workspace, date = today) => trainingOf(ws, date, () => 0).ahead(600, new Set())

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
    expect(chapterFocus(ws, 'c')).toMatchObject({ held: 0, waiting: [{ id: 'k2' }, { id: 'k3' }], final: { state: 'cachee' } })
    // Une méthode sans exercice ne retient pas la suite, mais elle n'est pas annoncée comme tenue.
    expect(chapterFocus({ ...ws, exercises: [] }, 'c')).toMatchObject({ held: 0 })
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
  it('ouvre l’épreuve finale quand l’essentiel est solide, puis l’utile avec le temps qui reste, puis le bonus', () => {
    const ready = sorted({ attempts: [...solid('k0'), ...solid('k1')] })
    expect(items(ready)[0]).toMatchObject({ key: 'final:fin', exerciseId: 'fin', minutes: 40 })
    expect(items(ready).some((i) => i.skillId === 'k2')).toBe(false)
    expect(chapterProgress(ready, 'c', today).next).toMatchObject({ type: 'exercice', exercise: { id: 'fin' } })
    const final = ready.exercises.find((e) => e.id === 'fin')!
    const after = { ...ready, attempts: [...ready.attempts, tried(final, addDays(today, -1), 'reussi')] }
    expect(chapterFocus(ready, 'c')).toMatchObject({ secured: false })
    expect(chapterFocus(after, 'c')).toMatchObject({ final: { state: 'faite' }, waiting: [{ id: 'k3' }], secured: true })
    expect(items(after)).toEqual([])
    expect(rest(after)[0]).toMatchObject({ skillId: 'k2' })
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
    expect(own).toMatchObject({ tri: { essentiels: 2, essentiels_tenus: 0 }, competences: [{ rang: 'essentiel', sert_a: 'Tombé au devoir 0' }, { rang: 'essentiel' }, { rang: 'utile' }, { rang: 'bonus' }] })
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
  it('fait revenir une méthode solide après une semaine, puis deux, sans jamais redescendre à l’application directe', () => {
    const base = sorted({}, 1)
    const own = base.exercises.filter((e) => e.skillIds[0] === 'k0' && !e.final && e.stage !== 'comprehension')
    const after = (n: number) => ({ ...base, attempts: own.slice(-n).map((e, i) => tried(e, addDays(today, i - n + 1), 'reussi')) })
    const first = (ws: Workspace, days: number) => items(ws, addDays(today, days))[0]
    // L'application directe jamais faite ne sert plus à rien une fois la méthode solide.
    expect([first(after(2), 6), first(after(2), 7)]).toMatchObject([{ skillId: 'k1' }, { skillId: 'k0', exerciseId: expect.stringMatching(/^x0-(intermediaire|difficile)/) }])
    expect([first(after(3), 13), first(after(3), 14)]).toMatchObject([{ skillId: 'k1' }, { skillId: 'k0', exerciseId: expect.stringMatching(/^x0-(intermediaire|difficile)/) }])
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

describe('avancer vite dans un chapitre', () => {
  /** Un exercice intermédiaire de plus, qui travaille plusieurs méthodes à la fois. */
  const wide = (skillIds: string[]) => exercise({ id: 'large', title: 'Exercice large', stage: 'intermediaire', skillIds })
  const withWide = (skillIds: string[]) => { const ws = sorted(); return { ...ws, exercises: [...ws.exercises, wide(skillIds)] } }

  it('préfère l’exercice qui travaille le plus de méthodes pas encore solides', () => {
    const ws = withWide(['k0', 'k1'])
    expect(items(ws)[0]).toMatchObject({ exerciseId: 'large' })
    expect(skillSession(ws, ws.skills[0]!, today).next).toMatchObject({ exercise: { id: 'large' } })
    // Un bonus en plus n'avance à rien tant que l'essentiel n'est pas fait.
    expect(items(withWide(['k0', 'k3']))[0]).toMatchObject({ exerciseId: 'x0-intermediaire-0' })
    // Une méthode déjà solide non plus.
    expect(items({ ...withWide(['k1', 'k0']), attempts: solid('k1') })[0]).toMatchObject({ exerciseId: 'x0-intermediaire-0' })
  })
  it('ne redonne pas le même jour une méthode qu’un exercice de la liste travaille déjà', () => {
    const ws = withWide(['k0', 'k1'])
    expect([...items(ws), ...rest(ws)].map((i) => i.exerciseId)).toEqual(['large'])
    expect([...items(sorted()), ...rest(sorted())].map((i) => i.skillId)).toEqual(['k0', 'k1'])
    // Devoir dans deux jours : deux exercices sont au programme du jour, sauf si un seul suffit.
    const deadlines = [deadline({ chapterIds: ['c'], date: addDays(today, 2) })]
    expect([items(sorted({ deadlines })).length, items({ ...ws, deadlines }).length]).toEqual([2, 1])
  })
  it('annonce les exercices et le temps jusqu’à l’épreuve finale, au rythme réel', () => {
    const base = sorted()
    const ws = { ...base, exercises: base.exercises.map((e) => ({ ...e, targetMinutes: 20 })) }
    // Quatre exercices et l'épreuve, vingt minutes chacun, et moitié plus pour corriger et reprendre.
    expect(roadToFinal(ws, 'c', today)).toEqual({ exercises: 5, minutes: 150 })
    expect(roadToFinal({ ...ws, attempts: solid('k0') }, 'c', today)).toEqual({ exercises: 3, minutes: 90 })
    expect(roadToFinal({ ...ws, exercises: [...ws.exercises, { ...wide(['k0', 'k1']), targetMinutes: 20 }] }, 'c', today)).toEqual({ exercises: 4, minutes: 120 })
    expect(roadToFinal({ ...ws, attempts: [...solid('k0'), ...solid('k1')] }, 'c', today)).toBeNull()
    // Un exercice réussi et un raté chaque jour, vingt minutes chacun, puis vingt minutes de correction à l'écran.
    const days = [1, 2, 3, 4].map((n) => addDays(today, -n))
    const spans = days.map((date, i) => ({ id: `s${i}`, date, kind: 'ecran' as const, key: '', start: new Date(`${date}T19:00:00`).toISOString(), end: new Date(`${date}T19:20:00`).toISOString(), createdAt: '', updatedAt: '' }))
    const attempts = days.flatMap((date) => (['reussi', 'echec'] as const).map((result, i) => attempt({ chapterId: 'd', skillIds: [], result, minutes: 20, targetMinutes: 20, date, createdAt: new Date(`${date}T${i === 0 ? '18:40' : '19:00'}:00`).toISOString() })))
    expect([realPace({ attempts, spans }, today), realPace({ attempts: attempts.slice(2), spans }, today), realPace({ attempts, spans }, addDays(today, 40))]).toEqual([3, 1.5, 1.5])
    expect(roadToFinal({ ...ws, attempts, spans }, 'c', today)).toEqual({ exercises: 5, minutes: 300 })
  })
  it('réussi seul, vite et sans faute : passe à la suite sans deuxième exercice, sans changer le niveau', () => {
    const quick = (k: string, n: number, v: Partial<Attempt> = {}) => attempt({ targetId: `q${n}`, skillIds: [k], stage: 'intermediaire', minutes: 15, targetMinutes: 20, date: addDays(today, -1), createdAt: `${addDays(today, -1)}T1${n}:00:00.000Z`, ...v })
    const run = [quick('k0', 1), quick('k1', 2), quick('k9', 3)]
    const state = (attempts: Attempt[]) => chapterFocus(sorted({ attempts }), 'c')!.final!.state
    expect(['k0', 'k1'].map((k) => isFluent(k, run))).toEqual([true, true])
    expect(skillMastery('k0', run)).toMatchObject({ level: 2, missing: 'Réussis seul un deuxième exercice.' })
    expect(state(run)).toBe('ouverte')
    expect(items(sorted({ attempts: run })).map((i) => i.key)).toEqual(['final:fin'])
    // Il manque un exercice à la série, une durée, la vitesse, l'autonomie, ou l'un d'eux est trop facile : rien n'est sauté.
    for (const slow of [run.slice(0, 2), run.map((a) => ({ ...a, minutes: null })), run.map((a) => ({ ...a, minutes: 25 })), run.map((a, i) => (i === 2 ? { ...a, autonomy: 'indice' as const } : a)), run.map((a) => ({ ...a, stage: 'application' as const }))]) {
      expect(isFluent('k0', slow)).toBe(false)
      expect(state(slow)).toBe('cachee')
    }
    // Raté depuis : la méthode redemande une preuve, les autres restent tenues.
    const missed = [...run, quick('k0', 4, { result: 'echec' })]
    expect(['k0', 'k1'].map((k) => isFluent(k, missed))).toEqual([false, true])
    // Elle revient une semaine plus tard.
    const later = sorted({ attempts: [...run, attempt({ targetId: 'fin', skillIds: ['k0', 'k1'], stage: 'difficile', date: addDays(today, -1) })] })
    expect(items(later, addDays(today, 2)).filter((i) => i.skillId).length).toBe(0)
    expect(items(later, addDays(today, 8))[0]).toMatchObject({ skillId: 'k0' })
  })
  it('n’annonce rien dans un chapitre connu ou non trié', () => {
    const ws = sorted()
    expect(roadToFinal({ ...ws, chapters: ws.chapters.map((c) => ({ ...c, status: 'connu' as const })) }, 'c', today)).toBeNull()
    expect(roadToFinal({ ...ws, skills: ws.skills.map(({ rank: _rank, ...s }) => s) }, 'c', today)).toBeNull()
  })
  it('ouvre le chapitre suivant sans attendre l’utile d’un chapitre tenu, qui n’a plus qu’une place par matière', () => {
    const base = sorted()
    const names = ['c', 'c2', 'd1', 'd2']
    const own = (id: string) => ({
      skills: base.skills.map((s) => ({ ...s, id: `${id}-${s.id}`, chapterId: id })),
      exercises: base.exercises.filter((e) => !e.final).map((e) => ({ ...e, id: `${id}-${e.id}`, chapterId: id, skillIds: e.skillIds.map((k) => `${id}-${k}`) })),
    })
    const ws = workspace({
      subjects: base.subjects, chapters: names.map((id, i) => chapter({ id, order: i + 1, status: 'en_cours' })), skills: names.flatMap((id) => own(id).skills), exercises: names.flatMap((id) => own(id).exercises),
      attempts: ['c', 'c2'].flatMap((id) => ['k0', 'k1'].flatMap((k) => solid(`${id}-${k}`))),
    })
    expect(openChapters(ws, today)).toEqual(new Set(names))
    expect([...items(ws)].map((i) => i.refId)).toEqual(['d1', 'd2'])
    expect(rest(ws).slice(0, 3).map((i) => i.refId)).toEqual(['d1', 'd2', 'c'])
  })
  it('alterne les matières, en comptant ce qui est déjà fait aujourd’hui', () => {
    const base = sorted()
    const copy = (id: string, subjectId: string) => ({ chapter: chapter({ id, subjectId, status: 'en_cours', order: id === 'b' ? 2 : 1 }), skill: skill({ id: `k-${id}`, chapterId: id, rank: 'essentiel' }), exercise: exercise({ id: `e-${id}`, chapterId: id, skillIds: [`k-${id}`], stage: 'intermediaire' }) })
    const parts = [copy('a', 's'), copy('b', 's'), copy('p', 'autre')]
    const ws = workspace({ subjects: [...base.subjects, subject({ id: 'autre', name: 'Physique' })], chapters: parts.map((p) => p.chapter), skills: parts.map((p) => p.skill), exercises: parts.map((p) => p.exercise) })
    const order = (w: Workspace) => trainingOf(w, today, (id) => (id === 's' ? 3 : 0)).items.map((i) => i.refId)
    expect(order(ws)).toEqual(['a', 'p', 'b'])
    expect(order({ ...ws, attempts: [tried(ws.exercises[0]!, today, 'reussi')] })).toEqual(['p', 'b'])
  })
  it('laisse passer les autres méthodes quand l’une n’a plus d’exercice utile', () => {
    const base = sorted({}, 1)
    const spent = base.exercises.filter((e) => e.skillIds[0] === 'k0' && !e.final).flatMap((e) => [-6, -4].map((d) => tried(e, addDays(today, d), 'echec')))
    const list = items({ ...base, attempts: spent })
    expect(list.map((i) => i.skillId)).toEqual(['k1', 'k0'])
    expect(list[1]!.title).toBe('Comprendre autrement : Méthode 0')
  })
  it('ne laisse pas une méthode sans exercice sérieux fermer l’épreuve finale', () => {
    const base = sorted()
    const ws = { ...base, exercises: base.exercises.filter((e) => e.final || e.skillIds[0] !== 'k1' || e.stage === 'application') }
    const state = (attempts: Attempt[]) => chapterFocus({ ...ws, attempts }, 'c')!.final!.state
    expect(state(solid('k0'))).toBe('cachee')
    expect(state([...solid('k0'), attempt({ skillIds: ['k1'], date: addDays(today, -1) })])).toBe('ouverte')
  })
  it('ne reste pas bloqué sur une méthode qui n’a qu’un exercice sérieux', () => {
    const base = sorted()
    const only = 'x1-intermediaire-0'
    const ws = { ...base, exercises: base.exercises.filter((e) => e.final || e.skillIds[0] !== 'k1' || e.stage === 'application' || e.id === only) }
    const state = (attempts: Attempt[]) => chapterFocus({ ...ws, attempts }, 'c')!.final!.state
    const one = ws.exercises.find((e) => e.id === only)!
    // L'application seule ne suffit pas : l'exercice sérieux existe, il faut le faire.
    expect(state([...solid('k0'), attempt({ skillIds: ['k1'], date: addDays(today, -1) })])).toBe('cachee')
    expect(state([...solid('k0'), tried(one, addDays(today, -1), 'echec')])).toBe('cachee')
    expect(state([...solid('k0'), tried(one, addDays(today, -1), 'reussi')])).toBe('ouverte')
  })
  it('refait un exercice une semaine plus tard quand tout a été réussi le même jour', () => {
    const base = sorted()
    const own = base.exercises.filter((e) => e.skillIds[0] === 'k0' && !e.final && ['intermediaire', 'difficile'].includes(e.stage))
    const ws = { ...base, attempts: own.map((e) => tried(e, addDays(today, -8), 'reussi')) }
    expect(skillMastery('k0', ws.attempts).level).toBe(2)
    expect(items(ws)[0]).toMatchObject({ skillId: 'k0', exerciseId: expect.stringMatching(/^x0-/) })
  })
  it('ne remet pas en cause une méthode prouvée parce qu’une annale ou l’épreuve finale est ratée', () => {
    const base = sorted()
    const paper = exercise({ id: 'annale', title: 'DS 1, exercice 2', stage: 'transversal', skillIds: ['k0'] })
    const ws = { ...base, exercises: [...base.exercises, paper] }
    const missed = { ...ws, attempts: [...solid('k0'), ...solid('k1'), tried(paper, today, 'echec')] }
    expect(chapterFocus(missed, 'c')).toMatchObject({ held: 2, final: { state: 'ouverte' } })
    // Le lendemain, la méthode à travailler passe avant celle de l'annale ratée.
    expect(items({ ...ws, attempts: [...solid('k0'), tried(paper, addDays(today, -1), 'echec')] })[0]).toMatchObject({ skillId: 'k1' })
    const final = ws.exercises.find((e) => e.id === 'fin')!
    const lost = { ...ws, attempts: [...solid('k0'), ...solid('k1'), tried(final, addDays(today, -1), 'echec')] }
    expect(chapterFocus(lost, 'c')).toMatchObject({ held: 2, secured: true })
    expect(items(lost).filter((i) => i.key.startsWith('skill:'))).toEqual([])
    // Le niveau affiché garde la trace de l'échec : le barème ne change pas.
    expect(skillMastery('k0', missed.attempts)).toMatchObject({ failedStage: 'transversal' })
  })
  it('espace une méthode ratée dès qu’un exercice plus facile est réussi', () => {
    const base = sorted()
    const x = (id: string) => base.exercises.find((e) => e.id === id)!
    const failed = [tried(x('x0-difficile-0'), addDays(today, -1), 'echec')]
    expect(items({ ...base, attempts: failed })[0]).toMatchObject({ skillId: 'k0' })
    expect(items({ ...base, attempts: [...failed, tried(x('x0-intermediaire-0'), addDays(today, -1), 'reussi')] })[0]).toMatchObject({ skillId: 'k1' })
  })
})

describe('chapitre trié que l’étudiant connaît', () => {
  const known = (attempts: Attempt[] = []): Workspace => { const ws = sorted({ attempts }); return { ...ws, chapters: ws.chapters.map((c) => ({ ...c, status: 'connu' as const })) } }
  const wrong = (k: string, date: string) => attempt({ skillIds: [k], stage: 'difficile', result: 'echec', date })
  it('ne retient rien : une méthode utile ou bonus ratée revient, et elle seule', () => {
    expect(chapterFocus(known(), 'c')!.waiting).toEqual([])
    expect(items(known([wrong('k3', addDays(today, -1))])).filter((i) => i.key.startsWith('skill:')).map((i) => i.key)).toEqual(['skill:k3'])
  })
  it('attend le lendemain d’un échec sans passer devant le chapitre du moment', () => {
    const now = chapter({ id: 'n', order: 9, status: 'en_cours' })
    const base = known([wrong('k0', addDays(today, -1))])
    const ws = { ...base, chapters: [...base.chapters, now], skills: [...base.skills, skill({ id: 'kn', chapterId: 'n', rank: 'essentiel' })], exercises: [...base.exercises, exercise({ id: 'en', chapterId: 'n', skillIds: ['kn'], stage: 'intermediaire' })] }
    expect(items(ws).filter((i) => i.key.startsWith('skill:')).map((i) => i.key)).toEqual(['skill:kn', 'skill:k0'])
  })
})

describe('réflexes', () => {
  const withCues = (attempts: Attempt[] = [], status: 'en_cours' | 'connu' = 'en_cours'): Workspace => {
    const ws = sorted({ attempts })
    return { ...ws, chapters: ws.chapters.map((c) => ({ ...c, status })), skills: ws.skills.map((s) => ({ ...s, cue: `Réflexe ${s.id}` })) }
  }
  it('ne montre un réflexe qu’après un premier essai, sauf dans un chapitre connu', () => {
    expect(cuesOf(withCues(), 'c')).toEqual({ shown: [], total: 4 })
    expect(cuesOf(withCues([attempt({ skillIds: ['k1'], result: 'echec' })]), 'c')).toMatchObject({ shown: [{ id: 'k1' }], total: 4 })
    expect(cuesOf(withCues([], 'connu'), 'c').shown).toHaveLength(4)
    expect(cuesOf(sorted(), 'c')).toEqual({ shown: [], total: 0 })
  })
  it('accompagne l’exemple corrigé, jamais l’épreuve finale, et guide Claude sans tout dévoiler', () => {
    const ws = withCues()
    const x = (id: string) => ws.exercises.find((e) => e.id === id)!
    expect([cueOf(x('x1-difficile-0'), ws.skills), cueOf(x('fin'), ws.skills)]).toEqual(['Réflexe k1', undefined])
    for (const thread of ['competence:k0', 'exercice:x0-difficile-0']) expect(describeThread(ws, thread, today)!.context).toContain('Réflexe à lui faire trouver, sans le lui donner d’emblée : Réflexe k0')
  })
  it('s’ajoute par une fusion sans rien remplacer', () => {
    const local = skill({ id: 'k', rank: 'utile', updatedAt: '2026-01-09T00:00:00.000Z' })
    expect(mergeRecord('skills', local, { ...local, rank: 'essentiel', cue: 'Réflexe', updatedAt: '2026-01-01T00:00:00.000Z' })).toEqual({ ...local, cue: 'Réflexe' })
  })
  it('ouvre une base et une sauvegarde de la version 14 sans rien changer', async () => {
    const old = new Dexie('avant-reflexes'), before = skill({ id: 'k', rank: 'utile' })
    old.version(14).stores({ subjects: 'id', chapters: 'id', skills: 'id, chapterId' })
    await old.table('skills').add(before)
    old.close()
    const opened = new MajorantDatabase('avant-reflexes')
    expect(await opened.skills.toArray()).toEqual([before])
    opened.close()
    await Dexie.delete('avant-reflexes')
    const manifest = { app: 'majorant', formatVersion: 1, schemaVersion: 14, exportedAt: '2026-12-29T00:00:00.000Z', includesDocuments: false }
    const zip = zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), 'data.json': strToU8(JSON.stringify(sorted())) })
    expect((await readBackup(new Blob([zip as BlobPart]))).data.skills).toEqual(sorted().skills.map((s) => expect.objectContaining({ id: s.id, rank: s.rank })))
  })
})

it('compte les chapitres triés, sans les chapitres vides ni la démonstration', () => {
  const chapters = [chapter({ id: 'a' }), chapter({ id: 'b' }), chapter({ id: 'vide' }), chapter({ id: 'demo', demo: true })]
  const skills = [skill({ chapterId: 'a', rank: 'utile' }), skill({ chapterId: 'a' }), skill({ chapterId: 'b' }), skill({ chapterId: 'demo', rank: 'bonus' })]
  expect(sortedShare({ chapters, skills })).toEqual({ sorted: 1, total: 2 })
})
