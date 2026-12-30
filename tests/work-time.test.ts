/** Le temps compté doit être celui que l'étudiant a passé, ni la somme des seuls chronos, ni le temps d'un écran oublié. */
import { describe, expect, it } from 'vitest'
import type { Span } from '../src/domain/schema'
import { daysToClose, doneMinutesOn, FORGOTTEN_TITLE, growthOn, longestOn, workOn } from '../src/pedagogy/work-time'
import { attempt, task, workspace } from './factories'

const date = '2027-01-05'
const at = (time: string) => new Date(`${date}T${time}:00`).toISOString()
let n = 0
const span = (kind: Span['kind'], start: string, end = start, key = ''): Span => ({ id: `s${++n}`, date, kind, key, start: at(start), end: at(end), createdAt: at(start), updatedAt: at(end) })
const done = (time: string, minutes: number | null, targetId = `e${++n}`) => attempt({ date, targetId, minutes, createdAt: at(time) })
const minutes = (spans: Span[], attempts = [] as ReturnType<typeof done>[]) => doneMinutesOn(workspace({ spans, attempts }), date)

describe('temps de travail', () => {
  it('compte la correction, les questions et l’exercice repris sans minuteur', () => {
    const attempts = [done('14:30', 30, 'a'), done('15:20', 20, 'b'), done('15:42', null, 'c')]
    const spans = [
      span('chrono', '14:00', '14:30', 'exercise:a'), span('ecran', '14:30', '14:41'), span('envoi', '14:30'),
      span('chrono', '15:00', '15:20', 'exercise:b'), span('envoi', '15:20'), span('ecran', '15:20', '15:25'),
      // Écran éteint, il cherche sur sa feuille, puis envoie sa copie.
      span('ecran', '15:40', '15:42'), span('envoi', '15:42'),
    ]
    expect(attempts.reduce((sum, a) => sum + (a.minutes ?? 0), 0)).toBe(50)
    // De 14 h à 14 h 41, puis de 15 h à 15 h 42 : la pause de 19 minutes n'est pas du travail.
    expect(minutes(spans, attempts)).toBe(83)
    expect(longestOn(workspace({ spans, attempts }), date)).toBe(42)
  })

  it('ne compte rien deux fois', () => {
    const spans = [span('chrono', '14:00', '14:10', 'exercise:a'), span('chrono', '14:30', '14:50', 'exercise:a'), span('ecran', '14:00', '14:50')]
    expect(minutes(spans, [done('14:50', 30, 'a')])).toBe(50)
    expect(minutes(spans.slice(0, 2), [done('14:50', 30, 'a')])).toBe(30)
  })

  it('garde un trou inconnu hors du compte', () => {
    expect(minutes([], [done('14:00', 20), done('16:00', 20)])).toBe(40)
    expect(minutes([span('envoi', '14:00'), span('envoi', '14:26')])).toBe(0)
    expect(minutes([span('envoi', '14:00'), span('envoi', '14:25')])).toBe(25)
  })

  it('ne retire jamais une durée notée : trois copies notées à la suite occupent trois moments', () => {
    expect(minutes([], [done('21:00', 40), done('21:01', 30), done('21:02', 20)])).toBe(90)
    expect(minutes([span('chrono', '20:00', '21:00', 'exercise:z')], [done('21:00', 40), done('21:01', 30)])).toBeGreaterThanOrEqual(70)
  })

  it('ne compte pas un écran seulement ouvert, mais une vraie lecture oui', () => {
    expect(minutes([span('ecran', '14:00', '14:06')])).toBe(0)
    expect(minutes([span('ecran', '14:00', '14:22')])).toBe(22)
  })

  it('ajoute le temps oublié par-dessus ce qui est mesuré', () => {
    const forgotten = task({ title: FORGOTTEN_TITLE, status: 'termine', completedAt: at('21:00'), estimatedMinutes: 60, spentMinutes: 60 })
    const ws = workspace({ tasks: [forgotten], spans: [span('chrono', '20:00', '21:00', 'exercise:a')] })
    expect(workOn(ws, date)).toMatchObject({ minutes: 120, added: 60 })
    expect(growthOn(ws, date).reduce((sum, g) => sum + g.minutes, 0)).toBe(120)
  })

  it('avance au fil de la journée jusqu’au même total', () => {
    const ws = workspace({ attempts: [done('14:30', 30, 'a'), done('15:00', null)], spans: [span('chrono', '14:00', '14:30', 'exercise:a'), span('ecran', '14:30', '14:45'), span('envoi', '15:00')] })
    const steps = growthOn(ws, date)
    expect(steps.map((s) => Math.round(s.minutes))).toEqual([30, 15, 15])
    expect(steps.reduce((sum, s) => sum + s.minutes, 0)).toBe(doneMinutesOn(ws, date))
  })

  it('réduit une journée ancienne à son total, sans le changer', () => {
    const ws = workspace({ attempts: [done('14:30', 30, 'a')], spans: [span('chrono', '14:00', '14:30', 'exercise:a'), span('ecran', '14:30', '14:45')] })
    expect(daysToClose(ws, '2027-01-20')).toEqual([])
    const [day] = daysToClose(ws, '2027-02-20')
    expect(day).toMatchObject({ date, minutes: 45 })
    const closed: Span = { ...span('jour', '00:00'), minutes: day!.minutes }
    expect(doneMinutesOn({ ...ws, spans: [closed] }, date)).toBe(45)
    expect(growthOn({ ...ws, spans: [closed] }, date).reduce((sum, s) => sum + s.minutes, 0)).toBe(45)
  })
})
