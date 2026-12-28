/** L'équilibre sur des semaines : la ville doit toujours avoir quelque chose à offrir, et répondre au travail réel. */
import { describe, expect, it } from 'vitest'
import { season, type Player } from './city-bot'

const start = '2027-01-04'
const play = (length: number, player: Player) => season(start, length, player).days
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length

describe('équilibre', () => {
  it('à trois heures par jour, une amélioration chaque jour ou presque, sans que les pièces s’entassent', () => {
    const days = play(75, { minutes: () => 180 })
    for (const from of [0, 25, 50]) expect(mean(days.slice(from, from + 25).map((d) => d.built))).toBeGreaterThan(1.5)
    expect(days.at(-1)!.coins).toBeLessThan(15_000)
    expect(days.at(-1)!.trust).toBeGreaterThan(65)
  })

  it('plus de travail, une plus grande ville', () => {
    const levels = [60, 120, 180].map((m) => play(35, { minutes: () => m, tier: 0 }).at(-1)!.levels)
    expect(levels).toEqual([...levels].sort((a, b) => a - b))
    expect(levels[2]!).toBeGreaterThan(levels[0]! * 1.8)
  })

  it('une semaine sans rien coûte cher et se rattrape', () => {
    const days = play(55, { minutes: (n) => (n >= 28 && n < 35 ? 0 : 180) })
    const [before, low, later] = [days[27]!.people, Math.min(...days.slice(28, 42).map((d) => d.people)), days[54]!.people]
    expect(low).toBeLessThan(before * 0.85)
    expect(low).toBeGreaterThan(before * 0.4)
    expect(later).toBeGreaterThan(before)
  })

  it('se passe d’une visite quotidienne', () => {
    const days = play(35, { minutes: () => 180, plays: (n) => n % 7 === 6 })
    expect(days.at(-1)!.people).toBeGreaterThan(14)
    expect(Math.min(...days.map((d) => d.trust))).toBeGreaterThan(45)
  })
})
