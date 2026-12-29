import { beforeEach, describe, expect, it } from 'vitest'
import { deleteAllData } from '../src/backup/backup-service'
import { db } from '../src/data/db'
import { loadWorkspace } from '../src/data/repositories'
import { addDays } from '../src/domain/dates'
import type { Attempt, ErrorEntry, Exercise, Workspace } from '../src/domain/schema'
import { errorCycle, errorState } from '../src/pedagogy/error-cycle'
import { recordExercise, recordRecall, removeAttempt, saveError, type ExerciseReport } from '../src/pedagogy/practice-service'
import { reviewError } from '../src/pedagogy/review-service'
import { skillSession, verdict } from '../src/pedagogy/session'
import { buildDayPlan, buildWorkItems } from '../src/planning/engine'
import { attempt, chapter, deadline, errorEntry, exercise, knowledge, skill, subject, task, workspace } from './factories'

const today = '2026-01-20'
const k = skill({ id: 'k', label: 'Encadrer' })
const recall = (targetId: string, v: Partial<Attempt> = {}) => attempt({ targetType: 'connaissance', targetId, skillIds: [], stage: 'theorie', ...v })
const session = (v: Partial<Workspace>, s = k) => skillSession(workspace({ skills: [s], ...v }), s, today)
const states = (v: Partial<Workspace>, s = k) => session(v, s).steps.map((step) => step.state)

describe('séance guidée', () => {
  const all = (['comprehension', 'application', 'intermediaire', 'difficile', 'transversal'] as const).map((stage) => exercise({ id: stage, stage }))

  it('avance étape par étape, du cours au transversal, sans repasser par le facile', () => {
    const course = [knowledge({ id: 'd' })]
    const attempts: Attempt[] = []
    const seen: string[] = []
    for (let day = 1; day <= 8; day++) {
      const { next } = skillSession(workspace({ skills: [k], knowledge: course, exercises: all, attempts }), k, `2026-01-0${day}`)
      if (!next || next.type === 'a_ajouter') break
      seen.push(next.type === 'exercice' ? next.exercise.stage : 'theorie')
      const date = `2026-01-0${day}`
      attempts.push(next.type === 'exercice' ? attempt({ targetId: next.exercise.id, stage: next.exercise.stage, date, writing: 'correcte' }) : recall('d', { date }))
    }
    expect(seen).toEqual(['theorie', 'intermediaire', 'difficile', 'transversal', 'theorie'])
    expect(states({ knowledge: course, exercises: all, attempts })).toEqual(Array(6).fill('validee'))
  })
  it('ne valide rien avec de l’aide, un résultat partiel ou une question facile', () => {
    expect(states({ exercises: all, attempts: [attempt({ autonomy: 'indice' }), attempt({ stage: 'intermediaire', result: 'partiel' })] }).slice(2, 4)).toEqual(['a_faire', 'a_faire'])
    expect(states({ exercises: all, attempts: [attempt({ stage: 'comprehension' })] })).toEqual(['absente', 'validee', 'passee', 'a_faire', 'a_faire', 'a_faire'])
  })
  it('ne bloque pas sur une étape sans support, mais dit quel exercice manque', () => {
    expect(session({}).steps.slice(0, 4).map((s) => s.state)).toEqual(['absente', 'absente', 'passee', 'a_faire'])
    expect(session({}).next).toMatchObject({ type: 'a_ajouter', stage: 'intermediaire' })
  })
  it('demande la moitié du cours utile, choisi pour la compétence ou pris dans le chapitre', () => {
    const items = [knowledge({ id: 'd1' }), knowledge({ id: 'd2' }), knowledge({ id: 'd3', kind: 'erreur_classique' })]
    const v = { knowledge: items, exercises: all, attempts: [recall('d1')] }
    expect(session(v).next).toMatchObject({ type: 'exercice', exercise: { id: 'intermediaire' } })
    const linked = skill({ id: 'k', knowledgeIds: ['d1', 'd2'] })
    expect(session({ ...v, attempts: [] }, linked).next).toMatchObject({ type: 'connaissance', item: { id: 'd1' } })
    expect(session(v, linked).next).toMatchObject({ type: 'exercice' })
    // Un oubli rouvre l'étape, même après une réussite.
    expect(session({ ...v, attempts: [recall('d1', { date: '2026-01-05', result: 'partiel' })] }, linked)).toMatchObject({
      steps: [{ state: 'a_reprendre' }, {}, {}, {}, {}, {}], next: { item: { id: 'd1' } },
    })
  })
  it('revient à l’étape ratée, avec un exercice différent', () => {
    const attempts = [attempt({ targetId: 'application' }), attempt({ targetId: 'intermediaire', stage: 'intermediaire', result: 'echec', date: '2026-01-02' })]
    const exercises = [...all, exercise({ id: 'autre', stage: 'intermediaire' })]
    expect(states({ exercises, attempts }).slice(2, 4)).toEqual(['validee', 'a_reprendre'])
    expect(session({ exercises, attempts }).next).toMatchObject({ exercise: { id: 'autre' } })
  })
  it('arrête les exercices après deux échecs le même jour, et renvoie au cours', () => {
    const attempts = [attempt({ targetId: 'a', result: 'echec', date: today }), attempt({ targetId: 'b', result: 'partiel', date: today })]
    const exercises = [exercise({ id: 'c' })]
    expect(session({ exercises, attempts: attempts.slice(1) }).pause).toBeNull()
    expect(session({ exercises, attempts })).toMatchObject({ pause: expect.stringContaining('reviens demain'), next: null })
    const linked = skill({ id: 'k', knowledgeIds: ['d'] })
    expect(session({ exercises, attempts, knowledge: [knowledge({ id: 'd' })] }, linked).next).toMatchObject({ type: 'connaissance' })
    expect(skillSession(workspace({ skills: [k], exercises, attempts }), k, addDays(today, 1)).pause).toBeNull()
  })
  it('dit sans détour ce que prouve un essai', () => {
    expect(verdict(attempt())).toContain('preuve enregistrée')
    expect(verdict(attempt({ autonomy: 'corrige' }))).toContain('ne compte pas')
    expect(verdict(attempt({ writing: 'insuffisante' }))).toContain('ne compte pas')
    expect(verdict(attempt({ stage: 'comprehension' }))).toContain('ne prouve pas')
    expect(verdict(attempt({ result: 'partiel' }))).toContain('ne prouve rien')
  })
})

describe('cycle d’une erreur', () => {
  const at = '2026-01-10T08:00:00.000Z'
  const error = (v: Partial<ErrorEntry> = {}) => errorEntry({ id: 'e', createdAt: at, skillIds: ['k'], stage: 'application', nextReviewOn: '2026-01-11', ...v })
  const later = (date: string, v: Partial<Attempt> = {}) => attempt({ date, createdAt: `${date}T10:00:00.000Z`, ...v })
  const phase = (attempts: Attempt[], e = error(), v: Partial<Workspace> = {}) => errorState(e, workspace({ skills: [k], attempts, ...v })).phase

  it('exige deux exercices différents, à trois jours d’écart au moins', () => {
    expect(phase([])).toBe('exercice')
    expect(phase([later('2026-01-11', { targetId: 'a' })])).toBe('verification')
    expect(phase([later('2026-01-11', { targetId: 'a' }), later('2026-01-12', { targetId: 'b' })])).toBe('verification')
    expect(phase([later('2026-01-11', { targetId: 'a' }), later('2026-01-20', { targetId: 'a' })])).toBe('verification')
    expect(phase([later('2026-01-11', { targetId: 'a' }), later('2026-01-14', { targetId: 'b' })])).toBe('corrigee')
  })
  it('ignore les essais antérieurs, plus faciles, aidés ou d’une autre compétence', () => {
    expect(phase([attempt({ date: '2026-01-09' }), later('2026-01-11', { stage: 'comprehension' }), later('2026-01-11', { autonomy: 'indice' }), later('2026-01-11', { skillIds: ['x'] })])).toBe('exercice')
    expect(phase([later('2026-01-11')], error({ stage: 'intermediaire' }))).toBe('exercice')
    expect(phase([later('2026-01-11', { stage: 'difficile' })])).toBe('verification')
  })
  it('repart de zéro après une rechute', () => {
    const first = later('2026-01-11', { targetId: 'a' })
    expect(phase([first, later('2026-01-14', { result: 'echec', cause: 'calcul' })])).toBe('exercice')
    // Même cause sur plus difficile : la faiblesse n'était pas corrigée.
    expect(phase([first, later('2026-01-14', { stage: 'difficile', result: 'partiel', cause: 'calcul' })])).toBe('exercice')
    expect(phase([first, later('2026-01-14', { stage: 'difficile', result: 'partiel', cause: 'methode' })])).toBe('verification')
  })
  it('demande une copie relue après une erreur de rédaction, une durée tenue après une erreur de temps', () => {
    const writing = error({ category: 'redaction' })
    expect([phase([later('2026-01-11')], writing), phase([later('2026-01-11', { writing: 'correcte' })], writing)]).toEqual(['exercice', 'verification'])
    const slow = error({ category: 'temps' })
    expect(phase([later('2026-01-11')], slow)).toBe('exercice')
    expect(phase([later('2026-01-11', { minutes: 40, targetMinutes: 20 })], slow)).toBe('exercice')
    expect(phase([later('2026-01-11', { minutes: 22, targetMinutes: 20 })], slow)).toBe('verification')
  })
  it('passe d’abord par le cours si la cause en vient', () => {
    const skills = [skill({ id: 'k', knowledgeIds: ['def', 'met'] })]
    const items = [knowledge({ id: 'def' }), knowledge({ id: 'met', kind: 'methode' })]
    const need = (category: ErrorEntry['category'], attempts: Attempt[] = []) => errorState(error({ category }), workspace({ skills, knowledge: items, attempts })).course.map((c) => c.id)
    expect([need('cours'), need('methode'), need('comprehension'), need('calcul')]).toEqual([['def', 'met'], ['met'], ['def'], []])
    // Une récitation d'avant l'erreur ne compte pas.
    expect(need('methode', [recall('met', { date: '2026-01-05' })])).toEqual(['met'])
    expect(need('methode', [later('2026-01-11', { ...recall('met'), date: '2026-01-11', createdAt: '2026-01-11T09:00:00.000Z' })])).toEqual([])
  })
  it('propose un exercice adapté, puis un autre pour vérifier', () => {
    const exercises = [exercise({ id: 'dur', stage: 'intermediaire' }), exercise({ id: 'a' }), exercise({ id: 'b' })]
    const next = (attempts: Attempt[], list: Exercise[] = exercises) => errorCycle(workspace({ skills: [k], exercises: list, attempts, errors: [error()] }), error(), today).next
    expect(next([])).toMatchObject({ type: 'exercice', exercise: { id: 'a' }, reason: expect.stringContaining('Contrôle chaque ligne') })
    const done = [later('2026-01-11', { targetId: 'a' })]
    expect(next(done)).toMatchObject({ exercise: { id: 'b' }, reason: expect.stringContaining('Vérifie') })
    expect(next(done, exercises.slice(0, 2))).toMatchObject({ exercise: { id: 'dur' } })
    expect(next(done, [exercises[1]!])).toMatchObject({ type: 'a_ajouter', stage: 'application' })
  })
  it('compte les récidives', () => {
    const old = error({ id: 'vieille', createdAt: '2026-01-02T08:00:00.000Z', nextReviewOn: null })
    const ws = workspace({ skills: [k], errors: [error(), old, error({ id: 'x', category: 'cours' })] })
    expect([errorCycle(ws, error(), today).occurrence, errorCycle(ws, old, today).occurrence]).toEqual([2, 1])
  })
})

describe('enregistrement du cycle', () => {
  const report: ExerciseReport = { result: 'reussi', autonomy: 'seul', writing: null, minutes: null, cause: null, mistake: '', correction: '' }
  const failed: ExerciseReport = { ...report, result: 'echec', cause: 'calcul', mistake: 'Signe perdu' }
  const c = chapter({ id: 'c', subjectId: 's' })
  const [a, b, d] = [exercise({ id: 'a' }), exercise({ id: 'b' }), exercise({ id: 'd' })]
  const error = async () => (await db.errors.toArray())[0]!

  beforeEach(async () => {
    await deleteAllData()
    await db.subjects.add(subject({ id: 's' }))
    await db.chapters.add(c)
    await db.skills.bulkAdd([k, skill({ id: 'k2' })])
    await db.exercises.bulkAdd([a, b, d])
  })
  /** Les essais se suivent réellement : l'ordre dépend de l'heure d'enregistrement. */
  const run = async (e: Exercise, r: ExerciseReport, date: string) => {
    await new Promise((resolve) => setTimeout(resolve, 2))
    return recordExercise(e, c, r, date)
  }

  it('suit l’erreur de l’échec à la preuve', async () => {
    await run(a, failed, '2026-01-10')
    expect(await error()).toMatchObject({ skillIds: ['k'], stage: 'application', nextReviewOn: '2026-01-11' })
    await run(b, report, '2026-01-11')
    expect(await error()).toMatchObject({ nextReviewOn: '2026-01-14', reviewStage: 1 })
    await run(d, report, '2026-01-14')
    expect((await error()).nextReviewOn).toBeNull()
  })
  it('repousse au lendemain après une reprise avec aide', async () => {
    await run(a, failed, '2026-01-10')
    await run(b, { ...report, autonomy: 'indice' }, '2026-01-12')
    expect(await error()).toMatchObject({ nextReviewOn: '2026-01-13' })
  })
  it('ne laisse pas une révision déclarée « acquise » corriger une erreur reliée', async () => {
    await run(a, failed, '2026-01-10')
    await reviewError({ ...(await error()), reviewStage: 4 }, 'acquis', today)
    expect((await error()).nextReviewOn).not.toBeNull()
  })
  it('rouvre l’erreur si l’essai qui la prouvait est retiré', async () => {
    await run(a, failed, '2026-01-10')
    await run(b, report, '2026-01-11')
    const proof = await run(d, report, '2026-01-14')
    await removeAttempt(proof, '2026-01-14')
    expect(await error()).toMatchObject({ nextReviewOn: '2026-01-14', reviewStage: 1 })
    await removeAttempt((await loadWorkspace()).attempts.at(-1)!, '2026-01-14')
    expect(await error()).toMatchObject({ nextReviewOn: '2026-01-15', reviewStage: 0 })
  })
  it('laisse corrigée une ancienne erreur close par révision', async () => {
    await db.errors.add(errorEntry({ id: 'vieille', skillIds: ['k'], nextReviewOn: null }))
    const proof = await run(b, report, '2026-01-11')
    await removeAttempt(proof, '2026-01-11')
    expect((await db.errors.get('vieille'))!.nextReviewOn).toBeNull()
  })
  it('permet de désigner la compétence en cause', async () => {
    const both = exercise({ id: 'ab', skillIds: ['k', 'k2'] })
    await expect(run(both, { ...failed, errorSkillIds: [] }, today)).rejects.toThrow('compétence en cause')
    const saved = await run(both, { ...failed, errorSkillIds: ['k2'] }, today)
    expect(saved.skillIds).toEqual(['k', 'k2'])
    expect((await error()).skillIds).toEqual(['k2'])
  })
  it('relie une erreur de DS et reconnaît les preuves déjà faites depuis', async () => {
    const { id: _i, createdAt: _c, updatedAt: _u, ...input } = errorEntry({ description: ' Signe ', nextReviewOn: '2026-01-02' })
    await expect(saveError({ ...input, description: ' ' })).rejects.toThrow('Décris')
    await saveError(input)
    const created = await error()
    expect(created).toMatchObject({ description: 'Signe', skillIds: [] })
    await db.errors.update(created.id, { createdAt: '2026-01-01T08:00:00.000Z' })
    await run(b, report, '2026-01-11')
    await saveError({ ...input, skillIds: ['k'] }, await error())
    expect(await error()).toMatchObject({ skillIds: ['k'], nextReviewOn: '2026-01-14' })
  })
  it('une récitation ne change pas l’échéance de l’erreur', async () => {
    await run(a, failed, '2026-01-10')
    await recordRecall(knowledge({ id: 'def' }), 'reussi', '2026-01-10')
    expect(await error()).toMatchObject({ nextReviewOn: '2026-01-11' })
  })
})

describe('exercices dans le plan de la journée', () => {
  const setup = (n: number, v: Partial<Workspace> = {}) => {
    const chapters = Array.from({ length: n }, (_, i) => chapter({ id: `c${i}`, title: `Chapitre ${i}` }))
    return workspace({
      chapters,
      skills: chapters.map((c, i) => skill({ id: `k${i}`, chapterId: c.id, label: `Compétence ${i}` })),
      exercises: chapters.map((c, i) => exercise({ id: `x${i}`, chapterId: c.id, skillIds: [`k${i}`], targetMinutes: i === 0 ? 12 : null })),
      ...v,
    })
  }
  const practice = (ws: Workspace) => buildWorkItems(ws, today).filter((i) => i.source === 'practice')

  it('annonce l’exercice par son titre, avec sa compétence, une durée et une raison', () => {
    expect(practice(setup(1))).toMatchObject([{ skillId: 'k0', exerciseId: 'x0', refId: 'c0', title: 'Exercice', detail: 'Compétence 0', minutes: 12, reason: 'Chapitre 0, nouvelle compétence', mandatory: false }])
  })
  it('mélange les chapitres, sans dépasser huit exercices, et ne revient pas sur un chapitre terminé pour aujourd’hui', () => {
    expect(practice(setup(6))).toHaveLength(6)
    expect(practice(setup(12))).toHaveLength(8)
    const done = [attempt({ chapterId: 'c0', targetId: 'x0', skillIds: ['k0'], date: today })]
    const items = practice(setup(6, { attempts: done }))
    expect(items).toHaveLength(5)
    expect(items.some((i) => i.refId === 'c0')).toBe(false)
  })
  it('fait passer d’abord le programme du prochain DS, puis les échecs', () => {
    const ws = setup(4, {
      deadlines: [deadline({ title: 'DS n°4', date: '2026-01-23', chapterIds: ['c3'] })],
      tasks: [task({ deadlineId: null })],
      attempts: [attempt({ chapterId: 'c2', targetId: 'autre', skillIds: ['k2'], result: 'echec' })],
    })
    expect(practice(ws).slice(0, 2).map((i) => [i.refId, i.reason])).toEqual([['c3', 'Au programme : DS n°4, vendredi'], ['c2', 'Échec à rattraper']])
  })
  it('place une erreur à corriger avant un exercice nouveau, à échéance égale', () => {
    const ws = setup(2, {
      deadlines: [deadline({ date: '2026-01-23', chapterIds: ['c0', 'c1'] })],
      tasks: [],
      errors: [errorEntry({ chapterId: 'c0', skillIds: ['k0'], nextReviewOn: today })],
    })
    expect(buildWorkItems(ws, today).map((i) => i.source).filter((s) => s !== 'deadline-prep')).toEqual(['error-review', 'practice'])
  })
  it('ignore les chapitres à venir et ce qui n’est pas faisable', () => {
    const ws = setup(1)
    expect(practice({ ...ws, chapters: [{ ...ws.chapters[0]!, status: 'a_venir' }] })).toEqual([])
    expect(practice({ ...ws, exercises: [] })).toEqual([])
  })
  it('ne dépasse jamais le travail prioritaire et respecte le temps disponible', () => {
    const settings = { ...workspace().settings, weekdayMinutes: 40 }
    const ws = setup(3, { settings, tasks: [task({ title: 'DM', dueDate: '2026-01-21', estimatedMinutes: 30 })] })
    const plan = buildDayPlan(ws, new Date(2026, 0, 20, 18, 0))
    expect(plan.today[0]!.title).toBe('DM')
    expect(plan.plannedMinutes).toBeLessThanOrEqual(40)
    expect(plan.later.filter((i) => i.source === 'practice')).toHaveLength(3)
  })
  it('compte une seule fois l’exercice qui vérifie plusieurs erreurs, sans le proposer deux fois', () => {
    const errors = ['e1', 'e2'].map((id) => errorEntry({ id, skillIds: ['k0'], nextReviewOn: today, createdAt: '2026-01-18T08:00:00.000Z' }))
    const ws = setup(1, { errors })
    expect(buildWorkItems(ws, today).map((i) => [i.source, i.title, i.minutes])).toEqual([['error-review', 'Revoir 2 erreurs', 12]])
  })
  it('reste rapide avec deux ans de données', () => {
    const chapters = Array.from({ length: 80 }, (_, i) => chapter({ id: `c${i}` }))
    const skills = Array.from({ length: 640 }, (_, i) => skill({ id: `k${i}`, chapterId: `c${i % 80}` }))
    const items = Array.from({ length: 1600 }, (_, i) => knowledge({ id: `n${i}`, chapterId: `c${i % 80}` }))
    const exercises = Array.from({ length: 1600 }, (_, i) => exercise({ id: `x${i}`, chapterId: `c${i % 80}`, skillIds: [`k${i % 640}`] }))
    const attempts = Array.from({ length: 6000 }, (_, i) =>
      i % 2 ? recall(`n${i % 1600}`) : attempt({ targetId: `x${i % 1600}`, chapterId: `c${i % 80}`, skillIds: [`k${i % 640}`], result: i % 6 ? 'reussi' : 'echec' }),
    )
    const errors = Array.from({ length: 300 }, (_, i) => errorEntry({ skillIds: [`k${i}`], nextReviewOn: today }))
    const ws = workspace({ chapters, skills, knowledge: items, exercises, attempts, errors })
    // Le meilleur de trois passages : mesure le calcul, pas la charge de la machine.
    const elapsed = Math.min(...[1, 2, 3].map(() => {
      const start = performance.now()
      buildWorkItems(ws, today)
      return performance.now() - start
    }))
    expect(elapsed).toBeLessThan(300)
  })
})
