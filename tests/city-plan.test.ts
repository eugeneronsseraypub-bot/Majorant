import { describe, expect, it } from 'vitest'
import { BLOCK, FIRST_PLOTS } from '../src/planning/city-rules'
import { sceneOf, showcase } from '../src/planning/city-view'
import { cityOf } from '../src/planning/city'
import { cells, PLOT, planOf, plotAt, railY } from '../src/ui/city/plan'
import { attempt, workspace } from './factories'

describe('plan de la ville', () => {
  it('ne déplace jamais un terrain et ne pose rien l’un sur l’autre, ni sur la place, ni sur la voie', () => {
    const plots = Array.from({ length: cells.length * BLOCK }, (_, n) => plotAt(n)!)
    const cover = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) < PLOT - 1e-6 && Math.abs(a.y - b.y) < PLOT - 1e-6
    plots.forEach((a, i) => {
      expect(plots.slice(i + 1).some((b) => cover(a, b))).toBe(false)
      expect(a.x > -PLOT && a.x < 2 * PLOT && a.y > -PLOT && a.y < 2 * PLOT).toBe(false)
      expect(a.y < railY && a.y + PLOT > railY).toBe(false)
    })
    expect(plotAt(cells.length * BLOCK)).toBeNull()
  })

  it('relie toutes les rues : aucun passant n’est coincé', () => {
    for (const plots of [FIRST_PLOTS, 9, 16, 24, 40, 80]) {
      const { nodes, links } = planOf(plots)
      const seen = new Set([0])
      const queue = [0]
      for (let n = queue.pop(); n !== undefined; n = queue.pop()) for (const m of links[n]!) if (!seen.has(m)) { seen.add(m); queue.push(m) }
      expect(seen.size).toBe(nodes.length)
    }
  })

  it('s’agrandit quartier par quartier', () => {
    expect(planOf(8).open).toHaveLength(3)
    expect(planOf(9).open).toHaveLength(4)
    expect(planOf(200).box.x1).toBeGreaterThan(planOf(8).box.x1)
  })
})

describe('ce que montre le dessin', () => {
  const founded = { id: 'fondation', kind: 'fondation' as const, date: '2026-12-01', createdAt: '2026-12-01T08:00:00.000Z', updatedAt: '2026-12-01T08:00:00.000Z' }
  const at = (time: string, attempts = [] as ReturnType<typeof attempt>[]) => sceneOf(cityOf(workspace({ city: [founded], attempts }), new Date(`2026-12-01T${time}`))!)

  it('la ville dort avant le travail et s’éveille avec lui', () => {
    const work = attempt({ date: '2026-12-01', minutes: 90, createdAt: '2026-12-01T18:00:00.000Z' })
    expect(at('12:00:00').state.plots.some(at('12:00:00').lit)).toBe(false)
    const evening = at('20:00:00', [work])
    expect(evening.state.plots.filter(evening.lit).length).toBeGreaterThanOrEqual(3)
    expect(evening.bubbles.some((b) => b.icon === 'coffre' && b.plot === null)).toBe(true)
  })

  it('montre où construire tant qu’un bâtiment est à portée', () => {
    expect(at('12:00:00').bubbles.filter((b) => b.icon === 'plus').map((b) => b.plot)).toEqual([2, 3, 6, 7])
  })

  it('l’exemple d’avant la fondation tient sur ses terrains', () => {
    const { state, plots } = showcase()
    expect(new Set(state.plots.map((p) => p.n)).size).toBe(state.plots.length)
    expect(state.plots.every((p) => p.n < plots)).toBe(true)
  })
})
