/** Maîtrise au fil du temps. */
import { expect, it } from 'vitest'
import { bindPunctuation } from '../src/domain/dates'
import { masteryAt, masteryHistory, periodDates, strengths } from '../src/pedagogy/history'
import { dayReview } from '../src/planning/day-review'
import { attempt, chapter, skill, workspace } from './factories'

const base = { chapters: [chapter({ id: 'c' }), chapter({ id: 'z', status: 'a_venir' })], skills: [skill({ id: 'k' }), skill({ id: 'futur', chapterId: 'z' })] }

it('choisit les dates de chaque période', () => {
  expect(periodDates('semaine', '2027-01-05')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05'])
  expect(periodDates('mois', '2027-01-29')).toEqual(['2027-01-01', '2027-01-05', '2027-01-09', '2027-01-13', '2027-01-17', '2027-01-21', '2027-01-25', '2027-01-29'])
  expect(periodDates('annee', '2027-02-10')).toEqual(['2026-09-30', '2026-10-31', '2026-11-30', '2026-12-31', '2027-01-31', '2027-02-10'])
  expect(periodDates('annee', '2026-09-12')).toEqual(['2026-09-12'])
})

it('rejoue la maîtrise à partir des essais datés, sans les chapitres à venir', () => {
  const ws = workspace({ ...base, attempts: [attempt({ date: '2027-01-01' }), attempt({ date: '2027-01-04', stage: 'intermediaire' })] })
  expect(masteryAt(ws, '2026-12-31')).toBeNull()
  expect(masteryAt(ws, '2027-01-02')).toBe(0.5)
  expect(masteryAt(ws, '2027-01-04')).toBe(0.75)
  // Avant le premier essai, il n'y a ni point ni écart à annoncer.
  expect(masteryHistory(ws, '2027-01-05', 'semaine')).toMatchObject({ value: 0.75, delta: null, points: [{ value: null }, { value: null }, { value: 0.5 }, {}, {}, { value: 0.75 }, {}] })
  expect(masteryHistory(ws, '2027-01-08', 'semaine').delta).toBe(0.25)
})

it('laisse la maîtrise baisser après un échec', () => {
  const ws = workspace({ ...base, attempts: [attempt({ date: '2027-01-01' }), attempt({ date: '2027-01-05', result: 'echec' })] })
  expect(dayReview(ws, '2027-01-05').gain).toBe(-0.25)
})

it('ne cite comme forces que des compétences prouvées', () => {
  const attempts = [attempt({ date: '2027-01-01' }), attempt({ date: '2027-01-04', stage: 'intermediaire' })]
  expect(strengths(workspace({ ...base, attempts }))).toMatchObject([{ skill: { id: 'k' }, level: 3 }])
  expect(strengths(workspace({ ...base, attempts: attempts.slice(0, 1) }))).toEqual([])
})

it('attache la ponctuation au mot qui précède', () => {
  expect(bindPunctuation('Fiche : « ressort » ?')).toBe('Fiche\u00a0: «\u00a0ressort\u00a0»\u00a0?')
  expect(bindPunctuation('TD 4, exercice 2')).toBe('TD 4, exercice 2')
})
