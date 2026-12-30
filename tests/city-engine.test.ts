// @vitest-environment jsdom
/** Le moteur de la ville, avec une fausse puce graphique : toutes les images demandées existent, et le doigt tombe juste. */
import { existsSync, readdirSync, statSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildingIds, decorIds, workIds } from '../src/domain/schema'
import { showcase, type CityScene } from '../src/planning/city-view'
import { CityEngine } from '../src/ui/city/engine'
import { LAST_LOOK } from '../src/ui/city/buildings'
import { PLOT, plotAt } from '../src/ui/city/plan'
import { panels, sheets } from '../src/ui/city/sheets'

const drawn = vi.hoisted(() => ({ quads: 0, most: 0, shadows: 0, freed: 0 }))
vi.mock('../src/ui/city/painter', async (load) => {
  const real = await load<typeof import('../src/ui/city/painter')>()
  const { spriteOf } = await import('../src/ui/city/sheets')
  class Painter {
    white = spriteOf('trait')
    onArrive = () => undefined
    onMissing = () => undefined
    ready = () => true
    settle = () => false
    keep = () => undefined
    resize = () => undefined
    begin = () => (drawn.quads = 0)
    affine = (_: unknown, ...numbers: unknown[]) => {
      if (numbers.some((n) => n !== undefined && !Number.isFinite(n))) throw new Error('Image posée nulle part')
      drawn.quads += 1
    }
    image = this.affine
    solid = () => (drawn.quads += 1)
    shade = () => (drawn.quads += 1)
    veil = () => undefined
    end = () => (drawn.most = Math.max(drawn.most, drawn.quads))
    castShadows = () => (drawn.shadows += 1)
    destroy = () => (drawn.freed += 1)
  }
  return { ...real, Painter }
})

const W = 390
const H = 844
let frames: FrameRequestCallback[] = []
let time = 0
const failed = vi.fn()
const paper = vi.fn(() => null)
beforeEach(() => {
  frames = []
  time = 1000
  failed.mockClear()
  Object.assign(drawn, { quads: 0, most: 0, shadows: 0, freed: 0 })
  HTMLCanvasElement.prototype.getContext = paper as never
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f))
  vi.stubGlobal('cancelAnimationFrame', () => (frames = []))
})
afterEach(() => vi.unstubAllGlobals())
const run = (n: number) => {
  for (let k = 0; k < n; k++) {
    time += 16.7
    for (const f of frames.splice(0)) f(time)
  }
}
const start = (scene: CityScene, hour = 13) => {
  const city = new CityEngine(document.createElement('canvas'), { still: false, onFail: failed })
  city.setInsets(40, 40)
  city.setScene(scene, new Date(2027, 0, 5, hour))
  city.resize(W, H, 3)
  return city
}
/** Ville choisie : un bâtiment par terrain, tous au même niveau. */
const filled = (level: number, more: Partial<CityScene['state']> = {}): CityScene => {
  const scene = showcase()
  const model = scene.state.plots[0]!
  const plots = Array.from({ length: 40 }, (_, n) => ({ ...model, n, level, kind: buildingIds[n % buildingIds.length]!, wear: n % 7 === 0 ? 100 : 0 }))
  return { ...scene, plots: 40, stage: level % 10, state: { ...scene.state, plots, ...more } }
}

it('affiche chaque bâtiment à chaque niveau, chaque objet et chaque heure, sans une image manquante', () => {
  for (let level = 1; level <= LAST_LOOK + 3; level++) {
    const works = Object.fromEntries(workIds.map((id) => [id, level])) as CityScene['state']['works']
    const city = start(filled(level, { works, decor: [...decorIds], trust: level * 7 }), (level * 5) % 24)
    run(level === 9 ? 400 : 60)
    city.destroy()
  }
  expect(failed).not.toHaveBeenCalled()
  // Une image tient largement dans la place prévue, même pour la plus grande ville.
  expect(drawn.most).toBeGreaterThan(200)
  expect(drawn.most).toBeLessThan(6000)
  // Le téléphone ne peint rien lui-même : c'est ce qui le figeait.
  expect(paper).not.toHaveBeenCalled()
})

it('ne refait les ombres que si la ville change', () => {
  const scene = showcase()
  const city = start(scene)
  run(5)
  city.setScene({ ...scene }, new Date(2027, 0, 5, 13))
  city.zoom(1.4, 100, 100)
  run(5)
  expect(drawn.shadows).toBe(1)
  city.setScene({ ...scene, state: { ...scene.state, plots: scene.state.plots.slice(1) } }, new Date(2027, 0, 5, 13))
  run(5)
  expect(drawn.shadows).toBe(2)
})

it('s’arrête et rend la mémoire en partant', () => {
  const city = start(showcase())
  run(3)
  city.destroy()
  run(3)
  expect(frames).toHaveLength(0)
  expect(drawn.freed).toBe(1)
})

describe('la récolte', () => {
  const full = (bubbles: CityScene['bubbles']) => ({ ...showcase(), bubbles })
  it('montre une bulle par bâtiment plein, et la touche avant le bâtiment', () => {
    const city = start(full([{ plot: 0, icon: 'pieces', urgent: false, gold: true }, { plot: 5, icon: 'metal', urgent: false }]))
    run(5)
    const [x, y] = city.burst(0, { coins: 0, metal: 0 }, { coins: [0, 0], metal: [0, 0] })!
    expect(city.hit(x, y - 12)).toEqual({ kind: 'bubble', plot: 0, icon: 'pieces' })
    expect(failed).not.toHaveBeenCalled()
  })
  it('fait voler les pièces, puis plus rien', () => {
    const city = start(full([]))
    run(120)
    const calm = () => {
      run(1)
      return drawn.quads
    }
    const before = calm()
    expect(city.burst(3, { coins: 800, metal: 40 }, { coins: [80, 40], metal: [160, 40] })).not.toBeNull()
    run(12)
    expect(calm()).toBeGreaterThan(before + 40)
    run(120)
    expect(Math.abs(calm() - before)).toBeLessThan(40)
    expect(city.burst(99, { coins: 1, metal: 0 }, { coins: [0, 0], metal: [0, 0] })).toBeNull()
  })
})

describe('le doigt', () => {
  it('trouve le terrain touché, bâti ou libre, et rien dans la mer', () => {
    const full = { ...showcase(), bubbles: [] }
    const only = (keep: number | null) => ({ ...full, state: { ...full.state, plots: full.state.plots.filter((p) => p.n === keep) } })
    const city = start(only(null))
    const touch = (n: number) => {
      const { x, y } = plotAt(n)!
      expect(city.hit(...city.screen(x + PLOT - 0.5, y + PLOT - 0.5))).toEqual({ kind: 'plot', plot: n })
    }
    for (let n = 0; n < full.plots; n++) touch(n)
    for (let n = 0; n < full.plots; n++) {
      city.setScene(only(n), new Date(2027, 0, 5, 13))
      touch(n)
    }
    city.fit(false)
    run(5)
    expect(city.hit(3, H - 3)).toBeNull()
  })
  it('prend le bâtiment de devant quand il en cache un autre', () => {
    const scene = { ...showcase(), bubbles: [] }
    const city = start({ ...scene, state: { ...scene.state, plots: [0, 3].map((n) => ({ ...scene.state.plots[0]!, n, kind: 'immeuble' as const, level: 9 })) } })
    const { x, y } = plotAt(0)!
    expect(city.hit(...city.screen(x + PLOT / 2, y + PLOT / 2))).toEqual({ kind: 'plot', plot: 3 })
    expect(city.hit(...city.screen(x + PLOT / 2, y + PLOT / 2, 5))).toEqual({ kind: 'plot', plot: 0 })
  })
})

it('chaque feuille est dans le dossier, et aucune n’est trop lourde pour rester hors ligne', () => {
  const folder = 'src/ui/city/feuilles'
  const names = [...sheets.flatMap(({ name }) => [name, `${name}-sens`]), ...Object.keys(panels), 'houle', 'nuages']
  for (const name of names) expect(existsSync(`${folder}/${name}.webp`), name).toBe(true)
  const files = readdirSync(folder)
  expect(files).toHaveLength(names.length + 1)
  // Au-delà de 2 Mio, l'installation hors ligne ignore un fichier.
  for (const file of files) expect(statSync(`${folder}/${file}`).size, file).toBeLessThan(2 * 1024 * 1024)
  for (const kind of buildingIds) expect(panels.vues!.keys).toContain(`${kind}:1`)
  for (const id of decorIds) expect(panels.vues!.keys).toContain(id)
})
