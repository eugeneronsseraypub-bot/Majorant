/**
 * Crayon en biais (projection isométrique) sur un canevas. Une unité du monde vaut `u` pixels.
 * Une couleur qui commence par « ! » éclaire : l'heure ne l'assombrit pas.
 * Avec un `kit`, il pose aussi matières, arêtes, occlusion et reflets. Il ne sert qu'à peindre les feuilles d'images,
 * sur l'ordinateur : le téléphone ne fait que les poser.
 */
import type { Face, Light } from './light'
import { glazing, materials, windowDark, windowLit } from './palette'
import type { Surfaces } from './surfaces'

export type Point = [number, number]
export interface Kit {
  light: Light
  surfaces: Surfaces
}
type Axis = readonly [number, number]
export type Tone = (color: string, face?: Face) => string
export interface Faces {
  /** Façade gauche, façade droite, dessus. */
  g: string
  d: string
  t?: string | null
}
export interface Block {
  x: number
  y: number
  z: number
  w: number
  d: number
  h: number
}
export type Side = 'g' | 'd'
export interface Roof {
  gable: string
  back: string
  front: string
  edge: string
}

export const COS = 0.866
export const RX = 1.2247
export const RY = 0.7071
const TAU = Math.PI * 2

/** Axes de chaque face à l'écran, pour une unité. */
const axes: Record<Face, readonly [Axis, Axis]> = { g: [[COS, 0.5], [0, -1]], d: [[COS, -0.5], [0, -1]], t: [[COS, 0.5], [-COS, 0.5]] }
const upright: readonly [Axis, Axis] = [[1, 0], [0, -1]]

export class Pen {
  /** Surfaces qui éclairent, relevées pour leur halo. */
  readonly lamps: { points: Point[]; color: string }[] = []
  constructor(
    readonly c: CanvasRenderingContext2D,
    readonly ox: number,
    readonly oy: number,
    readonly u: number,
    protected readonly tone: Tone = (x) => x,
    readonly kit?: Kit,
  ) {
    c.lineCap = 'round'
    c.lineJoin = 'round'
  }

  at(x: number, y: number, z = 0): Point {
    return [this.ox + (x - y) * COS * this.u, this.oy + (x + y) * 0.5 * this.u - z * this.u]
  }
  ink(color: string, face?: Face): string {
    return color.startsWith('!') ? color.slice(1) : this.tone(color, face)
  }
  /** Matière d'une couleur, orientée comme sa face. */
  private cloth(color: string, face: Face, [a, b]: readonly [Axis, Axis] = axes[face]): CanvasPattern | null {
    const { kit, u } = this
    const material = kit && materials.get(color)
    return material ? kit.surfaces.fill(this.c, material, face, u, [this.ox, this.oy], [a[0] * u, a[1] * u], [b[0] * u, b[1] * u]) : null
  }
  /** Reflet du ciel sur une vitre : clair en haut, avec une traînée de lumière en biais. */
  private sheen(points: Point[], strength: number) {
    const { c, kit } = this
    const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])]
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const g = c.createLinearGradient(x0, y0, x0 + (x1 - x0) * 0.6, y1)
    const { low, top } = kit!.light.sky
    g.addColorStop(0, `${low}cc`)
    g.addColorStop(0.32, `${top}40`)
    g.addColorStop(0.46, `${low}aa`)
    g.addColorStop(0.56, `${top}30`)
    g.addColorStop(1, `${top}10`)
    c.globalAlpha = strength
    c.fillStyle = g
    c.fill()
  }
  /** Occlusion : le bas d'un mur s'assombrit là où la lumière du ciel n'arrive plus. */
  private fade(b: Block, side: Side, from: number, to: number, strength: number) {
    const { c, u } = this
    const m = this.wall(b, side)
    const points = [m(0, from), m(1, from), m(1, to), m(0, to)]
    const [x, y] = points[0]!
    const long = (to - from) * COS * u
    const g = c.createLinearGradient(x, y, x + (side === 'g' ? 0.5 : -0.5) * long, y - COS * long)
    g.addColorStop(0, `rgb(14 9 18 / ${strength})`)
    g.addColorStop(1, 'rgb(14 9 18 / 0)')
    this.path(points, true)
    c.fillStyle = g
    c.fill()
  }
  /** Volume plein que l'ombre doit connaître, quand il est peint autrement qu'avec les formes d'ici. */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  mass(_x: number, _y: number, _z: number, _r: number) {}
  private path(points: Point[], close: boolean) {
    this.c.beginPath()
    points.forEach(([x, y], i) => (i === 0 ? this.c.moveTo(x, y) : this.c.lineTo(x, y)))
    if (close) this.c.closePath()
  }
  poly(points: Point[], color: string, alpha = 1, face?: Face, along?: readonly [Axis, Axis]) {
    const clear = this.kit !== undefined && glazing.has(color)
    this.path(points, true)
    this.c.globalAlpha = clear ? alpha * 0.6 : alpha
    this.c.fillStyle = this.ink(color, face)
    this.c.fill()
    if (alpha === 1 && !clear) {
      // Un trait de la même couleur ferme les fentes entre deux faces voisines.
      this.c.strokeStyle = this.c.fillStyle
      this.c.lineWidth = 0.6
      this.c.stroke()
    }
    if (this.kit && alpha > 0.5) {
      if (clear) this.sheen(points, 0.75)
      else if (color === windowDark) this.sheen(points, 0.4)
      else if (color.startsWith('!')) {
        this.lamps.push({ points, color: color.slice(1) })
        // En plein jour, une vitre éclairée reflète d'abord le ciel.
        const day = 1 - this.kit.light.night
        if (color === windowLit && day > 0.1) this.sheen(points, 0.62 * day)
      }
      else {
        const cloth = this.cloth(color, face ?? 't', along)
        if (cloth) {
          this.c.fillStyle = cloth
          this.c.fill()
        }
      }
    }
    this.c.globalAlpha = 1
  }
  /** `width` en unités du monde. */
  line(points: Point[], color: string, width: number, alpha = 1) {
    this.path(points, false)
    this.c.globalAlpha = alpha
    this.c.strokeStyle = this.ink(color)
    this.c.lineWidth = Math.max(0.7, width * this.u)
    this.c.stroke()
    this.c.globalAlpha = 1
  }

  floor(x: number, y: number, w: number, d: number, color: string, z = 0, alpha = 1) {
    this.poly([this.at(x, y, z), this.at(x + w, y, z), this.at(x + w, y + d, z), this.at(x, y + d, z)], color, alpha, 't')
  }
  box(b: Block, f: Faces) {
    const { x, y, z, w, d, h } = b
    this.poly([this.at(x, y + d, z), this.at(x + w, y + d, z), this.at(x + w, y + d, z + h), this.at(x, y + d, z + h)], f.g, 1, 'g')
    this.poly([this.at(x + w, y + d, z), this.at(x + w, y, z), this.at(x + w, y, z + h), this.at(x + w, y + d, z + h)], f.d, 1, 'd')
    if (f.t) this.floor(x, y, w, d, f.t, z + h)
    if (!this.kit || h < 0.05 || glazing.has(f.g)) return
    const reach = Math.min(h, z < 0.3 ? 0.7 : 0.3)
    for (const side of ['g', 'd'] as const) this.fade(b, side, 0, reach, z < 0.3 ? 0.42 : 0.26)
    // Arêtes usées : elles prennent la lumière.
    if (Math.min(w, d) < 0.16) return
    const [left, near, right] = [this.at(x, y + d, z + h), this.at(x + w, y + d, z + h), this.at(x + w, y, z + h)]
    this.line([left, near, right], '!#fff1d6', 0.022, 0.38 - 0.2 * this.kit.light.night)
    this.line([near, this.at(x + w, y + d, z)], '!#fff1d6', 0.022, 0.2 - 0.1 * this.kit.light.night)
  }
  /** Point d'une façade : `a` de 0 à 1 de gauche à droite, `v` la hauteur. */
  wall({ x, y, z, w, d }: Block, side: Side): (a: number, v: number) => Point {
    return side === 'g' ? (a, v) => this.at(x + a * w, y + d, z + v) : (a, v) => this.at(x + w, y + d - a * d, z + v)
  }
  rect(b: Block, side: Side, a0: number, v0: number, a1: number, v1: number, color: string, alpha = 1) {
    const m = this.wall(b, side)
    this.poly([m(a0, v0), m(a1, v0), m(a1, v1), m(a0, v1)], color, alpha, side)
  }
  /** Fenêtres ou portes en arc, réparties sur la façade. */
  arches(b: Block, side: Side, n: number, v0: number, h: number, color: string | (() => string), margin = 0.08) {
    const m = this.wall(b, side)
    const long = side === 'g' ? b.w : b.d
    const step = (1 - 2 * margin) / n
    for (let i = 0; i < n; i++) {
      const a0 = margin + i * step + step * 0.14
      const a1 = margin + (i + 1) * step - step * 0.14
      const r = (a1 - a0) / 2
      const points = [m(a0, v0)]
      for (let k = 0; k <= 8; k++) {
        const t = Math.PI - (Math.PI * k) / 8
        points.push(m((a0 + a1) / 2 + r * Math.cos(t), v0 + h + r * long * Math.sin(t)))
      }
      points.push(m(a1, v0))
      if (this.kit) {
        // Encadrement en creux.
        this.path(points, true)
        this.c.strokeStyle = 'rgb(20 11 16 / 0.5)'
        this.c.lineWidth = 0.07 * this.u
        this.c.stroke()
      }
      this.poly(points, typeof color === 'function' ? color() : color, 1, side)
      if (this.kit && a1 - a0 > 0.1) this.line([m((a0 + a1) / 2, v0), m((a0 + a1) / 2, v0 + h + r * long)], '#33231a', 0.022, 0.7)
    }
  }
  /** Disque plaqué sur une façade. */
  disc(b: Block, side: Side, a: number, v: number, r: number, color: string, alpha = 1) {
    const m = this.wall(b, side)
    const long = side === 'g' ? b.w : b.d
    this.poly(Array.from({ length: 24 }, (_, i) => m(a + (r * Math.cos((i / 24) * TAU)) / long, v + r * Math.sin((i / 24) * TAU))), color, alpha, side)
  }
  /** Roue dentée plaquée sur une façade ; `turn` en radians. */
  cog(b: Block, side: Side, a: number, v: number, r: number, teeth: number, turn: number, color: string, hollow: string) {
    const m = this.wall(b, side)
    const long = side === 'g' ? b.w : b.d
    const spot = (q: number, t: number) => m(a + (q * Math.cos(t)) / long, v + q * Math.sin(t))
    const n = teeth * 4
    this.poly(Array.from({ length: n }, (_, i) => spot(i % 4 < 2 ? r : r * 0.8, turn + (i / n) * TAU)), color, 1, side)
    this.disc(b, side, a, v, r * 0.58, hollow)
    for (let k = 0; k < 3; k++) {
      const t = turn + (k / 3) * Math.PI
      this.line([spot(-r * 0.62, t), spot(r * 0.62, t)], color, r * 0.26)
    }
    this.disc(b, side, a, v, r * 0.2, color)
  }
  /** Toit à deux pans. `axis` : direction du faîte. */
  roof(x: number, y: number, z: number, w: number, d: number, h: number, axis: 'x' | 'y', r: Roof, over = 0.1) {
    const p = (a: number, b: number, c: number) => (axis === 'x' ? this.at(x + a, y + b, z + c) : this.at(x + b, y + a, z + c))
    const [long, wide] = axis === 'x' ? [w, d] : [d, w]
    const drop = (over * h) / (wide / 2)
    // Ombre de l'avancée du toit sur le mur.
    if (this.kit && w > 0.5) this.fade({ x, y, z: z + 0.001, w, d, h: 0 }, axis === 'x' ? 'g' : 'd', 0, -0.34, 0.5)
    // La tuile suit la pente : un axe le long du faîte, l'autre vers le haut.
    const slope = Math.hypot(wide / 2, h)
    const [o, along, top, foot] = [p(0, 0, 0), p(1, 0, 0), p(0, wide / 2, h), p(0, wide, 0)]
    const flat: Axis = [(along[0] - o[0]) / this.u, (along[1] - o[1]) / this.u]
    const climb = (from: Point): Axis => [(top[0] - from[0]) / slope / this.u, (top[1] - from[1]) / slope / this.u]
    this.poly([p(long, wide, 0), p(long, 0, 0), p(long, wide / 2, h)], r.gable, 1, axis === 'x' ? 'd' : 'g')
    this.poly([p(-over, -over, -drop), p(long + over, -over, -drop), p(long + over, wide / 2, h), p(-over, wide / 2, h)], r.back, 1, 't', [flat, climb(o)])
    this.poly([p(-over, wide + over, -drop), p(long + over, wide + over, -drop), p(long + over, wide / 2, h), p(-over, wide / 2, h)], r.front, 1, axis === 'x' ? 'g' : 'd', [flat, climb(foot)])
    if (this.kit) this.line([p(-over, wide / 2, h), p(long + over, wide / 2, h)], '!#fff1d6', 0.03, 0.4 - 0.2 * this.kit.light.night)
    this.line([p(long + over, wide + over, -drop), p(long + over, wide / 2, h), p(long + over, -over, -drop)], r.edge, 0.05)
  }
  pyramid(x: number, y: number, z: number, w: number, d: number, h: number, left: string, right: string, over = 0.08) {
    const top = this.at(x + w / 2, y + d / 2, z + h)
    this.poly([this.at(x - over, y + d + over, z), this.at(x + w + over, y + d + over, z), top], left, 1, 'g')
    this.poly([this.at(x + w + over, y + d + over, z), this.at(x + w + over, y - over, z), top], right, 1, 'd')
    if (this.kit) this.line([this.at(x + w + over, y + d + over, z), top], '!#fff1d6', 0.025, 0.3)
  }
  /** Tronc de pyramide : toit à la Mansart. */
  mansard({ x, y, z, w, d, h }: Block, inset: number, f: Faces) {
    const [a, b] = [inset, inset]
    this.poly([this.at(x, y + d, z), this.at(x + w, y + d, z), this.at(x + w - a, y + d - b, z + h), this.at(x + a, y + d - b, z + h)], f.g, 1, 'g')
    this.poly([this.at(x + w, y + d, z), this.at(x + w, y, z), this.at(x + w - a, y + b, z + h), this.at(x + w - a, y + d - b, z + h)], f.d, 1, 'd')
    if (f.t) this.floor(x + a, y + b, w - 2 * a, d - 2 * b, f.t, z + h)
  }

  /** Disque au sol. */
  pad(x: number, y: number, z: number, r: number, color: string, alpha = 1) {
    const [a, b] = this.at(x, y, z)
    this.c.globalAlpha = alpha
    this.c.fillStyle = this.ink(color, 't')
    this.c.beginPath()
    this.c.ellipse(a, b, r * RX * this.u, r * RY * this.u, 0, 0, TAU)
    this.c.fill()
    const cloth = alpha > 0.5 ? this.cloth(color, 't') : null
    if (cloth) {
      this.c.fillStyle = cloth
      this.c.fill()
    }
    this.c.globalAlpha = 1
  }
  tube(x: number, y: number, z: number, r: number, h: number, f: Faces, top = r) {
    const { c, u } = this
    const [a, b] = this.at(x, y, z)
    const t = this.at(x, y, z + h)[1]
    const [rx, ry, tx, ty] = [r * RX * u, r * RY * u, top * RX * u, top * RY * u]
    const shape = () => {
      c.beginPath()
      c.ellipse(a, b, rx, ry, 0, Math.PI, 0, true)
      c.lineTo(a + tx, t)
      c.ellipse(a, t, tx, ty, 0, 0, Math.PI, false)
      c.closePath()
    }
    shape()
    c.fillStyle = this.ink(f.g, 'g')
    c.fill()
    if (this.kit) {
      // Cylindre : la lumière glisse du bord éclairé vers l'autre, selon la place du soleil.
      const { dir, night } = this.kit.light
      const cloth = this.cloth(f.g, 'g', upright)
      if (cloth) {
        c.fillStyle = cloth
        c.fill()
      }
      const spot = Math.min(0.85, Math.max(0.15, 0.5 + (dir[0] - dir[1]) * 0.4))
      const shine = c.createLinearGradient(a - rx, 0, a + rx, 0)
      shine.addColorStop(0, 'rgb(14 9 18 / 0.42)')
      shine.addColorStop(spot, `rgb(255 240 214 / ${0.42 - 0.2 * night})`)
      shine.addColorStop(Math.min(0.95, spot + 0.25), 'rgb(14 9 18 / 0.12)')
      shine.addColorStop(1, 'rgb(14 9 18 / 0.55)')
      c.fillStyle = shine
      c.fill()
      if (z < 0.3) {
        const low = c.createLinearGradient(0, b + ry, 0, b + ry - Math.min(h, 0.6) * u)
        low.addColorStop(0, 'rgb(14 9 18 / 0.4)')
        low.addColorStop(1, 'rgb(14 9 18 / 0)')
        c.fillStyle = low
        c.fill()
      }
      if (f.t) this.pad(x, y, z + h, top, f.t)
      return
    }
    c.save()
    shape()
    c.clip()
    c.fillStyle = this.ink(f.d, 'd')
    c.fillRect(a + rx * 0.12, Math.min(t, b) - ty, rx * 2, Math.abs(b - t) + ry + ty)
    c.restore()
    if (f.t) this.pad(x, y, z + h, top, f.t)
  }
  cone(x: number, y: number, z: number, r: number, h: number, left: string, right: string) {
    const { c, u } = this
    const [a, b] = this.at(x, y, z)
    const [rx, ry] = [r * RX * u, r * RY * u]
    const draw = (from: number, color: string) => {
      c.beginPath()
      c.ellipse(a, b, rx, ry, 0, from, 0, true)
      c.lineTo(a, this.at(x, y, z + h)[1])
      c.closePath()
      c.fillStyle = this.ink(color)
      c.fill()
    }
    draw(Math.PI, left)
    if (!this.kit) return draw(Math.PI * 0.44, right)
    const cloth = this.cloth(left, 'g', upright)
    if (cloth) {
      c.fillStyle = cloth
      c.fill()
    }
    const spot = Math.min(0.8, Math.max(0.2, 0.5 + (this.kit.light.dir[0] - this.kit.light.dir[1]) * 0.35))
    const shine = c.createLinearGradient(a - rx, 0, a + rx, 0)
    shine.addColorStop(0, 'rgb(14 9 18 / 0.35)')
    shine.addColorStop(spot, `rgb(255 240 214 / ${0.3 - 0.15 * this.kit.light.night})`)
    shine.addColorStop(1, 'rgb(14 9 18 / 0.5)')
    c.fillStyle = shine
    c.fill()
  }
  dot(x: number, y: number, z: number, r: number, color: string, alpha = 1) {
    const [a, b] = this.at(x, y, z)
    this.c.globalAlpha = alpha
    this.c.fillStyle = this.ink(color)
    this.c.beginPath()
    this.c.arc(a, b, r * this.u, 0, TAU)
    this.c.fill()
    this.c.globalAlpha = 1
  }
  ball(x: number, y: number, z: number, r: number, color: string, light: string) {
    const { c, u } = this
    const [a, b] = this.at(x, y, z)
    if (this.kit) return this.globe(a, b, r * u, color, light)
    this.dot(x, y, z, r, color)
    c.fillStyle = this.ink(light)
    c.beginPath()
    c.arc(a - r * u * 0.22, b - r * u * 0.24, r * u * 0.66, 0, TAU)
    c.fill()
  }
  /** Boule éclairée. Un feuillage a un contour irrégulier, et laisse passer un peu de lumière sur son bord. */
  protected outline(a: number, b: number, r: number, color: string): boolean {
    const { c } = this
    const leafy = materials.get(color) === 'feuille'
    c.beginPath()
    if (leafy) for (let i = 0; i < 9; i++) {
      const [way, far, size] = [i * 2.4 + 0.5, i === 0 ? 0 : 0.55, i === 0 ? 0.78 : 0.4 + ((i * 7) % 5) * 0.03]
      const [x, y] = [a + Math.cos(way) * far * r, b + Math.sin(way) * far * r]
      c.moveTo(x + size * r, y)
      c.arc(x, y, size * r, 0, TAU)
    } else c.arc(a, b, r, 0, TAU)
    return leafy
  }
  private globe(a: number, b: number, r: number, color: string, light: string) {
    const { c } = this
    const { dir, sky, night } = this.kit!.light
    const leafy = this.outline(a, b, r, color)
    c.fillStyle = this.ink(color)
    c.fill()
    const [sx, sy] = [(dir[0] - dir[1]) * 0.5, -0.45]
    const g = c.createRadialGradient(a + sx * r, b + sy * r, r * 0.05, a + sx * r * 0.4, b + sy * r * 0.4, r * 1.15)
    const bright = this.ink(light)
    g.addColorStop(0, bright)
    g.addColorStop(0.55, bright.replace(')', ' / 0.35)'))
    g.addColorStop(1, 'rgb(14 9 18 / 0.45)')
    c.fillStyle = g
    c.fill()
    const cloth = this.cloth(color, 't', upright)
    if (cloth) {
      c.fillStyle = cloth
      c.fill()
    }
    if (leafy) {
      const rim = c.createRadialGradient(a, b, r * 0.6, a, b, r)
      rim.addColorStop(0, `${sky.glow}00`)
      rim.addColorStop(1, `${sky.glow}${night > 0.5 ? '18' : '48'}`)
      c.fillStyle = rim
      c.fill()
    }
  }
  /** Halo d'une lampe. */
  glow(x: number, y: number, z: number, r: number, color: string, alpha: number) {
    const [a, b] = this.at(x, y, z)
    const g = this.c.createRadialGradient(a, b, 0, a, b, r * this.u)
    g.addColorStop(0, color)
    g.addColorStop(1, `${color}00`)
    this.c.globalAlpha = alpha
    this.c.fillStyle = g
    this.c.beginPath()
    this.c.arc(a, b, r * this.u, 0, TAU)
    this.c.fill()
    this.c.globalAlpha = 1
  }
}
