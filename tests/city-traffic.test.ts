import { describe, expect, it } from 'vitest'
import { randomFrom } from '../src/planning/city-random'
import { lightAt, sunAt, toneOf } from '../src/ui/city/light'
import { planOf } from '../src/ui/city/plan'
import { hull } from '../src/ui/city/shadow'
import { fbm, reliefOf } from '../src/ui/city/surfaces'
import { Traffic } from '../src/ui/city/traffic'

describe('circulation', () => {
  it('roule cinq minutes sans accident ni embouteillage définitif, train compris', () => {
    for (const [plots, count] of [[8, 8], [24, 20], [44, 28]] as const) {
      const traffic = new Traffic(planOf(plots).roads, randomFrom(`rues${plots}`))
      traffic.resize(count)
      expect(traffic.cars.length).toBeGreaterThanOrEqual(count - 2)
      const run = traffic.cars.map(() => 0)
      let [worst, closest] = [0, 9]
      for (let k = 0; k < 300 * 20; k++) {
        const time = k / 20
        const train = (x: number) => { const nose = ((time * 2.6) % 90) - 40; return x > nose - 12 && x < nose + 6 }
        traffic.step(1 / 20, train)
        traffic.cars.forEach((car, n) => (run[n]! += car.speed / 20))
        worst = Math.max(worst, ...traffic.cars.map((c) => c.waited))
        if (k % 10) continue
        const spots = traffic.cars.map((c) => traffic.place(c))
        spots.forEach((a, i) => spots.slice(i + 1).forEach((b) => (closest = Math.min(closest, Math.hypot(a.x - b.x, a.y - b.y)))))
      }
      expect(closest).toBeGreaterThan(0.45)
      
      expect(worst).toBeLessThan(45)
      expect(Math.min(...run)).toBeGreaterThan(60)
    }
  })

  it('garde sa droite : deux voies voisines vont en sens contraire', () => {
    const { nodes, links } = planOf(8).roads
    links.forEach((list, from) => {
      const [a, b] = [nodes[from]!, nodes[list[0]!.to]!]
      const [mid, way] = [{ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, { x: Math.sign(b.x - a.x), y: Math.sign(b.y - a.y) }]
      // À droite de la route : le quartier autour duquel on tourne.
      const block = Math.floor(from / 4) * 4
      const heart = { x: (nodes[block]!.x + nodes[block + 2]!.x) / 2, y: (nodes[block]!.y + nodes[block + 2]!.y) / 2 }
      expect(way.x * (heart.y - mid.y) - way.y * (heart.x - mid.x)).toBeGreaterThan(0)
    })
  })
})

describe('lumière', () => {
  const at = (month: number, day: number, hour: number) => new Date(2027, month - 1, day, hour)
  it('suit le vrai soleil : haut l’été à midi, couché l’hiver à 18 h', () => {
    expect(sunAt(at(6, 21, 14)).height).toBeGreaterThan(60)
    expect(sunAt(at(1, 5, 13)).height).toBeGreaterThan(15)
    expect(sunAt(at(1, 5, 13)).height).toBeLessThan(24)
    expect(sunAt(at(1, 5, 18)).height).toBeLessThan(0)
    expect(lightAt(at(1, 5, 13)).phase).toBe('jour')
    expect(lightAt(at(1, 5, 20)).phase).toBe('soir')
    expect(lightAt(at(1, 5, 23)).phase).toBe('nuit')
  })
  it('le matin éclaire la droite, le soir la gauche, et les ombres partent à l’opposé', () => {
    const [morning, evening] = [lightAt(at(6, 21, 9)), lightAt(at(6, 21, 19))]
    expect(morning.dir[0]).toBeGreaterThan(morning.dir[1])
    expect(evening.dir[1]).toBeGreaterThan(evening.dir[0])
    for (const l of [morning, evening]) expect(l.shadow.x * l.dir[0] + l.shadow.y * l.dir[1]).toBeLessThan(0)
  })
  it('assombrit la nuit sans éteindre les couleurs', () => {
    const bright = (hour: number) => toneOf(lightAt(at(1, 5, hour)))('#b5653a', 'g').match(/\d+/g)!.reduce((a, b) => a + +b, 0)
    expect(bright(23)).toBeLessThan(bright(13) * 0.65)
    expect(bright(23)).toBeGreaterThan(90)
  })
})

describe('matières', () => {
  it('le bruit se répète sans couture', () => {
    for (let k = 0; k < 20; k++) expect(fbm(0, k / 20, 6, 6, 3)).toBeCloseTo(fbm(1, k / 20, 6, 6, 3), 9)
  })
  it('chaque relief a des pentes, sans valeur folle', () => {
    for (const m of ['brique', 'pierre', 'enduit', 'bois', 'tuile', 'metal', 'pave', 'route', 'terre', 'herbe', 'feuille'] as const) {
      const { slopeU, slopeV, tint } = reliefOf(m)
      const all = [...slopeU, ...slopeV]
      expect(Math.max(...all.map(Math.abs))).toBeGreaterThan(0.02)
      expect(all.concat([...tint]).every(Number.isFinite)).toBe(true)
    }
  })
  it('l’ombre d’un volume est son enveloppe', () => {
    expect(hull([[0, 0], [2, 0], [2, 2], [0, 2], [1, 1]])).toHaveLength(4)
  })
})
