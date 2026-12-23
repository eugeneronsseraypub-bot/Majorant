/** Bonne humeur des notifications : variée, réglable, jamais aux dépens des faits ni de l'étudiant. */
import { describe, expect, it } from 'vitest'
import { addDays } from '../src/domain/dates'
import { closing, closingLines, moodOf, morningTitle, nudgeTitle, reviewTitle, type Humor, type Kind } from '../src/planning/cheer'
import { coachMessages } from '../src/planning/coach'
import { eveningMessages } from '../src/planning/evening'
import { attempt, chapter, deadline, skill, subject, task, workspace } from './factories'

const kinds: Kind[] = ['matin', 'relance', 'bilan', 'soir']
const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => addDays(from, i))
const base = () =>
  workspace({
    subjects: [subject({ id: 'm' })],
    chapters: [chapter({ id: 'c', subjectId: 'm', status: 'en_cours' })],
    skills: [skill({ id: 's', chapterId: 'c', label: 'Prolonger par continuité' })],
    tasks: [task({ title: 'DM 6', completedAt: null })],
  })
const noon = new Date(2027, 0, 5, 12, 0)
const all = { morning: '07:00', nudge: true, review: '22:30' }

describe('bonne humeur des notifications', () => {
  it('change de phrase chaque jour sans répéter la veille, et reste stable pour un même jour', () => {
    for (const kind of kinds) {
      for (const humor of [1, 2] as Humor[]) {
        for (const day of days('2027-01-04', 40)) {
          expect(closing(kind, day, humor, 'normal')).not.toBe(closing(kind, addDays(day, 1), humor, 'normal'))
          expect(closing(kind, day, humor, 'normal')).toBe(closing(kind, day, humor, 'normal'))
        }
      }
    }
    expect(nudgeTitle('2027-01-05')).not.toBe(nudgeTitle('2027-01-06'))
    expect(morningTitle('2027-01-04', 'normal')).toBe('☀️ Bonne semaine !')
    expect(morningTitle('2027-01-08', 'normal')).toBe('🎉 Vendredi !')
  })

  it('suit le réglage d’humour : sobre, léger ou taquin', () => {
    for (const kind of kinds) {
      const [sober, light, teasing] = ([0, 1, 2] as Humor[]).map((h) => closingLines(kind, h))
      expect(sober!.length).toBeGreaterThan(0)
      expect(sober!.some((l) => light!.includes(l))).toBe(false)
      expect(light!.every((l) => teasing!.includes(l))).toBe(true)
      expect(teasing!.length).toBeGreaterThan(light!.length)
    }
    expect(closingLines('relance', 1)).not.toContain('Le canapé n’a pas de DS, lui. 🛋️')
    expect(closingLines('relance', 2)).toContain('Le canapé n’a pas de DS, lui. 🛋️')
  })

  it('n’emploie aucun mot qui culpabilise, compare ou fait peur', () => {
    const lines = kinds.flatMap((k) => [
      ...closingLines(k, 0),
      ...closingLines(k, 2),
      ...(['veille', 'examen', 'dur'] as const).map((mood) => closing(k, '2027-01-05', 2, mood)),
    ])
    for (const line of lines) expect(line).not.toMatch(/honte|paresse|flemme|décevoir|déçu|les autres|\bnul\b|retard|dommage/i)
  })

  it('reste sérieux, sans blague, la veille et le jour d’une épreuve', () => {
    const ws = { ...base(), deadlines: [deadline({ title: 'DS 5', kind: 'ds', date: '2027-01-08' })] }
    expect(moodOf(ws, '2027-01-06')).toBe('normal')
    expect(moodOf(ws, '2027-01-07')).toBe('veille')
    expect(moodOf(ws, '2027-01-08')).toBe('examen')
    expect(moodOf({ ...ws, deadlines: [deadline({ kind: 'colle', date: '2027-01-08' })] }, '2027-01-08')).toBe('normal')

    const messages = coachMessages(ws, noon, '20:00', all, 2)
    const eve = messages.filter((m) => m.date === '2027-01-07')
    expect(eve.find((m) => m.time === '07:00')).toMatchObject({ title: '🎯 Dernière ligne droite', text: expect.stringContaining('on consolide') as string })
    expect(messages.find((m) => m.date === '2027-01-08' && m.time === '07:00')!.title).toBe('💪 C’est le jour J')
    expect(eve.length).toBeGreaterThan(1)
    for (const m of eve) {
      const kind = m.time === '07:00' ? 'matin' : m.time === '22:30' ? 'bilan' : 'relance'
      for (const joke of closingLines(kind, 2)) expect(m.text).not.toContain(joke)
    }
  })

  it('encourage sans plaisanter quand les exercices résistent', () => {
    const failed = days('2027-01-01', 5).map((date) => attempt({ chapterId: 'c', targetType: 'exercice', skillIds: ['s'], result: 'echec', autonomy: 'corrige', date }))
    expect(moodOf({ ...base(), attempts: failed }, '2027-01-05')).toBe('dur')
    expect(closing('soir', '2027-01-05', 2, 'dur')).toContain('un exercice à la fois')
  })

  it('ne félicite que ce qui est noté aujourd’hui, jamais un jour à venir', () => {
    expect(reviewTitle(false, false)).toBe('🌙 Fin de journée')
    const ws = {
      ...base(),
      skills: [...base().skills, skill({ id: 't', chapterId: 'c', label: 'Calculer une limite' })],
      attempts: [attempt({ chapterId: 'c', targetType: 'exercice', skillIds: ['s'], result: 'reussi', autonomy: 'seul', date: '2027-01-05' })],
    }
    const reviews = coachMessages(ws, noon, '20:00', { morning: null, nudge: false, review: '22:30' }, 1, { demand: 1 }).filter((m) => m.time === '22:30')
    expect(reviews[0]).toMatchObject({ date: '2027-01-05', title: '⭐ Belle journée !' })
    expect(reviews.length).toBeGreaterThan(1)
    expect(reviews.slice(1).every((m) => m.title === '🌙 Fin de journée')).toBe(true)
  })

  it('garde les faits et l’honnêteté, et tient dans une notification', () => {
    const ws = { ...base(), deadlines: [deadline({ title: 'DS 5', kind: 'ds', date: '2027-01-09' })] }
    const coach = coachMessages(ws, noon, '18:30', all, 2)
    const messages = [...eveningMessages(ws, noon, '18:30', 2), ...coach]
    expect(messages.length).toBeGreaterThan(10)
    for (const m of messages) {
      expect(m.title.length).toBeLessThanOrEqual(100)
      expect(m.text.length).toBeLessThanOrEqual(1200)
      expect(m.title).toMatch(/^\p{Extended_Pictographic}/u)
    }
    const nudge = coach.find((m) => m.time && m.title === nudgeTitle(m.date))!
    expect(nudge.text).toMatch(/^Première étape : .+\. Cinq minutes suffisent pour lancer la séance\.\n/)
    expect(nudge.text).toContain('Déjà fait ? Note-le dans Majorant, sinon je ne peux pas le savoir.')
  })
})
