/**
 * La ville à l'écran. Tout ce qui ne bouge pas est peint une fois sur une vignette, puis recopié à chaque image :
 * le téléphone n'a presque rien à recalculer. S'arrête quand l'écran est caché.
 */
import type { BubbleIcon, CityScene } from '../../planning/city-view'
import { randomFrom } from '../../planning/city-random'
import { Atmosphere, type Reflection, type View } from './atmosphere'
import { models, jets, type Look } from './buildings'
import { carLook, drawCar, headingOf } from './cars'
import { barrier, barrierSpots, clockHands, clockTower, cloud, DEEP, drawTile, edges, freePlot, lockedPlot, roadLook, towerHeight, viaduct } from './ground'
import { lightAt, toneOf, type Light } from './light'
import { COS, Pen, type Kit, type Point, type Tone } from './pen'
import { CELL, cellX, cellY, PLOT, planOf, plotAt, RAIL, railY, STREET, type Plan } from './plan'
import { CAR, carriage, coats, decorItem, decorSpots, engine as locomotive, flag, lamp, smoke, tree, walker } from './props'
import { Caster, Mirror } from './shadow'
import { soften, Surfaces } from './surfaces'
import { Traffic } from './traffic'

export type Hit = { kind: 'plot'; plot: number } | { kind: 'bubble'; plot: number | null; icon: BubbleIcon } | { kind: 'place' } | null

interface Sprite {
  canvas: HTMLCanvasElement
  /** Origine du monde dans la vignette, en pixels. */
  ax: number
  ay: number
  u: number
  /** Lumière sous laquelle elle a été peinte. */
  light: string
}
interface Item {
  depth: number
  x: number
  y: number
  sprite?: { key: string; box: Box; draw: (p: Pen) => void }
  /** Porte une ombre sur le sol, et assombrit son pied sur cette largeur. */
  casts?: number
  live?: (p: Pen, t: number) => void
  hit?: Hit
}
/** Boîte à peindre, autour de l'origine : emprise au sol et hauteurs. */
interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
  low: number
  high: number
}
interface Passer {
  from: number
  to: number
  at: number
  speed: number
  coat: string
  step: number
  wait: number
}

const FRAME = 1000 / 30
const MAX_SPRITE_U = 96
const WALKERS = 46
const CARS = 26
/** Temps qu'une image peut passer à repeindre des vignettes, en millisecondes. */
const BAKING = 9
/** Ombres : pixels par unité. Peu : elles sont floues. */
const SHADE_U = 14
const DEPTH_FLAT = -1000
/** Distance des nuages qui cachent les bouts du viaduc. */
const CLOUD = 12
const CLOUD_BOX: Box = { x0: -3, y0: -3, x1: 3, y1: 3, low: 0, high: 0.4 }

export class CityEngine {
  private readonly c: CanvasRenderingContext2D
  private scene!: CityScene
  private plan!: Plan
  private items: Item[] = []
  private readonly sprites = new Map<string, Sprite>()
  private light!: Light
  private tone!: Tone
  private kit!: Kit
  private readonly air = new Atmosphere()
  private shade: { canvas: HTMLCanvasElement; ax: number; ay: number; u: number } | null = null
  private reflect: { canvas: HTMLCanvasElement; ax: number; ay: number; u: number } | null = null
  /** Reste à repeindre après un zoom ou un changement de lumière. */
  private pending = false
  private spent = 0
  /** Baisse d'elle-même si le téléphone ne suit pas. */
  private quality = 2
  private slow = 0
  private traffic: Traffic | null = null
  private gates = new Map<number, number>()
  private dpr = 1
  private width = 0
  private height = 0
  /** Pixels par unité, et point du monde au centre de l'écran. */
  private u = 16
  private cx = 0
  private cy = 0
  private aim: { u: number; cx: number; cy: number } | null = null
  /** Haut et bas de l'écran couverts par les boutons, puis par un panneau, en pixels. */
  private insets = { top: 0, bottom: 0 }
  private covered = 0
  /** Élan du doigt, en pixels par seconde. */
  private glide = { x: 0, y: 0 }
  /** Chantiers qui viennent de finir : ils sortent de terre. */
  private readonly fresh = new Map<number, number>()
  private passers: Passer[] = []
  private crowd: { x: number; y: number; coat: string }[] = []
  private train = { x: 0, wait: 0, speed: 0 }
  private selected: number | null = null
  private raf = 0
  private last = 0
  private clock = 0
  private bakeU = 0
  private touched = 0
  private readonly still: boolean
  /** Durée des dernières images, pour mesurer la fluidité. */
  readonly timings: number[] = []

  constructor(private readonly canvas: HTMLCanvasElement, { still }: { still: boolean }) {
    this.c = canvas.getContext('2d')!
    this.still = still
  }

  setScene(scene: CityScene, now = new Date()) {
    const first = !this.scene as boolean
    if (!first && !this.still) {
      const before = new Map(this.scene.state.plots.map((p) => [p.n, `${p.kind}${p.level}`]))
      for (const p of scene.state.plots) if (before.get(p.n) !== `${p.kind}${p.level}`) this.fresh.set(p.n, this.clock)
    }
    this.scene = scene
    const light = lightAt(now)
    if (light.key !== this.light?.key) {
      this.light = light
      this.tone = toneOf(light)
      this.kit = { light, surfaces: new Surfaces(light) }
      this.air.relight(light)
    }
    const plan = planOf(scene.plots)
    const same = this.plan?.tiles.length === plan.tiles.length
    this.plan = plan
    this.items = this.lay()
    this.trim()
    this.shade = this.reflect = null
    this.populate(!same)
    if (first) this.train.x = this.still ? 2 * PLOT - this.trainLength : plan.box.x0 - 14
    if (first || !same) this.fit(!first)
    this.wake()
  }

  // Cadre

  resize(width: number, height: number, dpr: number) {
    if (width === this.width && height === this.height && dpr === this.dpr) return
    const first = this.width === 0
    this.width = width
    this.height = height
    this.dpr = dpr
    this.canvas.width = Math.round(width * dpr)
    this.canvas.height = Math.round(height * dpr)
    if (first && this.scene) this.fit(false)
    this.wake()
  }
  setInsets(top: number, bottom: number) {
    if (top === this.insets.top && bottom === this.insets.bottom) return
    this.insets = { top, bottom }
    if (this.scene) this.fit(false)
  }
  /** Étendue de l'île, telle qu'on la voit : de gauche à droite, puis de haut en bas. */
  private get extent() {
    const across = this.plan.tiles.flatMap((t) => [t.x - t.y - t.d, t.x + t.w - t.y])
    const down = this.plan.tiles.flatMap((t) => [t.x + t.y, t.x + t.w + t.y + t.d])
    return { left: Math.min(...across), right: Math.max(...across), up: Math.min(...down) - 9, low: Math.max(...down) + 3 }
  }
  private get limits() {
    const { left, right, up, low } = this.extent
    const [wide, high] = [this.width / ((right - left) * COS), (this.height - this.insets.top - this.insets.bottom) / ((low - up) * 0.5)]
    const whole = Math.min(wide, high)
    // Sur un téléphone, l'île dépasse un peu des côtés : la ville passe avant le ciel.
    return { min: Math.max(4, whole * 0.85), max: 74, start: Math.max(9, Math.min(high, wide * 1.4)) }
  }
  /** Remplit l'écran avec la ville, sans descendre sous une taille lisible. */
  fit(smooth: boolean) {
    if (!this.plan || this.width === 0) return
    const { left, right, up, low } = this.extent
    const [a, b] = [(left + right) / 2, (up + low) / 2]
    this.move({ u: this.limits.start, cx: (b + a) / 2, cy: (b - a) / 2 }, smooth)
  }
  private move(aim: { u: number; cx: number; cy: number }, smooth: boolean) {
    if (smooth && !this.still) this.aim = aim
    else {
      Object.assign(this, aim)
      this.aim = null
    }
    this.wake()
  }
  focus(plot: number | null, covered = 0) {
    this.selected = plot
    this.covered = covered
    const spot = plot === null ? null : plotAt(plot)
    if (spot) this.move({ u: Math.max(this.u, Math.min(26, this.limits.max)), cx: spot.x + PLOT / 2, cy: spot.y + PLOT / 2 }, true)
    this.wake()
  }
  private get originY() {
    return (this.insets.top + this.height - Math.max(this.covered, this.insets.bottom)) / 2
  }
  /** Le doigt se lève en plein mouvement : la ville continue un peu. */
  fling(x: number, y: number) {
    if (!this.still && Math.hypot(x, y) > 120) this.glide = { x, y }
    this.wake()
  }
  hold() {
    this.glide = { x: 0, y: 0 }
    this.aim = null
  }
  pan(dx: number, dy: number) {
    const a = dx / (COS * this.u)
    const b = dy / (0.5 * this.u)
    this.cx -= (a + b) / 2
    this.cy -= (b - a) / 2
    this.stay()
    this.aim = null
    this.touch()
  }
  zoom(factor: number, x: number, y: number) {
    const [wx, wy] = this.world(x, y)
    const { min, max } = this.limits
    this.u = Math.min(max, Math.max(min, this.u * factor))
    const [nx, ny] = this.world(x, y)
    this.cx += wx - nx
    this.cy += wy - ny
    this.stay()
    this.aim = null
    this.touch()
  }
  private stay() {
    const { x0, y0, x1, y1 } = this.plan.box
    this.cx = Math.min(x1, Math.max(x0, this.cx))
    this.cy = Math.min(y1, Math.max(y0, this.cy))
  }
  private touch() {
    this.touched = performance.now()
    this.wake()
  }
  private world(x: number, y: number): [number, number] {
    const a = (x - this.width / 2) / (COS * this.u)
    const b = (y - this.originY) / (0.5 * this.u)
    return [this.cx + (a + b) / 2, this.cy + (b - a) / 2]
  }
  private screen(x: number, y: number, z = 0): Point {
    return [this.width / 2 + (x - y - this.cx + this.cy) * COS * this.u, this.originY + (x + y - this.cx - this.cy) * 0.5 * this.u - z * this.u]
  }

  // Ce qu'il y a dans la ville

  private lay(): Item[] {
    const { state, plots, lit, stage } = this.scene
    const { works } = state
    const items: Item[] = []
    const look = roadLook(works.rues)
    for (const t of this.plan.tiles) {
      const key = `sol:${t.kind}:${look}:${Number(t.edgeG)}${Number(t.edgeD)}`
      items.push({ depth: DEPTH_FLAT, x: t.x, y: t.y, sprite: { key, box: { x0: 0, y0: 0, x1: t.w, y1: t.d, low: DEEP + 0.05, high: 0.1 }, draw: (p) => drawTile(p, t, look) } })
    }
    const railTiles = this.plan.tiles.filter((t) => t.kind === 'rail')
    if (railTiles.length > 0) {
      const long = 14
      const box: Box = { x0: 0, y0: 0, x1: long, y1: RAIL, low: DEEP + 0.05, high: 0.1 }
      const y = CELL - STREET / 2
      const left = Math.min(...railTiles.map((t) => t.x))
      const right = Math.max(...railTiles.map((t) => t.x + t.w))
      const sprite = { key: 'viaduc', box, draw: (p: Pen) => viaduct(p, long) }
      // Derrière l'île à gauche, devant elle à droite.
      items.unshift({ depth: DEPTH_FLAT - 1, x: left - long, y, sprite })
      items.push({ depth: DEPTH_FLAT + 1, x: right, y, sprite })
      for (const x of [left - CLOUD, right + CLOUD]) items.push({ depth: x + railY + 2, x, y: railY, sprite: { key: 'nuage', box: CLOUD_BOX, draw: cloud } })
    }

    const built = new Map(state.plots.map((p) => [p.n, p]))
    const cells = this.plan.open.length - 1
    for (let n = 0; n < cells * 4; n++) {
      const spot = plotAt(n)
      if (!spot) break
      const plot = built.get(n)
      const at = { x: spot.x, y: spot.y, depth: spot.x + spot.y + PLOT, hit: { kind: 'plot' as const, plot: n } }
      if (!plot) {
        const open = n < plots
        items.push({ ...at, depth: DEPTH_FLAT + 2, sprite: { key: open ? 'libre' : `ferme:${n % 5}`, box: { x0: 0, y0: 0, x1: PLOT, y1: PLOT, low: 0.1, high: 0.6 }, draw: open ? freePlot : (p) => lockedPlot(p, n % 5) } })
        continue
      }
      const model = models[plot.kind]
      const now: Look = { level: plot.level, lit: lit(plot), broken: plot.wear >= 100, seed: n }
      const key = `${plot.kind}:${plot.level}:${Number(now.lit)}${Number(now.broken)}:${plot.kind === 'immeuble' || plot.kind === 'fonderie' || plot.kind === 'gare' ? n : n % 3}`
      items.push({
        ...at, casts: 1.45,
        sprite: { key, box: { x0: 0, y0: 0, x1: PLOT, y1: PLOT, low: 0.1, high: model.height(plot.level) + 0.4 }, draw: (p) => model.draw(p, now) },
        live: (p, t) => {
          model.live?.(p, now, t)
          if (plot.level >= 10) p.line([p.at(0.05, 2.95, 0.03), p.at(2.95, 2.95, 0.03), p.at(2.95, 0.05, 0.03)], plot.level >= 15 ? '!#ffd86b' : '#e2b355', plot.level >= 15 ? 0.13 : 0.08)
          if (now.broken) {
            smoke(p, 1.4, 1.4, Math.min(1.6, model.height(plot.level) - 1.2), t * 1.4, 1, '#3a3230', n)
            if (Math.sin(t * 9 + n) > 0.75) p.dot(1.5 + 0.3 * Math.sin(t * 31), 1.9, 1.1, 0.07, '!#ffe08a')
          }
        },
      })
    }

    // Place de l'horloge.
    const mid = PLOT
    items.push({
      depth: 2 * mid, x: mid, y: mid, hit: { kind: 'place' }, casts: 1.25,
      sprite: { key: `tour:${stage}:${Math.min(6, works.monument)}`, box: { x0: -1.6, y0: -1.6, x1: 1.6, y1: 1.6, low: 0.2, high: towerHeight(stage) + 4.4 }, draw: (p) => clockTower(p, stage, works.monument, true) },
      live: (p) => clockHands(p, stage, new Date()),
    })
    const standing = state.decor.filter((d) => decorSpots[d])
    for (const id of standing) {
      const [x, y] = decorSpots[id]!
      items.push({ depth: x + y, x, y, casts: 0.4, sprite: { key: `objet:${id}`, box: { x0: -1.2, y0: -1.2, x1: 1.2, y1: 1.2, low: 0.1, high: 1.8 }, draw: (p) => decorItem(p, id) }, live: id === 'fontaine' ? (p, t) => jets(p, 0, 0, 0.6, t) : undefined })
    }
    this.furnish(items)
    if (state.trust >= 70) for (const [x, y] of [[-0.35, 6.35], [6.35, -0.35]] as const) items.push({ depth: x + y, x, y, live: (p, t) => flag(p, 0, 0, 0.4, t + x, '#e2b355') })
    return items.sort((a, b) => a.depth - b.depth)
  }

  /** Lampes et arbres : quelques-uns à chaque niveau, répartis sur les coins puis le long des rues. */
  private furnish(items: Item[]) {
    const { works } = this.scene.state
    const night = this.light.night > 0.35
    const along = [1.5, 4.5, 3, 0.6, 5.4]
    for (const { i, j } of this.plan.open) {
      const [x0, y0] = [cellX(i), cellY(j)]
      const edge = 2 * PLOT + 0.4
      const lamps = Math.min(6, works.lampes)
      const trees = Math.min(8, works.arbres)
      const spots: [number, number][] = [[edge, edge], [edge, 3], [3, edge], [edge, 0.2], [0.2, edge], [-0.4, 3]]
      for (const [a, b] of spots.slice(0, Math.max(1, lamps))) {
        const fancy = works.lampes >= 7
        items.push({ depth: x0 + a + y0 + b, x: x0 + a, y: y0 + b, sprite: { key: `lampe:${Number(fancy)}${Number(night)}`, box: { x0: -0.9, y0: -0.9, x1: 0.9, y1: 0.9, low: 0.3, high: 1.9 }, draw: (p) => lamp(p, 0, 0, night, fancy) } })
      }
      for (let k = 0; k < trees; k++) {
        const v = along[Math.floor(k / 2)] ?? 2.2
        const [a, b] = k % 2 ? [v, edge] : [edge, v]
        items.push({ depth: x0 + a + y0 + b, x: x0 + a, y: y0 + b, casts: 0.12, sprite: { key: `arbre:${k % 2}`, box: { x0: -0.5, y0: -0.5, x1: 0.5, y1: 0.5, low: 0.2, high: 1.3 }, draw: (p) => tree(p, 0, 0, k % 2 ? 0.75 : 0.9) } })
      }
    }
  }

  private populate(fresh: boolean) {
    const { state } = this.scene
    const { nodes, links } = this.plan
    // Une ville qui va mal a des rues vides.
    const wanted = Math.min(WALKERS, Math.round((state.people / 3) * (state.trust < 35 ? 0.4 : 0.6 + state.trust / 160)) + 2)
    if (fresh) this.passers = []
    while (this.passers.length < wanted) {
      const from = Math.floor(Math.random() * nodes.length)
      const to = links[from]![Math.floor(Math.random() * links[from]!.length)]!
      this.passers.push({ from, to, at: Math.random(), speed: 0.45 + Math.random() * 0.35, coat: coats[this.passers.length % coats.length]!, step: Math.random(), wait: 0 })
    }
    this.passers.length = Math.min(this.passers.length, wanted)
    // Moins de voitures quand il y a peu de monde, ou que la confiance s'en va.
    if (fresh || !this.traffic) this.traffic = new Traffic(this.plan.roads)
    this.traffic.resize(Math.min(CARS, Math.round((2 + state.people / 9) * (state.trust < 35 ? 0.5 : 1)), this.plan.open.length * 3))
    const random = randomFrom('foule')
    const angry = state.trust < 35 ? Math.min(12, 3 + Math.round(state.people / 12)) : 0
    this.crowd = Array.from({ length: angry }, (_, k) => ({ x: 1.6 + random() * 2.8, y: 4.6 + random() * 1.2, coat: coats[k % coats.length]! }))
  }

  // Vignettes

  private bake(key: string, { x0, y0, x1, y1, low, high }: Box, draw: (p: Pen) => void): Sprite {
    const known = this.sprites.get(key)
    if (known && known.u === this.bakeU && known.light === this.light.key) return known
    // Pendant un geste, l'ancienne vignette étirée suffit : on repeint quand le doigt se lève, sans dépasser le temps d'une image.
    const start = performance.now()
    if (known && (start - this.touched < 180 || this.spent > BAKING)) {
      this.pending = true
      return known
    }
    // Première image : une ébauche sans matières, vite remplacée.
    const rough = !known && this.spent > BAKING * 4
    if (rough) this.pending = true
    const u = rough ? this.bakeU / 2 : this.bakeU
    const pad = 3
    const ax = Math.ceil((y1 - x0) * COS * u) + pad
    const ay = Math.ceil((-(x0 + y0) * 0.5 + high) * u) + pad
    const canvas = known?.canvas ?? document.createElement('canvas')
    canvas.width = ax + Math.ceil((x1 - y0) * COS * u) + pad
    canvas.height = ay + Math.ceil(((x1 + y1) * 0.5 + low) * u) + pad
    const c = canvas.getContext('2d')!
    const pen = new Pen(c, ax, ay, u, this.tone, rough ? undefined : this.kit)
    draw(pen)
    if (pen.lamps.length > 0 && this.light.night > 0.1) this.bloom(c, canvas, pen)
    const sprite = { canvas, ax, ay, u, light: this.light.key }
    this.sprites.set(key, sprite)
    this.spent += performance.now() - start
    return sprite
  }
  /** Halo autour de tout ce qui éclaire : les mêmes formes, en petit, floutées, puis ajoutées. */
  private bloom(c: CanvasRenderingContext2D, { width, height }: HTMLCanvasElement, { lamps, u }: Pen) {
    const k = Math.min(1, 9 / u)
    const small = document.createElement('canvas')
    small.width = Math.ceil(width * k)
    small.height = Math.ceil(height * k)
    const s = small.getContext('2d')!
    s.fillStyle = '#000'
    for (const { points } of lamps) {
      s.beginPath()
      for (const [x, y] of points) s.lineTo(x * k, y * k)
      s.fill()
    }
    soften(small, 1)
    s.globalCompositeOperation = 'source-in'
    s.fillStyle = '#ffb65a'
    s.fillRect(0, 0, small.width, small.height)
    c.globalCompositeOperation = 'lighter'
    c.globalAlpha = 0.75 * this.light.night
    c.drawImage(small, 0, 0, width, height)
    c.globalAlpha = 1
    c.globalCompositeOperation = 'source-over'
  }
  /** Cadre d'un dessin de toute la ville : taille et origine, en pixels. */
  private sheet(u: number, high: number, low: number) {
    const { x0, y0, x1, y1 } = this.plan.box
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil((x1 - x0 + y1 - y0) * COS * u) + 4
    canvas.height = Math.ceil((((x1 + y1 - x0 - y0) * 0.5) + high + low) * u) + 4
    return { canvas, ax: (y1 - x0) * COS * u + 2, ay: (high - (x0 + y0) * 0.5) * u + 2, u }
  }
  /** Ombres de toute la ville, peintes ensemble : deux ombres qui se croisent ne s'ajoutent pas. */
  private castShadows() {
    const { x0, y0, x1, y1 } = this.plan.box
    const layer = this.sheet(Math.min(SHADE_U, 1500 / ((x1 - x0 + y1 - y0) * COS)), 0.2, 0.2)
    const c = layer.canvas.getContext('2d')!
    const spot = (x: number, y: number): Point => [layer.ax + (x - y) * COS * layer.u, layer.ay + (x + y) * 0.5 * layer.u]
    const quad = (pen: CanvasRenderingContext2D, x: number, y: number, a: number, b: number) => {
      pen.beginPath()
      for (const [p, q] of [spot(x, y), spot(x + a, y), spot(x + a, y + b), spot(x, y + b)]) pen.lineTo(p, q)
      pen.fill()
    }
    // Occlusion : le sol s'assombrit tout autour des murs.
    const close = document.createElement('canvas')
    close.width = layer.canvas.width
    close.height = layer.canvas.height
    const a = close.getContext('2d')!
    a.fillStyle = '#000'
    for (const item of this.items) {
      if (!item.casts || !item.sprite) continue
      const [x, y] = spot(item.x, item.y)
      item.sprite.draw(new Caster(c, x, y, layer.u, this.light.shadow))
      const half = item.casts
      const mid = item.hit?.kind === 'plot' ? PLOT / 2 : 0
      quad(a, item.x + mid - half, item.y + mid - half, half * 2, half * 2)
    }
    const r = layer.u / SHADE_U
    soften(layer.canvas, Math.max(1, Math.round(1.4 * r)))
    soften(close, Math.max(1, Math.round(4 * r)))
    // Une ombre n'est jamais noire : elle garde la couleur du ciel.
    const tint = (pen: CanvasRenderingContext2D, color: string) => {
      pen.globalCompositeOperation = 'source-in'
      pen.fillStyle = color
      pen.fillRect(0, 0, layer.canvas.width, layer.canvas.height)
      pen.globalCompositeOperation = 'source-over'
    }
    tint(c, `rgb(16 14 38 / ${this.light.shadow.alpha})`)
    tint(a, 'rgb(14 9 18 / 0.5)')
    c.drawImage(close, 0, 0)
    // Rien ne dépasse de l'île.
    const mask = document.createElement('canvas')
    mask.width = layer.canvas.width
    mask.height = layer.canvas.height
    const m = mask.getContext('2d')!
    for (const t of this.plan.tiles) quad(m, t.x - 0.02, t.y - 0.02, t.w + 0.04, t.d + 0.04)
    m.globalCompositeOperation = 'source-in'
    m.drawImage(layer.canvas, 0, 0)
    // L'ombre finit sur un canevas jamais relu : le téléphone le garde en mémoire graphique.
    return { ...layer, canvas: mask }
  }
  /** Reflet de la ville dans l'eau : seuls les quartiers du bord s'y voient. */
  private castReflection() {
    const { x0, y0, x1, y1 } = this.plan.box
    const layer = this.sheet(Math.min(22, 1500 / ((x1 - x0 + y1 - y0) * COS)), 0, 12)
    const c = layer.canvas.getContext('2d')!
    const pen = (x: number, y: number) => new Mirror(c, layer.ax + (x - y) * COS * layer.u, layer.ay + (x + y) * 0.5 * layer.u, layer.u, this.tone, -DEEP)
    const shores = this.plan.tiles.filter((t) => t.edgeG || t.edgeD)
    const near = (x: number, y: number) => shores.some((t) => x >= t.x && x < t.x + t.w && y >= t.y && y < t.y + t.d)
    for (const item of this.items) if (item.casts && item.sprite && near(item.x + 0.01, item.y + 0.01)) item.sprite.draw(pen(item.x, item.y))
    for (const t of shores) edges(pen(t.x, t.y), t)
    c.globalCompositeOperation = 'source-atop'
    c.globalAlpha = 0.34
    c.fillStyle = this.light.sky.water
    c.fillRect(0, 0, layer.canvas.width, layer.canvas.height)
    return layer
  }
  private trim() {
    const used = new Set(this.items.map((i) => i.sprite?.key))
    for (const key of this.sprites.keys()) if (!used.has(key) && !/^(auto|wagon|loco)/.test(key)) this.sprites.delete(key)
  }

  // Image

  private readonly tick = (time: number) => {
    this.raf = 0
    if (document.hidden) return
    const busy = this.aim !== null || time - this.touched < 400
    if (!busy && time - this.last < FRAME - 2) return this.again()
    const dt = Math.min(0.1, (time - this.last) / 1000)
    this.adapt(time - this.last, busy)
    this.last = time
    this.spent = 0
    this.pending = false
    const start = performance.now()
    this.step(dt)
    this.paint()
    this.timings.push(performance.now() - start)
    if (this.timings.length > 240) this.timings.shift()
    if (!this.still || busy || this.pending) this.again()
  }
  /** Trop d'images en retard d'affilée : on retire d'abord le grain, puis les effets les plus lourds. */
  private adapt(gap: number, busy: boolean) {
    if (busy || this.pending || gap > 400) return
    this.slow = Math.max(0, this.slow + (gap > FRAME * 1.45 ? 1 : -0.6))
    if (this.slow < 24 || this.quality === 0) return
    this.quality -= 1
    this.slow = 0
  }
  private again() {
    this.raf = requestAnimationFrame(this.tick)
  }
  wake() {
    if (this.raf === 0 && this.scene && this.width > 0) this.again()
  }
  stop() {
    cancelAnimationFrame(this.raf)
    this.raf = 0
  }

  private step(dt: number) {
    if (this.aim) {
      const k = 1 - Math.exp(-dt * 9)
      this.u += (this.aim.u - this.u) * k
      this.cx += (this.aim.cx - this.cx) * k
      this.cy += (this.aim.cy - this.cy) * k
      if (Math.abs(this.aim.u - this.u) < 0.05 && Math.hypot(this.aim.cx - this.cx, this.aim.cy - this.cy) < 0.02) this.aim = null
    }
    if (this.glide.x !== 0 || this.glide.y !== 0) {
      this.pan(this.glide.x * dt, this.glide.y * dt)
      const k = Math.exp(-dt * 5)
      this.glide = Math.hypot(this.glide.x, this.glide.y) < 12 ? { x: 0, y: 0 } : { x: this.glide.x * k, y: this.glide.y * k }
    }
    if (this.still) return
    this.clock += dt
    this.rideTrain(dt)
    const closed = (x: number) => x > this.train.x - 1.6 && x < this.train.x + this.trainLength + (this.train.wait > 0 ? 1.6 : 7)
    this.traffic?.step(dt, closed)
    for (const { i } of this.plan.open) for (const { x } of barrierSpots(cellX(i))) {
      const open = this.gates.get(x) ?? 1
      this.gates.set(x, Math.min(1, Math.max(0, open + (closed(x) ? -dt : dt) * 1.3)))
    }
    const { nodes, links } = this.plan
    const near = (x: number) => x > this.train.x - 2 && x < this.train.x + this.trainLength + 3
    for (const w of this.passers) {
      const [a, b] = [nodes[w.from]!, nodes[w.to]!]
      const long = Math.max(0.1, Math.hypot(b.x - a.x, b.y - a.y))
      const crossing = Math.min(a.y, b.y) < railY && Math.max(a.y, b.y) > railY
      if (crossing && w.at < 0.12 && near(a.x)) continue
      w.at += (dt * w.speed) / long
      w.step = (w.step + dt * w.speed * 2.2) % 1
      if (w.at < 1) continue
      const next = links[w.to]!.filter((n) => n !== w.from)
      const to = next.length > 0 ? next[Math.floor(Math.random() * next.length)]! : w.from
      Object.assign(w, { from: w.to, to, at: 0 })
    }
  }
  private get wagons() {
    return Math.min(7, 2 + this.scene.state.works.train)
  }
  private get trainLength() {
    return this.wagons * CAR + 1.4
  }
  /** Le train arrive par le viaduc, s'arrête devant la place, puis repart. */
  private rideTrain(dt: number) {
    const { box } = this.plan
    const t = this.train
    if (t.wait > 0) {
      t.wait -= dt
      return
    }
    const nose = t.x + this.trainLength
    const stop = 2 * PLOT
    const gap = stop - nose
    const cruise = 2.6
    const goal = gap > 0 && gap < 5 ? Math.max(0.25, cruise * Math.sqrt(gap / 5)) : cruise
    t.speed += Math.max(-dt * 3, Math.min(dt * 0.9, goal - t.speed))
    const before = gap
    t.x += t.speed * dt
    if (before > 0 && stop - (t.x + this.trainLength) <= 0.02) {
      t.wait = 4
      t.speed = 0
      t.x = stop - this.trainLength + 0.02
    }
    if (t.x > box.x1 + 16) {
      t.x = box.x0 - 16 - this.trainLength
      t.wait = 3
    }
  }

  private paint() {
    const { c, dpr, width, height, u } = this
    // Un cran de netteté sur quatre : la plupart des petits zooms ne repeignent rien.
    const wanted = Math.min(MAX_SPRITE_U, u * dpr)
    if (performance.now() - this.touched > 180 && !this.aim) this.bakeU = Math.round(wanted * 4) / 4
    else if (this.bakeU === 0) this.bakeU = wanted
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.shade ??= this.castShadows()
    this.reflect ??= this.castReflection()
    const { x0: left, y0: back } = this.plan.box
    const corner = this.screen(left, back)[1]
    const [wx, wy] = this.screen(0, 0, -DEEP)
    const view: View = { width, height, dpr, u, x: wx, y: wy, horizon: Math.min(height * 0.34, corner * 0.72), quality: this.quality, t: this.clock }
    const place = ({ canvas, ax, ay, u: from }: { canvas: HTMLCanvasElement; ax: number; ay: number; u: number }): Reflection => {
      const [x, y] = this.screen(0, 0)
      const k = u / from
      return { canvas, x: x - ax * k, y: y - ay * k, k }
    }
    this.air.back(c, view, place(this.reflect))
    this.paintAurora()
    const t = this.clock
    const pen = new Pen(c, 0, 0, u, this.tone)
    const move = (x: number, y: number) => {
      const [sx, sy] = this.screen(x, y)
      const m = pen as { ox: number; oy: number }
      m.ox = sx
      m.oy = sy
      return [sx, sy] as const
    }
    const draw = (item: Item) => {
      const [sx, sy] = move(item.x, item.y)
      if (item.sprite) {
        const { x0, y0, x1, y1, low, high } = item.sprite.box
        if (sx + (x1 - y0) * COS * u < 0 || sx - (y1 - x0) * COS * u > width || sy + ((x1 + y1) * 0.5 + low) * u < 0 || sy - (high - (x0 + y0) * 0.5) * u > height) return
        const s = this.bake(item.sprite.key, item.sprite.box, item.sprite.draw)
        const k = u / s.u
        const plot = item.hit?.kind === 'plot' ? item.hit.plot : -1
        const born = this.fresh.get(plot)
        const age = born === undefined ? 1 : (t - born) / 0.7
        if (age >= 1) {
          this.fresh.delete(plot)
          c.drawImage(s.canvas, sx - s.ax * k, sy - s.ay * k, s.canvas.width * k, s.canvas.height * k)
        } else {
          // Il dépasse un peu sa taille, puis se pose, dans un nuage de poussière.
          const rise = 1 + 2.2 * (age - 1) ** 3 + 1.2 * (age - 1) ** 2
          const base = sy + 1.5 * PLOT * 0.5 * u
          c.drawImage(s.canvas, sx - s.ax * k, base - (base - sy + s.ay * k) * rise, s.canvas.width * k, s.canvas.height * k * rise)
          for (let i = 0; i < 10; i++) {
            const way = (i / 10) * Math.PI * 2
            pen.pad(1.5 + Math.cos(way) * (1.2 + age), 1.5 + Math.sin(way) * (1.2 + age), 0.25, 0.42 * (1 - age), '#e9d9bd', 0.7)
          }
          return
        }
      }
      item.live?.(pen, t)
    }
    const moving: { depth: number; draw: () => void }[] = []
    this.passers.forEach((w) => {
      const [a, b] = [this.plan.nodes[w.from]!, this.plan.nodes[w.to]!]
      const [x, y] = [a.x + (b.x - a.x) * w.at, a.y + (b.y - a.y) * w.at]
      moving.push({ depth: x + y, draw: () => void (move(x, y), walker(pen, 0, 0, w.coat, w.step, b.x - b.y < a.x - a.y)) })
    })
    this.traffic?.cars.forEach((car) => {
      const { x, y, angle } = this.traffic!.place(car)
      const heading = headingOf(angle)
      const heavy = this.scene.state.plots.some((p) => p.kind === 'gare' || p.kind === 'fonderie')
      const { kind, paint } = carLook(car.look, heavy)
      const night = this.light.night > 0.35
      const r = night ? 2 : 0.7
      moving.push({ depth: x + y, draw: () => draw({ depth: 0, x, y, sprite: { key: `auto:${kind}${paint}:${heading}:${Number(night)}`, box: { x0: -r, y0: -r, x1: r, y1: r, low: 0.05, high: 0.75 }, draw: (p) => drawCar(p, kind, paint, heading, night) } }) })
    })
    for (const { i, j } of this.plan.open) {
      if (j !== 0 || !this.plan.open.some((c) => c.i === i && c.j === 1)) continue
      for (const { x, y, way } of barrierSpots(cellX(i))) {
        const open = this.gates.get(x) ?? 1
        moving.push({ depth: x + y, draw: () => void (move(x, y), barrier(pen, way, open, open < 0.9 && Math.sin(t * 9) > 0)) })
      }
    }
    this.crowd.forEach((w, k) => moving.push({ depth: w.x + w.y, draw: () => void (move(w.x, w.y), walker(pen, 0, 0, w.coat, (t * 1.6 + k * 0.3) % 1, k % 2 === 0, true)) }))
    this.addTrain(moving, pen, move, draw)
    moving.sort((a, b) => a.depth - b.depth)
    let m = 0
    let marked = false
    for (const item of this.items) {
      if (!marked && item.depth > DEPTH_FLAT + 2) {
        const s = place(this.shade)
        c.drawImage(s.canvas, s.x, s.y, s.canvas.width * s.k, s.canvas.height * s.k)
        this.paintShore(pen, move)
        this.paintSelection(pen, move)
        marked = true
      }
      while (m < moving.length && moving[m]!.depth < item.depth) moving[m++]!.draw()
      draw(item)
    }
    while (m < moving.length) moving[m++]!.draw()
    this.paintAir(pen, move, t)
    this.air.front(c, view)
    this.paintBubbles()
  }
  /** Écume au pied du quai. */
  private paintShore(pen: Pen, move: (x: number, y: number) => unknown) {
    const wave = (k: number) => 0.035 * Math.sin(k * 3.1 + this.clock * 1.6) + 0.02 * Math.sin(k * 7.3 - this.clock * 2.3)
    for (const { x, y, w, d, edgeG, edgeD } of this.plan.tiles) {
      if (!edgeG && !edgeD) continue
      move(x, y)
      const n = Math.ceil(Math.max(w, d) * 1.5)
      for (const [far, alpha] of [[0.02, 0.5], [0.16, 0.2]] as const) {
        if (edgeG) pen.line(Array.from({ length: n + 1 }, (_, i) => pen.at((w * i) / n, d + far + wave(x + (w * i) / n), -DEEP)), '!#e9f4ec', 0.05, alpha)
        if (edgeD) pen.line(Array.from({ length: n + 1 }, (_, i) => pen.at(w + far + wave(y + (d * i) / n), (d * i) / n, -DEEP)), '!#e9f4ec', 0.05, alpha)
      }
    }
  }

  private addTrain(moving: { depth: number; draw: () => void }[], pen: Pen, move: (x: number, y: number) => unknown, draw: (item: Item) => void) {
    const { box } = this.plan
    const { state } = this.scene
    const loaded = state.plots.some((p) => p.kind === 'gare' || p.kind === 'fonderie')
    const add = (x: number, paint: () => void) => {
      // Il apparaît et disparaît derrière les nuages, au bout du viaduc.
      if (x < box.x0 - CLOUD || x + CAR > box.x1 + CLOUD) return
      moving.push({ depth: x + 0.7 + railY, draw: () => void (move(x, railY), paint()) })
    }
    const area: Box = { x0: -0.8, y0: -0.8, x1: 1.8, y1: 0.8, low: 0.1, high: 1.1 }
    const roll = (x: number, key: string, paint: (p: Pen) => void) => draw({ depth: 0, x, y: railY, sprite: { key, box: area, draw: paint } })
    for (let k = 0; k < this.wagons; k++) add(this.train.x + k * CAR, () => roll(this.train.x + k * CAR, `wagon:${k}:${Number(loaded)}`, (p) => carriage(p, 0, 0, k, loaded)))
    add(this.train.x + this.wagons * CAR, () => {
      roll(this.train.x + this.wagons * CAR, 'loco', (p) => locomotive(p, 0, 0))
      move(this.train.x + this.wagons * CAR, railY)
      smoke(pen, 1.08, 0, 0.95, this.clock * (this.train.wait > 0 ? 1 : 2.2), 0.5)
    })
  }

  private paintAurora() {
    const { c, width, height, light } = this
    if (light.night < 0.6 || !this.scene.state.decor.includes('aurore')) return
    for (let k = 0; k < 3; k++) {
      const y = height * (0.1 + k * 0.05)
      const h = height * 0.16
      const band = c.createLinearGradient(0, y - h, 0, y + h)
      band.addColorStop(0, '#6fe0b800')
      band.addColorStop(0.5, k === 1 ? '#b39ae055' : '#6fe0b855')
      band.addColorStop(1, '#6fe0b800')
      c.fillStyle = band
      c.beginPath()
      for (let i = 0; i <= 20; i++) c.lineTo((width * i) / 20, y - h + 18 * Math.sin(i * 0.5 + this.clock * 0.3 + k))
      for (let i = 20; i >= 0; i--) c.lineTo((width * i) / 20, y + h + 18 * Math.sin(i * 0.5 + this.clock * 0.3 + k + 0.6))
      c.fill()
    }
  }

  private paintSelection(pen: Pen, move: (x: number, y: number) => unknown) {
    const spot = this.selected === null ? null : plotAt(this.selected)
    if (!spot) return
    move(spot.x, spot.y)
    const k = 0.08 + 0.05 * Math.sin(this.clock * 4)
    const ring = [pen.at(-k, -k), pen.at(PLOT + k, -k), pen.at(PLOT + k, PLOT + k), pen.at(-k, PLOT + k), pen.at(-k, -k)]
    pen.line(ring, '!#ffe9a8', 0.16)
  }

  private paintAir(pen: Pen, move: (x: number, y: number) => unknown, t: number) {
    const { c, u } = this
    const { decor } = this.scene.state
    const { x0, x1 } = this.plan.box
    if (decor.includes('oiseaux')) {
      for (let k = 0; k < 5; k++) {
        const turn = t * 0.28 + k * 0.16
        move(3 + Math.cos(turn) * (6 + k * 0.3), 3 + Math.sin(turn) * (6 + k * 0.3))
        const [a, b] = pen.at(0, 0, 6.5 + Math.sin(t + k) * 0.3)
        const flap = Math.sin(t * 9 + k * 2) * 0.12
        pen.line([[a - 0.2 * u, b - flap * u], [a, b], [a + 0.2 * u, b - flap * u]], '#f5d487', 0.06)
      }
    }
    if (decor.includes('dirigeable')) {
      const span = x1 - x0 + 24
      const x = ((t * 0.55 + 10) % span) - span / 2
      move(3 + x * 0.7, 3 - x * 0.7)
      airship(pen, 9 + Math.sin(t * 0.5) * 0.25)
    }
    if (decor.includes('feux') && this.light.night > 0.35) {
      for (let k = 0; k < 2; k++) {
        const age = (t * 0.32 + k * 0.5) % 1
        const turn = Math.floor(t * 0.32 + k * 0.5)
        const random = randomFrom(`feu:${turn}:${k}`)
        move(1 + random() * 4, 1 + random() * 4)
        const color = ['#ffcf70', '#ff9d70', '#9fe0d0', '#f2a0b8'][Math.floor(random() * 4)]!
        const z = 9 + random() * 2
        if (age < 0.3) pen.dot(0, 0, (age / 0.3) * z, 0.07, `!${color}`)
        else {
          const spread = 1 - (1 - (age - 0.3) / 0.7) ** 3
          const [a, b] = pen.at(0, 0, z)
          c.fillStyle = color
          c.globalAlpha = 1 - spread * spread
          for (let i = 0; i < 26; i++) {
            const way = (i / 26) * Math.PI * 2
            const r = (i % 2 ? 1.7 : 1.05) * spread * u
            c.beginPath()
            c.arc(a + Math.cos(way) * r, b + Math.sin(way) * r + spread * spread * 0.5 * u, 0.06 * u, 0, Math.PI * 2)
            c.fill()
          }
          c.globalAlpha = 1
        }
      }
    }
    if (decor.includes('neige')) {
      c.fillStyle = '#ffffff'
      c.globalAlpha = 0.7
      const { width, height } = this
      for (let i = 0; i < 70; i++) {
        const fall = (i * 0.137 + t * (0.03 + (i % 5) * 0.008)) % 1
        const x = ((i * 0.618) % 1) * width + Math.sin(t * 0.7 + i) * 14
        c.beginPath()
        c.arc(x, fall * height, 1 + (i % 3) * 0.6, 0, Math.PI * 2)
        c.fill()
      }
      c.globalAlpha = 1
    }
  }

  // Bulles et appuis

  private bubbleSpots() {
    const { bubbles, state, stage } = this.scene
    const byPlot = new Map(state.plots.map((p) => [p.n, p]))
    const seen = new Map<number | null, number>()
    return bubbles.map((b) => {
      const spot = b.plot === null ? { x: PLOT, y: PLOT, z: towerHeight(stage) + 4.7 } : { ...plotAt(b.plot)!, z: 0 }
      const plot = b.plot === null ? undefined : byPlot.get(b.plot)
      const z = b.plot === null ? spot.z : plot ? Math.min(models[plot.kind].height(plot.level) - 0.4, 6) : 0.3
      const [x, y] = b.plot === null ? this.screen(spot.x, spot.y, z) : this.screen(spot.x + PLOT / 2, spot.y + PLOT / 2, z)
      const rank = seen.get(b.plot) ?? 0
      seen.set(b.plot, rank + 1)
      const r = Math.max(9, Math.min(17, this.u * 0.75))
      return { ...b, x: x + rank * r * 2.2, y: y - r + (this.still ? 0 : Math.sin(this.clock * 2.4 + (b.plot ?? 0)) * 2), r }
    })
  }
  private paintBubbles() {
    const { c } = this
    for (const { x, y, r, icon, urgent } of this.bubbleSpots()) {
      c.fillStyle = urgent ? '#ff8fb0' : icon === 'plus' ? '#fff3d3e6' : '#ffd27a'
      c.beginPath()
      c.arc(x, y, r, 0, Math.PI * 2)
      c.fill()
      if (icon !== 'plus') {
        c.beginPath()
        c.moveTo(x - r * 0.35, y + r * 0.85)
        c.lineTo(x, y + r * 1.45)
        c.lineTo(x + r * 0.35, y + r * 0.85)
        c.fill()
      }
      c.strokeStyle = '#2b1a12'
      c.fillStyle = '#2b1a12'
      c.lineWidth = Math.max(1.4, r * 0.17)
      sign(c, icon, x, y, r * 0.52)
    }
  }

  hit(x: number, y: number): Hit {
    for (const b of this.bubbleSpots().reverse()) if (Math.hypot(b.x - x, b.y - y) < Math.max(22, b.r * 1.3)) return b.icon === 'plus' ? { kind: 'plot', plot: b.plot! } : { kind: 'bubble', plot: b.plot, icon: b.icon }
    for (let k = this.items.length - 1; k >= 0; k--) {
      const item = this.items[k]!
      if (!item.hit || !item.sprite) continue
      const s = this.sprites.get(item.sprite.key)
      if (!s) continue
      const [sx, sy] = this.screen(item.x, item.y)
      const f = s.u / this.u
      const [px, py] = [(x - sx) * f + s.ax, (y - sy) * f + s.ay]
      if (px < 0 || py < 0 || px >= s.canvas.width || py >= s.canvas.height) continue
      if (s.canvas.getContext('2d')!.getImageData(Math.floor(px), Math.floor(py), 1, 1).data[3]! > 40) return item.hit
    }
    return null
  }
}

export function airship(p: Pen, z: number) {
  const { c, u } = p
  const [a, b] = p.at(0, 0, z)
  const k = u / 41
  c.save()
  c.translate(a, b)
  c.scale(k, k)
  const fill = (color: string, path: string) => {
    c.fillStyle = p.ink(color)
    c.fill(new Path2D(path))
  }
  fill('#d9824f', 'M-92 0C-70 -44 48 -48 96 -4C52 40 -66 40 -92 0Z')
  fill('#a5552e', 'M-92 0C-66 40 52 40 96 -4C50 14 -50 16 -92 0Z')
  c.strokeStyle = p.ink('#e2b355')
  c.lineWidth = 4
  c.stroke(new Path2D('M-40 -31C-52 -10 -50 14 -38 28M10 -38C2 -12 4 16 12 32M56 -30C52 -10 54 10 58 22'))
  fill('#6b9a92', 'M-84 -4L-112 -24L-104 0L-112 22L-82 6Z')
  fill('#6b4a34', 'M-22 34L-16 50H40L46 32Z')
  c.fillStyle = '#ffd27a'
  for (let i = 0; i < 4; i++) c.fillRect(-12 + i * 13, 37, 7, 6)
  c.restore()
}

/** Pictogrammes des bulles, tracés au trait. */
function sign(c: CanvasRenderingContext2D, icon: BubbleIcon, x: number, y: number, s: number) {
  const line = (...points: number[]) => {
    c.beginPath()
    for (let i = 0; i < points.length; i += 2) c.lineTo(x + points[i]! * s, y + points[i + 1]! * s)
    c.stroke()
  }
  switch (icon) {
    case 'plus':
      line(-0.8, 0, 0.8, 0)
      return line(0, -0.8, 0, 0.8)
    case 'decision':
      line(0, -0.9, 0, 0.25)
      c.beginPath()
      c.arc(x, y + 0.8 * s, 0.17 * s, 0, Math.PI * 2)
      return c.fill()
    case 'panne':
      c.beginPath()
      c.arc(x + 0.42 * s, y - 0.42 * s, 0.46 * s, -0.2, Math.PI * 1.45)
      c.stroke()
      return line(0.1, -0.1, -0.85, 0.85)
    case 'usure':
      line(0, -0.95, 0.9, 0.7, -0.9, 0.7, 0, -0.95)
      return line(0, -0.3, 0, 0.25)
    case 'froid':
      for (let k = 0; k < 3; k++) {
        const [a, b] = [Math.cos((k * Math.PI) / 3 + Math.PI / 6), Math.sin((k * Math.PI) / 3 + Math.PI / 6)]
        line(-a, -b, a, b)
      }
      return
    case 'coffre':
      line(-0.9, -0.1, -0.9, 0.75, 0.9, 0.75, 0.9, -0.1, -0.9, -0.1, -0.65, -0.75, 0.65, -0.75, 0.9, -0.1)
      return line(0, -0.1, 0, 0.3)
  }
}
