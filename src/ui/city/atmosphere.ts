/** Ce qui entoure la ville : ciel selon l'heure, eau et reflets, rayons dans l'air, poussières, étalonnage final. */
import type { Light } from './light'
import { COS } from './pen'
import { fbm } from './surfaces'

export interface View {
  width: number
  height: number
  dpr: number
  /** Pixels par unité, et place du point (0, 0) de l'eau à l'écran. */
  u: number
  x: number
  y: number
  /** Ligne d'horizon, en pixels. Négative : le ciel est hors de l'écran. */
  horizon: number
  /** 2 : tout. 1 : sans grain ni seconde houle. 0 : l'essentiel. */
  quality: number
  t: number
}
export interface Reflection {
  canvas: HTMLCanvasElement
  /** Coin haut gauche à l'écran, et taille d'un pixel du dessin. */
  x: number
  y: number
  k: number
}

const TAU = Math.PI * 2
const SKY = { w: 512, h: 160 }
let vapour: Float32Array | null = null
/** Densité des nuages : du bruit, tordu par un autre bruit. */
function density(): Float32Array {
  if (vapour) return vapour
  vapour = new Float32Array(SKY.w * SKY.h)
  for (let j = 0; j < SKY.h; j++) for (let i = 0; i < SKY.w; i++) {
    const [u, v] = [i / SKY.w, j / SKY.h]
    const bend = fbm(u, v, 5, 3, 7, 3) - 0.5
    vapour[j * SKY.w + i] = fbm(u + bend * 0.1, v + bend * 0.16, 6, 5, 17, 5)
  }
  return vapour
}
const parse = (color: string) => [1, 3, 5].map((k) => parseInt(color.slice(k, k + 2), 16)) as [number, number, number]
const canvasOf = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h })

export class Atmosphere {
  private light!: Light
  private clouds = canvasOf(SKY.w, SKY.h)
  private readonly swell: HTMLCanvasElement
  private readonly grain: HTMLCanvasElement
  private vignette = canvasOf(48, 96)
  /** Un rayon : flou sur les côtés, qui s'éteint en descendant. */
  private readonly shaft = canvasOf(48, 96)
  private readonly mote = canvasOf(24, 24)
  private patterns = new Map<HTMLCanvasElement, CanvasPattern | null>()

  constructor() {
    this.swell = canvasOf(256, 256)
    const s = this.swell.getContext('2d')!
    const image = s.createImageData(256, 256)
    for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
      // Crêtes fines : là où le bruit passe par son milieu.
      const crest = 1 - Math.abs(fbm(i / 256, j / 256, 9, 9, 5, 4) - 0.5) * 11
      // Interrompues par un bruit plus large : une vague ne fait pas le tour de l'écran.
      const patch = Math.min(1, Math.max(0, (fbm(i / 256, j / 256, 5, 5, 29, 3) - 0.46) * 7))
      const n = (j * 256 + i) * 4
      image.data.set([255, 255, 255, (Math.max(0, crest) ** 2 * 150 + 22) * patch], n)
    }
    s.putImageData(image, 0, 0)
    this.grain = canvasOf(128, 128)
    const g = this.grain.getContext('2d')!
    const speck = g.createImageData(128, 128)
    for (let n = 0; n < 128 * 128; n++) speck.data.set(Math.random() < 0.5 ? [0, 0, 0, Math.random() * 11] : [255, 255, 255, Math.random() * 8], n * 4)
    g.putImageData(speck, 0, 0)
  }

  relight(light: Light) {
    this.light = light
    const field = density()
    const c = this.clouds.getContext('2d')!
    const image = c.createImageData(SKY.w, SKY.h)
    const [bright, shade, haze] = [parse(light.sky.glow), parse(light.sky.mid), parse(light.sky.low)]
    // Chaque nuage est éclairé du côté du soleil : on compare sa densité à celle d'à côté.
    const [dx, dy] = [Math.round(light.orb.x * 9), light.orb.y > 0.5 ? -7 : 4]
    for (let j = 0; j < SKY.h; j++) {
      const v = j / SKY.h
      const veil = Math.min(1, v * 5) * Math.min(1, (1 - v) * 7)
      for (let i = 0; i < SKY.w; i++) {
        const d = field[j * SKY.w + i]!
        const beside = field[Math.min(SKY.h - 1, Math.max(0, j + dy)) * SKY.w + ((i + dx + SKY.w) % SKY.w)]!
        const lit = Math.min(1, Math.max(0, 0.5 + (d - beside) * 6))
        const thick = Math.min(1, Math.max(0, (d - 0.47) / 0.2))
        const n = (j * SKY.w + i) * 4
        for (let k = 0; k < 3; k++) image.data[n + k] = (shade[k]! * 0.75 + haze[k]! * 0.25) * (1 - lit) + bright[k]! * lit
        image.data[n + 3] = 235 * thick * thick * (3 - 2 * thick) * veil * (0.9 - 0.45 * light.night)
      }
    }
    c.putImageData(image, 0, 0)
    const b = this.shaft.getContext('2d')!
    const ray = b.createImageData(48, 96)
    for (let j = 0; j < 96; j++) for (let i = 0; i < 48; i++) {
      const side = Math.cos(((i + 0.5) / 48 - 0.5) * Math.PI) ** 2
      ray.data.set([...bright, 255 * side * (1 - j / 96) ** 1.3], (j * 48 + i) * 4)
    }
    b.putImageData(ray, 0, 0)
    const m = this.mote.getContext('2d')!
    const spark = light.night > 0.6 ? '#ffd98a' : light.sky.glow
    const soft = m.createRadialGradient(12, 12, 0, 12, 12, 12)
    soft.addColorStop(0, spark)
    soft.addColorStop(0.22, `${spark}c0`)
    soft.addColorStop(0.35, `${spark}30`)
    soft.addColorStop(1, `${spark}00`)
    m.clearRect(0, 0, 24, 24)
    m.fillStyle = soft
    m.fillRect(0, 0, 24, 24)
    const { width: w, height: h } = this.vignette
    const e = this.vignette.getContext('2d')!
    e.clearRect(0, 0, w, h)
    const g = e.createRadialGradient(w / 2, h * 0.5, w * 0.35, w / 2, h * 0.5, h * 0.62)
    g.addColorStop(0, 'rgb(8 18 26 / 0)')
    g.addColorStop(1, `rgb(8 16 26 / ${0.24 + 0.16 * light.night})`)
    e.fillStyle = g
    e.fillRect(0, 0, w, h)
  }

  private pattern(c: CanvasRenderingContext2D, canvas: HTMLCanvasElement) {
    let p = this.patterns.get(canvas)
    if (p === undefined) this.patterns.set(canvas, (p = c.createPattern(canvas, 'repeat')))
    return p
  }

  back(c: CanvasRenderingContext2D, view: View, reflection: Reflection | null) {
    const { width, height, horizon, t, u, quality } = view
    const { sky, orb, night } = this.light
    const far = Math.max(0, horizon)
    // Soleil ou lune : la même place sert au disque, à son halo et à son reflet.
    const [ox, oy] = [width * (0.5 + orb.x * 0.4), horizon * (0.92 - 0.72 * orb.y)]
    if (horizon > 0) {
      const g = c.createLinearGradient(0, 0, 0, horizon)
      g.addColorStop(0, sky.top)
      g.addColorStop(0.55, sky.mid)
      g.addColorStop(1, sky.low)
      c.fillStyle = g
      c.fillRect(0, 0, width, horizon + 1)
      if (night > 0.35) {
        c.fillStyle = '#f3ecd8'
        for (let i = 0; i < 46; i++) {
          c.globalAlpha = (night - 0.35) * (0.4 + 0.6 * Math.abs(Math.sin(t * 0.5 + i * 1.7)))
          c.fillRect(((i * 0.7548777) % 1) * width, ((i * 0.5698403) % 1) * horizon * 0.85, 1 + (i % 3) * 0.5, 1 + (i % 3) * 0.5)
        }
        c.globalAlpha = 1
      }
      const halo = c.createRadialGradient(ox, oy, 0, ox, oy, Math.max(90, width * 0.42))
      halo.addColorStop(0, `${sky.glow}d0`)
      halo.addColorStop(0.12, `${sky.glow}60`)
      halo.addColorStop(1, `${sky.glow}00`)
      c.fillStyle = halo
      c.fillRect(0, 0, width, horizon + 1)
      c.fillStyle = orb.moon ? '#f2ecda' : orb.y < 0.25 ? '#ffc65a' : '#fffaf0'
      c.beginPath()
      c.arc(ox, oy, orb.moon ? 11 : 14, 0, TAU)
      c.fill()
      const wide = Math.max(width * 1.6, 620)
      const x = -((t * 2.2) % wide)
      for (const from of [x, x + wide]) c.drawImage(this.clouds, from, -horizon * 0.1, wide, horizon * 1.12)
    }
    const sea = c.createLinearGradient(0, far, 0, Math.max(far + 1, height))
    sea.addColorStop(0, horizon > 0 ? sky.low : sky.water)
    sea.addColorStop(0.1, horizon > 0 ? sky.mid : sky.water)
    sea.addColorStop(0.34, sky.water)
    sea.addColorStop(1, sky.deep)
    c.fillStyle = sea
    c.fillRect(0, far, width, height - far)

    if (reflection) this.mirror(c, view, reflection)
    // Houle : le même motif, deux fois, qui glisse en sens contraires.
    const swell = this.pattern(c, this.swell)
    if (swell) for (const [size, vx, vy, strength] of ([[11, 0.12, 0.05, 0.24], [6.3, -0.09, 0.07, 0.15]] as const).slice(0, quality > 0 ? 2 : 1)) {
      const k = (size * u) / 256
      const [a, b] = [view.x + (t * vx - t * vy) * COS * u, view.y + (t * vx + t * vy) * 0.5 * u]
      swell.setTransform(new DOMMatrix([COS * k, 0.5 * k, -COS * k, 0.5 * k, a, b]))
      c.globalAlpha = strength * (1 - 0.55 * night) * Math.min(1, u / 14)
      c.fillStyle = swell
      c.fillRect(0, far, width, height - far)
    }
    // Éclats du soleil sur l'eau.
    c.fillStyle = sky.glow
    for (let i = 0; i < 44; i++) {
      const down = ((i * 0.618) % 1) ** 1.4
      const y = far + 4 + down * (height - far) * 0.8
      const spread = 12 + down * width * 0.24
      const wink = Math.sin(t * (1.1 + (i % 5) * 0.3) + i * 2.3)
      if (wink < 0) continue
      c.globalAlpha = wink * (0.55 - 0.4 * down) * (horizon > 0 ? 1 : 0.4)
      c.fillRect(ox + (((i * 0.7548) % 1) - 0.5) * 2 * spread - 5, y, 5 + (i % 4) * 3, 1.2)
    }
    c.globalAlpha = 1
    if (horizon > 0) {
      // Brume à l'horizon.
      const mist = c.createLinearGradient(0, horizon - 26, 0, horizon + 60)
      mist.addColorStop(0, `${sky.low}00`)
      mist.addColorStop(0.32, `${sky.low}c0`)
      mist.addColorStop(1, `${sky.low}00`)
      c.fillStyle = mist
      c.fillRect(0, horizon - 26, width, 86)
    }
  }

  /** Reflet dans l'eau, découpé en lames que la houle décale. */
  private mirror(c: CanvasRenderingContext2D, { height, width, t, u, quality }: View, { canvas, x, y, k }: Reflection) {
    c.globalAlpha = 0.62
    const slice = quality > 0 ? 4 : 9
    const [from, to] = [Math.max(0, y), Math.min(height, y + canvas.height * k)]
    // Seule la largeur visible est recopiée.
    const [left, right] = [Math.max(0, -x / k - 6), Math.min(canvas.width, (width - x) / k + 6)]
    if (right > left) for (let at = from; at < to; at += slice) {
      const row = (at - y) / k
      const high = Math.min(slice / k, canvas.height - row)
      if (high <= 0.05) break
      const push = (Math.sin(at * 0.19 + t * 1.9) + 0.6 * Math.sin(at * 0.067 - t * 1.1)) * Math.min(4, u * 0.07)
      c.drawImage(canvas, left, row, right - left, high, x + left * k + push, at, (right - left) * k, high * k + 0.4)
    }
    c.globalAlpha = 1
  }

  front(c: CanvasRenderingContext2D, { width, height, t, quality, x, y, dpr }: View) {
    const { orb, beams, night } = this.light
    c.globalCompositeOperation = 'lighter'
    // Rayons : ils tombent du côté du soleil et respirent lentement.
    for (let k = 0; k < 5; k++) {
      const drift = ((k * 0.23 + t * 0.004 * (1 + (k % 2))) % 1.3) - 0.15
      const wide = width * (0.22 + 0.12 * (k % 3))
      c.save()
      c.translate(drift * width + orb.x * width * 0.4, -20)
      c.transform(1, 0, -orb.x * 0.62, 1, 0, 0)
      c.globalAlpha = beams * (0.13 + 0.07 * Math.sin(t * 0.23 + k * 1.9))
      c.drawImage(this.shaft, -wide / 2, 0, wide, height)
      c.restore()
    }
    // Poussières le jour, lucioles la nuit ; elles suivent un peu la ville quand elle glisse.
    const count = quality === 0 ? 14 : night > 0.6 ? 26 : 44
    for (let i = 0; i < count; i++) {
      const depth = 0.25 + ((i * 0.414) % 1) * 0.6
      const wrap = (v: number, n: number) => ((v % n) + n) % n
      const px = wrap(((i * 0.618) % 1) * width + t * (3 + depth * 7) + x * depth * 0.5 + 14 * Math.sin(t * 0.4 + i), width)
      const py = wrap(((i * 0.7548) % 1) * height - t * (2 + depth * 5) + y * depth * 0.5 + 10 * Math.cos(t * 0.33 + i * 2), height)
      const glint = 0.5 + 0.5 * Math.sin(t * (0.8 + depth) + i * 3.1)
      const r = (0.5 + depth * 1.3) * 4
      c.globalAlpha = 0.75 * glint
      c.drawImage(this.mote, px - r, py - r, r * 2, r * 2)
    }
    c.globalAlpha = 1
    c.globalCompositeOperation = 'source-over'
    c.drawImage(this.vignette, 0, 0, width, height)
    const grain = quality > 1 ? this.pattern(c, this.grain) : null
    if (grain) {
      const jump = Math.floor(t * 12)
      grain.setTransform(new DOMMatrix([1 / dpr, 0, 0, 1 / dpr, (jump * 37) % 64, (jump * 53) % 64]))
      c.fillStyle = grain
      c.fillRect(0, 0, width, height)
    }
  }
}
