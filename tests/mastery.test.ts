import { describe, expect, it } from 'vitest'
import type { Attempt } from '../src/domain/schema'
import { isWeakChapter, knowledgeState, skillMastery } from '../src/pedagogy/mastery'
import { chapterProgress } from '../src/pedagogy/progress'
import { doneMinutesOn } from '../src/pedagogy/work-time'
import { attempt, chapter, exercise, knowledge, skill, workspace } from './factories'

const today = '2026-01-20'
const level = (attempts: Attempt[]) => skillMastery('k', attempts).level

/** Dossier complet d'une compétence maîtrisée. */
const full = [
  attempt({ date: '2026-01-01', stage: 'application' }),
  attempt({ date: '2026-01-05', stage: 'intermediaire', writing: 'correcte' }),
  attempt({ date: '2026-01-09', stage: 'difficile' }),
]

describe('niveau d’une compétence', () => {
  it('reste nul sans essai, et n’est jamais acquis par une question facile', () => {
    expect(level([])).toBe(0)
    expect(level([attempt({ stage: 'comprehension' }), attempt({ stage: 'comprehension', date: '2026-01-08' })])).toBe(1)
    expect(level([attempt({ skillIds: ['autre'] })])).toBe(0)
  })
  it('ne compte pas une réussite avec aide, avec corrigé ou mal rédigée', () => {
    expect(level([attempt({ autonomy: 'indice' })])).toBe(1)
    expect(level([attempt({ autonomy: 'corrige' })])).toBe(1)
    expect(level([attempt({ writing: 'insuffisante' })])).toBe(1)
    expect(level([attempt({ result: 'partiel' })])).toBe(1)
  })
  it('monte par paliers : application, puis intermédiaire un autre jour, puis difficile', () => {
    expect(level(full.slice(0, 1))).toBe(2)
    expect(level(full.slice(0, 2))).toBe(3)
    expect(level(full)).toBe(4)
    expect(skillMastery('k', full).missing).toBeNull()
  })
  it('exige des exercices et des jours différents', () => {
    const again = [attempt({ targetId: 'x', stage: 'intermediaire' }), attempt({ targetId: 'x', stage: 'intermediaire', date: '2026-01-08' })]
    expect(level(again)).toBe(2)
    expect(level([attempt(), attempt({ stage: 'intermediaire' })])).toBe(2)
    const rushed = full.map((a, i) => ({ ...a, date: `2026-01-0${i + 1}` }))
    expect(skillMastery('k', rushed)).toMatchObject({ level: 3, missing: 'Confirme à une semaine d’écart.' })
  })
  it('exige une rédaction relue et une durée correcte pour être maîtrisée', () => {
    expect(level(full.map((a) => ({ ...a, writing: null })))).toBe(3)
    expect(level(full.map((a) => ({ ...a, minutes: 40, targetMinutes: 20 })))).toBe(3)
    expect(level(full.map((a) => ({ ...a, minutes: 25, targetMinutes: 20 })))).toBe(4)
  })
  it('redescend après un échec, jusqu’à une réussite de même niveau', () => {
    const easyFail = attempt({ date: '2026-01-12', result: 'echec' })
    expect(skillMastery('k', [...full, easyFail])).toMatchObject({ level: 1, failedStage: 'application' })
    expect(level([...full, attempt({ date: '2026-01-12', result: 'echec', stage: 'intermediaire' })])).toBe(2)
    expect(level([...full, attempt({ date: '2026-01-12', result: 'echec', stage: 'difficile' })])).toBe(3)
    expect(level([...full, easyFail, attempt({ date: '2026-01-14', autonomy: 'indice' })])).toBe(1)
    expect(level([...full, easyFail, attempt({ date: '2026-01-14' })])).toBe(4)
  })
  it('mesure autonomie, rapidité et rédaction', () => {
    const result = skillMastery('k', [
      attempt({ autonomy: 'indice', minutes: 30, targetMinutes: 15 }),
      attempt({ minutes: 15, targetMinutes: 15, writing: 'rigoureuse' }),
    ])
    expect(result).toMatchObject({ autonomy: 0.5, pace: 1.5, writing: 'rigoureuse' })
  })
})

describe('connaissances', () => {
  const recall = (date: string, result: Attempt['result']) => attempt({ targetType: 'connaissance', targetId: 'd', skillIds: [], stage: 'theorie', date, result })
  it('ne sont sues qu’après deux restitutions exactes à des jours différents', () => {
    expect(knowledgeState('d', [])).toBe('non_verifiee')
    expect(knowledgeState('d', [recall('2026-01-01', 'reussi'), recall('2026-01-01', 'reussi')])).toBe('a_confirmer')
    expect(knowledgeState('d', [recall('2026-01-01', 'reussi'), recall('2026-01-04', 'reussi')])).toBe('sue')
    expect(knowledgeState('d', [recall('2026-01-01', 'reussi'), recall('2026-01-04', 'reussi'), recall('2026-01-09', 'partiel')])).toBe('a_revoir')
  })
})

describe('prochain exercice recommandé', () => {
  const c = chapter({ id: 'c' })
  const k = skill({ id: 'k', label: 'Encadrer' })
  const next = (v: Parameters<typeof workspace>[0]) => chapterProgress(workspace({ chapters: [c], ...v }), 'c', today).next

  it('ne propose rien sur un chapitre vide', () => expect(next({})).toBeNull())
  it('commence par le cours, puis passe aux exercices', () => {
    const items = [knowledge({ id: 'd1' }), knowledge({ id: 'd2' }), knowledge({ kind: 'erreur_classique' })]
    const exercises = [exercise({ id: 'e1' })]
    expect(next({ knowledge: items, skills: [k], exercises })).toMatchObject({ type: 'connaissance', item: { id: 'd1' } })
    const attempts = [attempt({ targetType: 'connaissance', targetId: 'd1', skillIds: [], stage: 'theorie' })]
    expect(next({ knowledge: items, skills: [k], exercises, attempts })).toMatchObject({ type: 'exercice', exercise: { id: 'e1' } })
  })
  it('suit la progression et ne repropose pas un exercice réussi', () => {
    const exercises = [exercise({ id: 'e3', stage: 'difficile' }), exercise({ id: 'e2', stage: 'intermediaire' }), exercise({ id: 'e1' })]
    expect(next({ skills: [k], exercises })).toMatchObject({ exercise: { id: 'e2' } })
    expect(next({ skills: [k], exercises, attempts: [attempt({ targetId: 'e2', stage: 'intermediaire' })] })).toMatchObject({ exercise: { id: 'e3' } })
  })
  it('revient au niveau raté, d’abord avec un exercice différent', () => {
    const failed = attempt({ targetId: 'e1', result: 'echec' })
    const e1 = exercise({ id: 'e1' })
    expect(next({ skills: [k], exercises: [e1, exercise({ id: 'e2' })], attempts: [failed] })).toMatchObject({ exercise: { id: 'e2' } })
    expect(next({ skills: [k], exercises: [e1], attempts: [failed] })).toMatchObject({ exercise: { id: 'e1' } })
    expect(next({ skills: [k], exercises: [e1], attempts: [{ ...failed, date: today }] })).toMatchObject({ type: 'a_ajouter', stage: 'application' })
  })
  it('dit quel exercice manque au lieu d’en proposer un inadapté', () => {
    expect(next({ skills: [k], knowledge: [], exercises: [exercise({ id: 'autre', skillIds: ['x'] })] })).toMatchObject({ type: 'a_ajouter', stage: 'intermediaire', skill: { id: 'k' } })
    // Rien d'intermédiaire : plus dur vaut mieux que rien.
    expect(next({ skills: [k], exercises: [exercise({ id: 'dur', stage: 'transversal' })] })).toMatchObject({ type: 'exercice', exercise: { id: 'dur' } })
  })
  it('traite d’abord la compétence ratée', () => {
    const other = skill({ id: 'k2' })
    const exercises = [exercise({ id: 'e1', skillIds: ['k2'] }), exercise({ id: 'e2' })]
    expect(next({ skills: [other, k], exercises, attempts: [attempt({ result: 'echec' })] })).toMatchObject({ exercise: { id: 'e2' } })
  })
  it('répartit le chapitre entre maîtrisé et à travailler', () => {
    const p = chapterProgress(workspace({ chapters: [c], skills: [k, skill()], attempts: full }), 'c', today)
    expect([p.mastered.skills.length, p.toWork.skills.length]).toEqual([1, 1])
  })
})

describe('effet sur le plan de la journée', () => {
  it('croit une auto-évaluation faible, pas une auto-évaluation flatteuse', () => {
    expect(isWeakChapter('c', [skill({ id: 'k', level: 1 })], [])).toBe(true)
    expect(isWeakChapter('c', [skill({ id: 'k', level: 4 })], [attempt({ result: 'echec' })])).toBe(true)
    expect(isWeakChapter('c', [skill({ id: 'k', level: 1 })], full)).toBe(false)
  })
  it('compte la durée des exercices faits', () => {
    expect(doneMinutesOn(workspace({ attempts: [attempt({ date: today, minutes: 25 }), attempt({ minutes: 40 })] }), today)).toBe(25)
  })
})
