/**
 * La ville à l'écran : où se trouve chaque chose, ce qui bouge, le doigt. Rien n'est dessiné ici : les images sont peintes
 * d'avance (`npm run ville`) et la puce graphique les pose (`painter.ts`). S'arrête quand l'écran est caché.
 */
import type { BubbleIcon, CityScene } from '../../planning/city-view'
import { randomFrom } from '../../planning/city-random'
import { Brush, litMode } from './brush'
import { jets, LAST_LOOK, models, type Look } from './buildings'
import { carLook, carSize, headingOf, HEADINGS } from './cars'
import { barrier, barrierSpots, clockHands, clockHead, clockTower, DEEP, goldLook, golds, roadLook, towerHeight } from './ground'
import { lightAt, type Light } from './light'
import { ADD, ink, LIT, Painter, RAW, WHITE } from './painter'
import { COS, type Pen, type Point } from './pen'
import { CELL, cellX, cellY, PLOT, planOf, plotAt, railY, STREET, type Plan, type Tile } from './plan'
import { CAR, coats, decorItem, decorSpots, flag, smoke, tree } from './props'
import { Caster } from './shadow'
import { spriteOf, type Sprite } from './sheets'
import { Traffic } from './traffic'

export type Hit = { kind: 'plot'; plot: number } | { kind: 'bubble'; plot: number | null; icon: BubbleIcon } | { kind: 'place' } | null

interface Item {
  depth: number
  x: number
  y: number
  /** Images posées l'une sur l'autre : la seconde à la hauteur `lift`. */
  sprites: { image: Sprite; lift: number; from?: number }[]
  /** Part de fenêtres allumées. */
  how: number
  live?: (p: Brush, t: number) => void
  hit?: Hit
  /** Place au sol et hauteur, pour l'ombre et le doigt. */
  body?: { x: number; y: number; half: number; high: number; cast?: (make: (lift?: number) => Pen) => void }
}
/** Une pièce ou une barre qui s'envole vers la réserve, en pixels de l'écran. */
interface Flyer {
  from: Point
  over: Point
  to: Point
  /** Départ, sur l'horloge de la ville. */
  at: number
  turn: number
  metal: boolean
}
interface Passer {
  from: number
  to: number
  at: number
  speed: number
  coat: number
  step: number
}

const WALKERS = 46
/** Durée du vol d'une pièce, en secondes. */
const FLIGHT = 0.75
/** Feux d'artifice d'un nouveau niveau. */
const PARTY = 7
const CARS = 26
/** Dessin des ombres : pixels par unité. Peu : elles sont floues. */
const SHADE_U = 14
/** Distance des nuages qui cachent les bouts du viaduc, et longueur du viaduc. */
const CLOUD = 12
const BRIDGE = 14
/** Sans geste pendant ce temps, la ville passe à trente images par seconde : la batterie d'abord. */
const REST = 25_000
/** Soixante images par seconde suffisent, même sur un écran qui en montre cent vingt. */
const PACE = 12
/** Finesse de l'écran, réduite si le téléphone ne suit pas. */
const FINE = [1, 0.8, 0.62]

const times = (n: number, key: (k: number) => string) => Array.from({ length: n }, (_, k) => spriteOf(key(k)))
const people = coats.map((_, n) => [0, 1].map((cross) => times(8, (k) => `passant:${n}:${k}:${cross}`)))
const cars = new Map<string, Sprite[]>()
const carImages = (key: string) => cars.get(key) ?? cars.set(key, times(HEADINGS, (h) => `auto:${key}:${h}`)).get(key)!

export class CityEngine {
  private readonly painter: Painter
  private readonly brush: Brush
  private scene!: CityScene
  private plan!: Plan
  private flats: Item[] = []
  private items: Item[] = []
  private lamps: { x: number; y: number }[] = []
  private light!: Light
  private shade: { w: number; h: number; ax: number; ay: number; u: number } | null = null
  /** Ce dont dépendent les ombres : elles ne sont refaites que si cela change. */
  private shadeOf = ''
  private traffic: Traffic | null = null
  private gates = new Map<number, number>()
  private dpr = 1
  private fine = 0
  private late = 0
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
  /** Moment où chaque bâtiment sort de terre, et ceux qui viennent d'être bâtis : ils soulèvent de la poussière. */
  private readonly born = new Map<number, number>()
  private readonly fresh = new Set<number>()
  private flyers: Flyer[] = []
  private party = 0
  private passers: Passer[] = []
  private crowd: { x: number; y: number; coat: number }[] = []
  private train = { x: 0, wait: 0, speed: 0 }
  private selected: number | null = null
  private raf = 0
  private last = 0
  private clock = 0
  private touched = 0
  /** Ville immobile : réglage d'accessibilité, ou chrono en cours. */
  still: boolean
  /** Durée des dernières images, pour mesurer la fluidité. */
  readonly timings: number[] = []

  constructor(canvas: HTMLCanvasElement, { still, onFail }: { still: boolean; onFail: () => void }) {
    this.painter = new Painter(canvas)
    this.brush = new Brush(this.painter)
    this.painter.onArrive = () => this.wake()
    this.painter.onMissing = onFail
    this.fail = onFail
    this.still = still
  }
  private readonly fail: () => void

  setScene(scene: CityScene, now = new Date()) {
    const first = !this.scene as boolean
    if (!first && scene.state === this.scene.state && scene.plots === this.scene.plots && scene.stage === this.scene.stage) {
      // Seules les bulles changent : un appui pour ramasser ne refait pas la ville.
      this.scene = scene
      return this.wake()
    }
    if (!first) {
      const before = new Map(this.scene.state.plots.map((p) => [p.n, `${p.kind}${p.level}`]))
      const same = this.scene.plots === scene.plots && scene.state.plots.some((p) => before.has(p.n))
      for (const p of scene.state.plots) if (same && before.get(p.n) !== `${p.kind}${p.level}`) {
        this.born.delete(p.n)
        this.fresh.add(p.n)
      }
      for (const n of [...this.born.keys()]) if (!scene.state.plots.some((p) => p.n === n)) this.born.delete(n)
    }
    this.scene = scene
    this.light = lightAt(now)
    const plan = planOf(scene.plots)
    const same = this.plan?.tiles.length === plan.tiles.length
    this.plan = plan
    this.lay()
    const { plots: built, decor, works } = scene.state
    const { x, y } = this.light.shadow
    const casts = JSON.stringify([scene.plots, scene.stage, built.map((p) => [p.n, p.kind, p.level]), decor, works.arbres, works.monument, Math.round(x * 20), Math.round(y * 20)])
    if (casts !== this.shadeOf) this.shade = null
    this.shadeOf = casts
    this.populate(!same)
    if (first || !same) this.train = { x: this.still ? 2 * PLOT - this.trainLength : plan.box.x0 - 14, wait: 0, speed: 0 }
    if (first || !same) this.fit(!first)
    if (first) this.enter()
    this.painter.keep(new Set([this.painter.white, ...[...this.flats, ...this.items].flatMap((i) => i.sprites.map((s) => s.image))].map((s) => s.sheet)))
    this.wake()
  }

  // Cadre

  resize(width: number, height: number, dpr: number) {
    if (width === 0 || height === 0 || (width === this.width && height === this.height && dpr === this.dpr)) return
    const first = this.width === 0
    Object.assign(this, { width, height, dpr })
    this.painter.resize(width, height, dpr * FINE[this.fine]!)
    if (first && this.scene) {
      this.fit(false)
      this.enter()
    }
    this.wake()
  }
  setInsets(top: number, bottom: number) {
    if (top === this.insets.top && bottom === this.insets.bottom) return
    const first = this.insets.bottom === 0
    this.insets = { top, bottom }
    if (this.scene) this.fit(!first)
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
  /** À l'ouverture : la vue s'approche pendant que la ville sort de terre. */
  private enter() {
    if (this.still || this.width === 0) return
    const aim = this.aim ?? { u: this.u, cx: this.cx, cy: this.cy }
    this.u = aim.u * 0.8
    this.aim = aim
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
  screen(x: number, y: number, z = 0): Point {
    return [this.width / 2 + (x - y - this.cx + this.cy) * COS * this.u, this.originY + (x + y - this.cx - this.cy) * 0.5 * this.u - z * this.u]
  }

  // Ce qu'il y a dans la ville

  private lay() {
    const { state, plots, lit, stage } = this.scene
    const { works } = state
    const [flats, items]: [Item[], Item[]] = [[], []]
    const image = (key: string, lift = 0, from?: number) => ({ image: spriteOf(key), lift, ...(from !== undefined && { from }) })
    const built = new Map(state.plots.map((p) => [p.n, p]))
    const cells = this.plan.open.length - 1
    for (let n = 0; n < cells * 4; n++) {
      const spot = plotAt(n)
      if (!spot) break
      const plot = built.get(n)
      const at = { x: spot.x, y: spot.y, depth: spot.x + spot.y + PLOT, hit: { kind: 'plot' as const, plot: n } }
      if (!plot) {
        flats.push({ ...at, how: LIT, sprites: [image(n < plots ? 'libre' : `ferme:${n % 5}`)], body: { x: 1.5, y: 1.5, half: 1.45, high: 0 } })
        continue
      }
      const model = models[plot.kind]
      const level = Math.min(LAST_LOOK, plot.level)
      const look: Look = { level, lit: lit(plot), broken: plot.wear >= 100, seed: n }
      const high = model.height(level)
      items.push({
        ...at, how: litMode(look.lit ? 1 : 0),
        sprites: [image(`${plot.kind}${plot.kind === 'immeuble' ? n % 3 : ''}:${level}`)],
        body: { x: 1.5, y: 1.5, half: 1.4, high: high * 0.72, cast: (make) => model.draw(make(), { ...look, seed: n % 3 }) },
        live: (p, t) => {
          model.live?.(p, look, t)
          if (plot.level >= 10) p.line([p.at(0.05, 2.95, 0.03), p.at(2.95, 2.95, 0.03), p.at(2.95, 0.05, 0.03)], plot.level >= 15 ? '!#ffd86b' : '#e2b355', plot.level >= 15 ? 0.13 : 0.08)
          if (look.broken) {
            smoke(p, 1.4, 1.4, Math.min(1.6, high - 1.2), t * 1.4, 1, '#3a3230', n)
            if (Math.sin(t * 9 + n) > 0.75) p.glow(1.5 + 0.3 * Math.sin(t * 31), 1.9, 1.1, 0.3, '#ffe08a', 1)
          }
        },
      })
    }

    // Place de l'horloge : la tour montre ses étages gagnés, les cadrans se posent dessus.
    const tower = spriteOf('tour')
    const top = 0.22 + towerHeight(stage)
    items.push({
      depth: 2 * PLOT, x: PLOT, y: PLOT, hit: { kind: 'place' }, how: litMode(1),
      sprites: [image('tour', 0, Math.max(0, tower.ay - top * tower.scale)), image(`fleche:${goldLook(works.monument)}`, top)],
      body: { x: 0, y: 0, half: 1.25, high: top + 1.5, cast: (make) => {
        clockTower(make(), stage, true)
        clockHead(make(top), golds[goldLook(works.monument)]!)
      } },
      live: (p) => clockHands(p, stage, new Date()),
    })
    for (const id of state.decor) {
      const spot = decorSpots[id]
      if (!spot) continue
      const [x, y] = spot
      items.push({ depth: x + y, x, y, how: litMode(1), sprites: [image(`objet:${id}`)], body: { x: 0, y: 0, half: 0.4, high: 0, cast: (make) => decorItem(make(), id) }, ...(id === 'fontaine' && { live: (p: Brush, t: number) => jets(p, 0, 0, 0.6, t) }) })
    }
    // Lampes et arbres : quelques-uns à chaque niveau, répartis sur les coins puis le long des rues.
    const along = [1.5, 4.5, 3, 0.6, 5.4]
    const edge = 2 * PLOT + 0.4
    this.lamps = []
    for (const { i, j } of this.plan.open) {
      const [x0, y0] = [cellX(i), cellY(j)]
      const spots: [number, number][] = [[edge, edge], [edge, 3], [3, edge], [edge, 0.2], [0.2, edge], [-0.4, 3]]
      for (const [a, b] of spots.slice(0, Math.max(1, Math.min(6, works.lampes)))) {
        const [x, y] = [x0 + a, y0 + b]
        this.lamps.push({ x, y })
        items.push({ depth: x + y, x, y, sprites: [image(`lampe:${works.lampes >= 7 ? 1 : 0}`)], how: litMode(1), live: (p) => {
          const { night } = this.light
          if (night < 0.2) return
          p.cone(0, 0, 0.98, 0.62, 0.5 * night)
          p.glow(0, 0, 1, 0.75, '#ffd27a', 0.8 * night)
        } })
      }
      for (let k = 0; k < Math.min(8, works.arbres); k++) {
        const v = along[Math.floor(k / 2)] ?? 2.2
        const [a, b] = k % 2 ? [v, edge] : [edge, v]
        items.push({ depth: x0 + a + y0 + b, x: x0 + a, y: y0 + b, how: LIT, sprites: [image(`arbre:${k % 2}`)], body: { x: 0, y: 0, half: 0.12, high: 0, cast: (make) => tree(make(), 0, 0, k % 2 ? 0.75 : 0.9) } })
      }
    }
    if (state.trust >= 70) for (const [x, y] of [[-0.35, 6.35], [6.35, -0.35]] as const) items.push({ depth: x + y, x, y, how: LIT, sprites: [], live: (p, t) => flag(p, 0, 0, 0.4, t + x, '#e2b355') })
    const rails = this.plan.tiles.filter((t) => t.kind === 'rail')
    if (rails.length > 0) for (const x of [Math.min(...rails.map((t) => t.x)) - CLOUD, Math.max(...rails.map((t) => t.x + t.w)) + CLOUD]) items.push({ depth: x + railY + 2, x, y: railY, how: LIT, sprites: [image('nuage')] })
    this.flats = flats
    this.items = items.sort((a, b) => a.depth - b.depth)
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
      this.passers.push({ from, to, at: Math.random(), speed: 0.45 + Math.random() * 0.35, coat: this.passers.length % coats.length, step: Math.random() })
    }
    this.passers.length = Math.min(this.passers.length, wanted)
    // Moins de voitures quand il y a peu de monde, ou que la confiance s'en va.
    if (fresh || !this.traffic) this.traffic = new Traffic(this.plan.roads)
    this.traffic.resize(Math.min(CARS, Math.round((2 + state.people / 9) * (state.trust < 35 ? 0.5 : 1)), this.plan.open.length * 3))
    const random = randomFrom('foule')
    const angry = state.trust < 35 ? Math.min(12, 3 + Math.round(state.people / 12)) : 0
    this.crowd = Array.from({ length: angry }, (_, k) => ({ x: 1.6 + random() * 2.8, y: 4.6 + random() * 1.2, coat: k % coats.length }))
  }

  // Ombres

  /** Ombres de toute la ville, peintes ensemble : deux ombres qui se croisent ne s'ajoutent pas. */
  private castShadows() {
    const { x0, y0, x1, y1 } = this.plan.box
    const across = x1 - x0 + y1 - y0
    const u = Math.min(SHADE_U, 1000 / (across * COS))
    const layer = { w: Math.ceil(across * COS * u) + 4, h: Math.ceil((across * 0.5 + 0.4) * u) + 4, ax: (y1 - x0) * COS * u + 2, ay: (0.2 - (x0 + y0) * 0.5) * u + 2, u }
    const spot = (x: number, y: number): Point => [layer.ax + (x - y) * COS * u, layer.ay + (x + y) * 0.5 * u]
    const casts: Point[][] = []
    const closes: Point[][] = []
    for (const { x, y, body } of this.items) {
      if (!body?.cast) continue
      const [sx, sy] = spot(x, y)
      body.cast((lift) => new Caster((shape) => casts.push(shape), sx, sy, u, this.light.shadow, lift))
      // Occlusion : le sol s'assombrit tout autour des murs.
      const [a, b, h] = [x + body.x, y + body.y, body.half]
      closes.push([spot(a - h, b - h), spot(a + h, b - h), spot(a + h, b + h), spot(a - h, b + h)])
    }
    this.painter.castShadows(layer.w, layer.h, casts, closes)
    this.shade = layer
  }

  // Image

  private readonly tick = (time: number) => {
    this.raf = 0
    if (document.hidden) return
    const busy = this.aim !== null || this.glide.x !== 0 || time - this.touched < 400
    const gap = time - this.last
    if (gap < (!busy && time - this.touched > REST ? 29 : PACE)) return this.again()
    this.last = time
    try {
      const start = performance.now()
      const more = this.painter.settle()
      this.step(Math.min(0.05, gap / 1000))
      this.paint()
      this.timings.push(performance.now() - start)
      if (this.timings.length > 240) this.timings.shift()
      if (!more) this.adapt(gap)
      if (!this.still || busy || more || this.waiting) this.again()
    } catch (cause) {
      console.error(cause)
      // Une image ratée ne doit jamais emporter l'écran.
      this.stop()
      this.fail()
    }
  }
  /** Beaucoup trop d'images en retard : l'écran passe à une finesse moindre. Trente images par seconde restent normales en économie d'énergie. */
  private adapt(gap: number) {
    if (gap > 400) return
    this.late = Math.max(0, this.late + (gap > 42 ? 1 : -0.5))
    if (this.late < 40 || this.fine === FINE.length - 1) return
    this.fine += 1
    this.late = 0
    this.painter.resize(this.width, this.height, this.dpr * FINE[this.fine]!)
  }
  private waiting = false
  private again() {
    this.raf = requestAnimationFrame(this.tick)
  }
  wake() {
    if (this.raf === 0 && this.scene && this.width > 0) this.again()
  }
  /** Arrête tout et rend la mémoire graphique. */
  destroy() {
    this.stop()
    this.painter.destroy()
  }
  private stop() {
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
    const { painter, brush, light, clock: t, u } = this
    if (!this.shade) this.castShadows()
    const [wx, wy] = this.screen(0, 0, -DEEP)
    painter.begin(light, { x: wx, y: wy, u, horizon: Math.min(this.height * 0.34, this.screen(this.plan.box.x0, this.plan.box.y0)[1] * 0.72), time: t, aurora: this.scene.state.decor.includes('aurore') })
    this.waiting = !painter.ready(painter.white.sheet)
    brush.u = u
    this.paintWater()
    this.paintGround()
    const moving: { depth: number; draw: () => void }[] = []
    this.addPeople(moving)
    this.addCars(moving)
    this.addGates(moving)
    this.addTrain(moving)
    moving.sort((a, b) => a.depth - b.depth)
    let m = 0
    for (const item of this.items) {
      while (m < moving.length && moving[m]!.depth < item.depth) moving[m++]!.draw()
      this.draw(item)
    }
    while (m < moving.length) moving[m++]!.draw()
    this.paintAir()
    painter.veil()
    this.paintBubbles()
    painter.end()
  }
  /** Place le repère des formes à un point de la ville. */
  private stand(x: number, y: number): Point {
    const spot = this.screen(x, y)
    ;[this.brush.ox, this.brush.oy] = spot
    return spot
  }
  /** Rien à poser : l'image est hors de l'écran. */
  private away(s: Sprite, x: number, y: number): boolean {
    const k = this.u / s.scale
    return x + (s.w - s.ax) * k < 0 || x - s.ax * k > this.width || y + (s.h - s.ay) * k < 0 || y - s.ay * k > this.height
  }
  private draw(item: Item) {
    const { painter, brush, u, clock: t } = this
    const [x, y] = this.stand(item.x, item.y)
    const first = item.sprites[0]
    if (first && this.away(first.image, x, y)) return
    // Tant que sa feuille n'est pas là, rien ne s'affiche ; puis le bâtiment sort de terre.
    if (item.sprites.some((s) => !painter.ready(s.image.sheet))) {
      this.waiting = true
      return
    }
    const plot = item.hit?.kind === 'plot' ? item.hit.plot : -1
    let rise = 1
    if (plot >= 0 && !this.still) {
      const fresh = this.fresh.has(plot)
      let start = this.born.get(plot)
      if (start === undefined) this.born.set(plot, (start = t + (fresh ? 0 : 0.05 * (plot % 7))))
      const age = (t - start) / 0.7
      if (age < 0) return
      if (age < 1) {
        // Il dépasse un peu sa taille, puis se pose.
        rise = Math.max(0.02, 1 + 2.2 * (age - 1) ** 3 + 1.2 * (age - 1) ** 2)
        if (fresh) for (let i = 0; i < 14; i++) {
          const way = (i / 14) * Math.PI * 2
          const [a, b] = brush.at(1.5 + Math.cos(way) * (1.2 + age), 1.5 + Math.sin(way) * (1.2 + age), 0.25 + age * 0.4)
          brush.puff(a, b, (0.5 + age * 0.4) * u, '#e9d9bd', 0.9 * (1 - age), i + age)
        }
      } else if (fresh) this.fresh.delete(plot)
    }
    const foot = y + 1.5 * PLOT * 0.5 * u
    for (const { image, lift, from } of item.sprites) {
      const at = y - lift * u
      if (rise < 1 || rise > 1) painter.affine(image, x, foot - (foot - at) * rise, u, 0, 0, u * rise, WHITE, item.how)
      else if (from !== undefined) painter.affine(image, x, at, u, 0, 0, u, WHITE, item.how, 0, from)
      else painter.image(image, x, at, u, WHITE, item.how)
    }
    if (rise === 1) item.live?.(brush, t)
  }

  /** Reflets : ce qui se dresse au bord de l'île, retourné le long de chaque façade, puis agité par la houle. */
  private paintWater() {
    const { painter, u } = this
    const lit = (how: number) => ((how & 0xffff) | (255 << 24)) >>> 0
    const deep = 2 * DEEP * u
    const lean = u / COS
    const shores = this.plan.tiles.filter((t) => t.edgeG || t.edgeD)
    for (const item of this.items) {
      const first = item.sprites[0]
      if (!first || !item.body || item.body.high === 0 || !painter.ready(first.image.sheet)) continue
      if (item.hit?.kind === 'plot' && this.clock - (this.born.get(item.hit.plot) ?? Infinity) < 0.7 && !this.still) continue
      const tile = shores.find((s) => item.x + 0.01 >= s.x && item.x < s.x + s.w && item.y + 0.01 >= s.y && item.y < s.y + s.d)
      if (!tile) continue
      const { image: s, from = 0 } = first
      // Coin de devant : à sa gauche la façade gauche se reflète, à sa droite l'autre.
      const reach = item.body.x + item.body.half
      const [x, y] = this.screen(item.x + reach, item.y + reach)
      const [ox, oy] = this.screen(item.x, item.y)
      const [dx, dy] = [(ox - x) / u, (oy - y) / u]
      for (const [way, l, r] of [[1, 0, s.ax], [-1, s.ax, s.w]] as const) painter.affine(s, x + dx * u, y + deep + dx * lean * way - dy * u, u, lean * way, 0, -u, WHITE, lit(item.how), l, from, r, s.h)
    }
    for (const t of shores) this.quay(t, (key, x, y, way) => painter.affine(spriteOf(key), x, y + deep, u, lean * way, 0, -u, WHITE, lit(LIT)))
    const bridge = spriteOf('viaduc')
    for (const [x, y] of this.bridges()) painter.affine(bridge, x, y + deep, u, lean, 0, -u, WHITE, lit(LIT))
  }
  private quay(t: Tile, put: (key: string, x: number, y: number, way: 1 | -1) => void) {
    if (t.edgeG) put('quai:g', ...this.screen(t.x, t.y + t.d), 1)
    if (t.edgeD) put(t.kind === 'rail' ? 'quai:rail' : 'quai:d', ...this.screen(t.x + t.w, t.y), -1)
  }
  private bridges(): Point[] {
    const rails = this.plan.tiles.filter((t) => t.kind === 'rail')
    if (rails.length === 0) return []
    const y = CELL - STREET / 2
    return [this.screen(Math.min(...rails.map((t) => t.x)) - BRIDGE, y), this.screen(Math.max(...rails.map((t) => t.x + t.w)), y)]
  }

  private paintGround() {
    const { painter, brush, u } = this
    const look = roadLook(this.scene.state.works.rues)
    const { tiles } = this.plan
    const bridge = spriteOf('viaduc')
    const [behind, before] = this.bridges()
    if (behind) painter.image(bridge, ...behind, u)
    for (const t of tiles) this.quay(t, (key, x, y) => painter.image(spriteOf(key), x, y, u))
    const corners = ({ x, y, w, d }: Tile, more: number) => [this.screen(x - more, y - more), this.screen(x + w + more, y - more), this.screen(x + w + more, y + d + more), this.screen(x - more, y + d + more)] as const
    // Sous les dalles, un fond de la même teinte : aucune fente entre deux dalles.
    const ready = painter.ready(spriteOf(`sol:place:${look}`).sheet)
    if (!ready) {
      this.waiting = true
      return
    }
    for (const t of tiles) painter.solid(corners(t, 0.012), ink('#7a6a5c'), LIT)
    for (const t of tiles) {
      const s = spriteOf(`sol:${t.kind}:${look}`)
      const [x, y] = this.screen(t.x, t.y)
      if (!this.away(s, x, y)) painter.image(s, x, y, u)
    }
    if (before) painter.image(bridge, ...before, u)
    for (const item of this.flats) this.draw(item)
    const { w, h, ax, ay, u: from } = this.shade!
    for (const t of tiles) {
      const at = ([[t.x, t.y], [t.x + t.w, t.y], [t.x + t.w, t.y + t.d], [t.x, t.y + t.d]] as const).map(([x, y]) => [(ax + (x - y) * COS * from) / w, 1 - (ay + (x + y) * 0.5 * from) / h] as const)
      painter.shade(corners(t, 0), at)
    }
    // Écume au pied du quai.
    const wave = (k: number) => 0.035 * Math.sin(k * 3.1 + this.clock * 1.6) + 0.02 * Math.sin(k * 7.3 - this.clock * 2.3)
    for (const { x, y, w: wide, d, edgeG, edgeD } of tiles) {
      if (!edgeG && !edgeD) continue
      this.stand(x, y)
      for (const [far, alpha] of [[0.02, 0.5], [0.16, 0.2]] as const) {
        const line = (long: number, spot: (k: number) => Point) => {
          const n = Math.ceil(long * 1.2)
          brush.line(Array.from({ length: n + 1 }, (_, i) => spot((long * i) / n)), '!#e9f4ec', 0.05, alpha)
        }
        if (edgeG) line(wide, (k) => brush.at(k, d + far + wave(x + k), -DEEP))
        if (edgeD) line(d, (k) => brush.at(wide + far + wave(y + k), k, -DEEP))
      }
    }
    const spot = this.selected === null ? null : plotAt(this.selected)
    if (spot) {
      this.stand(spot.x, spot.y)
      const k = 0.08 + 0.05 * Math.sin(this.clock * 4)
      const ring = [brush.at(-k, -k), brush.at(PLOT + k, -k), brush.at(PLOT + k, PLOT + k), brush.at(-k, PLOT + k), brush.at(-k, -k)]
      brush.pool(PLOT / 2, PLOT / 2, 2.6, '#ffe9a8', 0.35)
      brush.line(ring, '!#ffe9a8', 0.16)
    }
    const { night } = this.light
    if (night > 0.2) for (const { x, y } of this.lamps) {
      this.stand(x, y)
      brush.pool(0, 0, 1.5, '#ffd682', 0.62 * night)
    }
  }

  // Ce qui bouge

  private addPeople(moving: { depth: number; draw: () => void }[]) {
    const { painter, u, clock: t } = this
    const put = (coat: number, step: number, left: boolean, cross: number, x: number, y: number) => {
      const s = people[coat]![cross]![Math.floor(step * 8) % 8]!
      const [a, b] = this.screen(x, y)
      if (!this.away(s, a, b)) painter.affine(s, a, b, left ? -u : u, 0, 0, u)
    }
    for (const w of this.passers) {
      const [a, b] = [this.plan.nodes[w.from]!, this.plan.nodes[w.to]!]
      const [x, y] = [a.x + (b.x - a.x) * w.at, a.y + (b.y - a.y) * w.at]
      moving.push({ depth: x + y, draw: () => put(w.coat, w.step, b.x - b.y < a.x - a.y, 0, x, y) })
    }
    this.crowd.forEach((w, k) => moving.push({ depth: w.x + w.y, draw: () => put(w.coat, (t * 1.6 + k * 0.3) % 1, k % 2 === 0, 1, w.x, w.y) }))
  }
  private addCars(moving: { depth: number; draw: () => void }[]) {
    if (!this.traffic) return
    const { painter, brush, u, light } = this
    const heavy = this.scene.state.plots.some((p) => p.kind === 'gare' || p.kind === 'fonderie')
    const how = litMode(light.night > 0.25 ? 1 : 0)
    for (const car of this.traffic.cars) {
      const { x, y, angle } = this.traffic.place(car)
      const { kind, paint } = carLook(car.look, heavy)
      const s = carImages(`${kind}${paint}`)[headingOf(angle)]!
      moving.push({ depth: x + y, draw: () => {
        const [a, b] = this.stand(x, y)
        if (this.away(s, a, b) && light.night < 0.25) return
        const [long, wide] = carSize(kind)
        this.under(0, 0, long, wide, angle, 0.36)
        if (light.night > 0.25) brush.headlight(Math.cos(angle) * long, Math.sin(angle) * long, 1.7, 0.42, angle, 0.75 * light.night)
        painter.image(s, a, b, u, WHITE, how)
      } })
    }
  }
  /** Ombre douce sous un petit volume qui bouge, couchée du côté opposé au soleil. */
  private under(x: number, y: number, long: number, wide: number, angle: number, tall: number) {
    const { shadow } = this.light
    const [c, s] = [Math.cos(angle), Math.sin(angle)]
    const [a, b] = [(shadow.x * c + shadow.y * s) * tall, (shadow.y * c - shadow.x * s) * tall]
    this.brush.shadow(x + (shadow.x * tall) / 2, y + (shadow.y * tall) / 2, long * 1.12 + Math.abs(a) / 2, wide * 1.25 + Math.abs(b) / 2, angle, Math.min(0.75, shadow.alpha * 1.5))
  }
  private addGates(moving: { depth: number; draw: () => void }[]) {
    for (const { i, j } of this.plan.open) {
      if (j !== 0 || !this.plan.open.some((c) => c.i === i && c.j === 1)) continue
      for (const { x, y, way } of barrierSpots(cellX(i))) {
        const open = this.gates.get(x) ?? 1
        moving.push({ depth: x + y, draw: () => {
          this.stand(x, y)
          barrier(this.brush, way, open, open < 0.9 && Math.sin(this.clock * 9) > 0)
        } })
      }
    }
  }
  private addTrain(moving: { depth: number; draw: () => void }[]) {
    const { box } = this.plan
    const { painter, brush, u } = this
    const loaded = this.scene.state.plots.some((p) => p.kind === 'gare' || p.kind === 'fonderie')
    const add = (x: number, long: number, key: string, more?: () => void) => {
      // Il apparaît et disparaît derrière les nuages, au bout du viaduc.
      if (x < box.x0 - CLOUD || x + CAR > box.x1 + CLOUD) return
      moving.push({ depth: x + 0.7 + railY, draw: () => {
        const [a, b] = this.stand(x, railY)
        const s = spriteOf(key)
        if (this.away(s, a, b)) return
        this.under(long / 2, 0, long / 2, 0.28, 0, 0.7)
        painter.image(s, a, b, u, WHITE, litMode(1))
        more?.()
      } })
    }
    for (let k = 0; k < this.wagons; k++) add(this.train.x + k * CAR, 1.28, `wagon:${k}:${loaded && k % 3 === 2 ? 1 : 0}`)
    add(this.train.x + this.wagons * CAR, 1.4, 'loco', () => {
      smoke(brush, 1.08, 0, 0.95, this.clock * (this.train.wait > 0 ? 1 : 2.2), 0.6)
      if (this.light.night > 0.25) brush.headlight(1.3, 0, 2.6, 0.5, 0, 0.8 * this.light.night)
    })
  }

  private paintAir() {
    const { brush, painter, u, clock: t } = this
    const { decor } = this.scene.state
    const { x0, x1 } = this.plan.box
    if (decor.includes('oiseaux')) for (let k = 0; k < 5; k++) {
      const turn = t * 0.28 + k * 0.16
      this.stand(3 + Math.cos(turn) * (6 + k * 0.3), 3 + Math.sin(turn) * (6 + k * 0.3))
      const [a, b] = brush.at(0, 0, 6.5 + Math.sin(t + k) * 0.3)
      const flap = Math.sin(t * 9 + k * 2) * 0.12
      brush.line([[a - 0.2 * u, b - flap * u], [a, b], [a + 0.2 * u, b - flap * u]], '#f5d487', 0.06)
    }
    if (decor.includes('dirigeable')) {
      const x = ((t * 0.55 + 10) % (x1 - x0 + 24)) - (x1 - x0 + 24) / 2
      this.stand(3 + x * 0.7, 3 - x * 0.7)
      brush.stamp('dirigeable', 0, 0, 9 + Math.sin(t * 0.5) * 0.25, litMode(1))
    }
    if ((decor.includes('feux') && this.light.night > 0.35) || t < this.party) for (let k = 0; k < 2; k++) {
      const age = (t * 0.32 + k * 0.5) % 1
      const random = randomFrom(`feu:${Math.floor(t * 0.32 + k * 0.5)}:${k}`)
      this.stand(1 + random() * 4, 1 + random() * 4)
      const color = ['#ffcf70', '#ff9d70', '#9fe0d0', '#f2a0b8'][Math.floor(random() * 4)]!
      const z = 9 + random() * 2
      if (age < 0.3) {
        brush.glow(0, 0, (age / 0.3) * z, 0.35, color, 1)
        continue
      }
      const spread = 1 - (1 - (age - 0.3) / 0.7) ** 3
      const [a, b] = brush.at(0, 0, z)
      brush.shine(a, b, 3 * u, color, 0.5 * (1 - spread) ** 2)
      for (let i = 0; i < 40; i++) {
        const way = (i / 40) * Math.PI * 2
        const r = [1.8, 1.2, 0.6][i % 3]! * spread * u
        brush.shine(a + Math.cos(way) * r, b + Math.sin(way) * r + spread * spread * 0.5 * u, 0.2 * u, color, (1 - spread * spread) * (0.75 + 0.25 * Math.sin(t * 25 + i * 2)))
      }
    }
    // Poussières le jour, lucioles la nuit ; elles suivent un peu la ville quand elle glisse.
    const { width, height, light } = this
    const [wx, wy] = this.screen(0, 0)
    const firefly = light.night > 0.6
    for (let i = 0; i < (firefly ? 30 : 44); i++) {
      const depth = 0.25 + ((i * 0.414) % 1) * 0.6
      const wrap = (v: number, n: number) => ((v % n) + n) % n
      const x = wrap(((i * 0.618) % 1) * width + t * (3 + depth * 7) + wx * depth * 0.5 + 14 * Math.sin(t * 0.4 + i), width)
      const y = wrap(((i * 0.7548) % 1) * height - t * (2 + depth * 5) + wy * depth * 0.5 + 10 * Math.cos(t * 0.33 + i * 2), height)
      const glint = 0.5 + 0.5 * Math.sin(t * (0.8 + depth) + i * 3.1)
      brush.shine(x, y, (0.6 + depth * 1.5) * (firefly ? 5 : 4), firefly ? '#ffd98a' : light.sky.glow, (firefly ? 0.9 : 0.6) * glint)
    }
    if (decor.includes('neige')) for (let i = 0; i < 70; i++) {
      const fall = (i * 0.137 + t * (0.03 + (i % 5) * 0.008)) % 1
      painter.image(spriteOf('rond'), ((i * 0.618) % 1) * width + Math.sin(t * 0.7 + i) * 14, fall * height, 1 + (i % 3) * 0.6, ink('#ffffff', 0.7), RAW)
    }
  }

  // Bulles, récolte et appuis

  /** Les pièces jaillissent du bâtiment et filent vers la réserve. Rend l'endroit de l'écran d'où elles partent. */
  burst(plot: number, { coins, metal }: { coins: number; metal: number }, to: { coins: Point; metal: Point }): Point | null {
    const from = this.bubbleSpot(plot)
    if (!from) return null
    if (!this.still) for (const [n, isMetal] of [[coins, false], [metal * 12, true]] as const) {
      const count = n < 1 ? 0 : Math.min(12, 3 + Math.floor(Math.log2(1 + n / 12)))
      for (let i = 0; i < count; i++) {
        const way = (i / count) * Math.PI * 2 + Math.random()
        const far = 26 + Math.random() * 30
        this.flyers.push({ from, over: [from[0] + Math.cos(way) * far, from[1] + Math.sin(way) * far * 0.7 - 22], to: isMetal ? to.metal : to.coins, at: this.clock + i * 0.025, turn: Math.random() * 6, metal: isMetal })
      }
    }
    this.touch()
    return from
  }
  celebrate() {
    this.party = this.clock + PARTY
    this.touch()
  }
  private paintFlyers() {
    const { painter, clock: t } = this
    this.flyers = this.flyers.filter((f) => t - f.at < FLIGHT)
    for (const f of this.flyers) {
      const k = (t - f.at) / FLIGHT
      if (k < 0) continue
      // Elle s'écarte, ralentit, puis file de plus en plus vite.
      const e = k < 0.35 ? 0 : ((k - 0.35) / 0.65) ** 2
      const out = 1 - (1 - Math.min(1, k / 0.35)) ** 2
      const [x, y] = [0, 1].map((n) => (f.from[n]! + (f.over[n]! - f.from[n]!) * out) * (1 - e) + f.to[n]! * e) as [number, number]
      const r = 7.5 * (1 - 0.3 * e)
      if (f.metal) this.ingot(x, y, r * 1.1)
      else this.coin(x, y, r, Math.cos(f.turn + k * 14))
      if (e > 0.1) painter.image(spriteOf('halo'), x, y, r * 2.2, ink(f.metal ? '#9fd8e0' : '#ffcf70', 0.35), ADD)
    }
  }
  /** Pièce vue de face, ou de côté si `wide` s'approche de zéro. */
  private coin(x: number, y: number, r: number, wide = 1) {
    const w = Math.max(0.18, Math.abs(wide)) * r
    const disc = (dx: number, k: number, color: string) => this.painter.affine(spriteOf('rond'), x + dx, y, w * k, 0, 0, r * k, ink(color), RAW)
    disc(r * 0.12, 1, '#a8661c')
    disc(0, 1, '#f0b03a')
    disc(0, 0.76, '#ffdc74')
    disc(0, 0.34, '#e9a32f')
  }
  private ingot(x: number, y: number, r: number) {
    const face = (color: string, ...p: number[]) => this.painter.solid([0, 2, 4, 6].map((i) => [x + p[i]! * r, y + p[i + 1]! * r]), ink(color), RAW)
    face('#5d8894', -1, 0.7, 1, 0.7, 0.72, -0.15, -0.72, -0.15)
    face('#cfe6ea', -0.72, -0.15, 0.72, -0.15, 0.5, -0.62, -0.5, -0.62)
    face('#8fb8c2', -0.78, 0.55, 0.78, 0.55, 0.6, 0.02, -0.6, 0.02)
  }

  /** Au-dessus de ce bâtiment, à l'écran. */
  private bubbleSpot(n: number): Point | null {
    const [spot, plot] = [plotAt(n), this.scene?.state.plots.find((p) => p.n === n)]
    if (!spot || !plot || this.width === 0) return null
    return this.screen(spot.x + PLOT / 2, spot.y + PLOT / 2, Math.min(models[plot.kind].height(Math.min(LAST_LOOK, plot.level)) - 0.4, 6))
  }
  private bubbleSpots() {
    const { bubbles, state, stage } = this.scene
    const byPlot = new Map(state.plots.map((p) => [p.n, p]))
    const seen = new Map<number | null, number>()
    return bubbles.map((b) => {
      const spot = b.plot === null ? { x: PLOT, y: PLOT, z: towerHeight(stage) + 4.7 } : { ...plotAt(b.plot)!, z: 0 }
      const plot = b.plot === null ? undefined : byPlot.get(b.plot)
      const z = b.plot === null ? spot.z : plot ? Math.min(models[plot.kind].height(Math.min(LAST_LOOK, plot.level)) - 0.4, 6) : 0.3
      const [x, y] = b.plot === null ? this.screen(spot.x, spot.y, z) : this.screen(spot.x + PLOT / 2, spot.y + PLOT / 2, z)
      const rank = seen.get(b.plot) ?? 0
      seen.set(b.plot, rank + 1)
      const r = Math.max(9, Math.min(17, this.u * 0.75))
      return { ...b, x: x + rank * r * 2.2, y: y - r + (this.still ? 0 : Math.sin(this.clock * 2.4 + (b.plot ?? 0)) * 2), r }
    })
  }
  private paintBubbles() {
    const { painter, clock: t } = this
    for (const { x, y, r, icon, gold, plot } of this.bubbleSpots()) {
      if (icon !== 'pieces' && icon !== 'metal') {
        painter.image(spriteOf(`bulle:${icon}`), x, y, r, WHITE, RAW)
        continue
      }
      const big = r * 1.12
      if (gold) painter.image(spriteOf('halo'), x, y, big * (2.5 + (this.still ? 0 : 0.35 * Math.sin(t * 4 + (plot ?? 0)))), ink('#ffc94d', 0.8), ADD)
      const back = ink(gold ? '#ffc94d' : '#fff6e2')
      painter.solid([[x - big * 0.42, y + big * 0.8], [x + big * 0.42, y + big * 0.8], [x, y + big * 1.45], [x, y + big * 1.45]], back, RAW)
      painter.image(spriteOf('rond'), x, y, big, back, RAW)
      if (gold) painter.image(spriteOf('rond'), x, y, big * 0.84, ink('#fff6e2'), RAW)
      if (icon === 'metal') this.ingot(x, y, big * 0.62)
      else this.coin(x, y, big * 0.66, this.still ? 1 : Math.cos(Math.max(0, Math.sin(t * 0.9 + (plot ?? 0) * 1.7) - 0.86) * 22))
    }
    this.paintFlyers()
  }

  /** Ce qui est sous le doigt : le terrain au sol, ou le volume du bâtiment qui s'y dresse. */
  hit(x: number, y: number): Hit {
    if (!this.scene || this.width === 0) return null
    for (const b of this.bubbleSpots().reverse()) if (Math.hypot(b.x - x, b.y - y) < Math.max(22, b.r * 1.3)) return b.icon === 'plus' ? { kind: 'plot', plot: b.plot! } : { kind: 'bubble', plot: b.plot, icon: b.icon }
    const solid = [...this.items].reverse().find((i) => i.hit && i.body && this.over(i, x, y))
    return (solid ?? this.flats.find((i) => i.body && this.over(i, x, y)))?.hit ?? null
  }
  private over({ x: ix, y: iy, body }: Item, x: number, y: number): boolean {
    const { x: bx, y: by, half, high } = body!
    const [sx, sy] = this.screen(ix + bx, iy + by)
    const across = Math.abs(x - sx) / (half * 2 * COS * this.u)
    if (across > 1) return false
    // Losange de la base, étiré vers le haut.
    const rim = (1 - across) * half * this.u
    return y <= sy + rim && y >= sy - rim - high * this.u
  }
}
