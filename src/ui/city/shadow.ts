/** Ombres portées et reflets : les mêmes modèles, repassés avec un crayon qui n'en garde que la trace. */
import { COS, Pen, type Block, type Point, type Tone } from './pen'

const TAU = Math.PI * 2

/** Enveloppe d'un nuage de points : l'ombre d'un volume simple. */
export function hull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const half = (list: Point[]) => {
    const out: Point[] = []
    for (const p of list) {
      while (out.length > 1) {
        const [a, b] = [out[out.length - 2]!, out[out.length - 1]!]
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break
        out.pop()
      }
      out.push(p)
    }
    return out.slice(0, -1)
  }
  return [...half(sorted), ...half(sorted.reverse())]
}

let blank: CanvasRenderingContext2D | null = null
const nowhere = () => (blank ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')!)

/** Couche chaque volume sur le sol, dans la direction opposée au soleil. */
export class Caster extends Pen {
  constructor(private readonly ink2d: CanvasRenderingContext2D, ox: number, oy: number, u: number, private readonly lean: { x: number; y: number }) {
    super(nowhere(), ox, oy, u)
    ink2d.fillStyle = '#000'
  }
  private cast(points: [number, number, number][]) {
    const flat = hull(points.map(([x, y, z]) => this.at(x + this.lean.x * Math.max(0, z), y + this.lean.y * Math.max(0, z))))
    this.ink2d.beginPath()
    flat.forEach(([x, y]) => this.ink2d.lineTo(x, y))
    this.ink2d.fill()
  }
  private ring(x: number, y: number, z: number, r: number): [number, number, number][] {
    return Array.from({ length: 10 }, (_, i) => [x + r * Math.cos((i / 10) * TAU), y + r * Math.sin((i / 10) * TAU), z])
  }
  private corners(x: number, y: number, z: number, w: number, d: number): [number, number, number][] {
    return [[x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z]]
  }
  override poly() {}
  override line() {}
  override floor() {}
  override rect() {}
  override arches() {}
  override disc() {}
  override cog() {}
  override pad() {}
  override dot() {}
  override glow() {}
  override box({ x, y, z, w, d, h }: Block) {
    if (z + h > 0.1) this.cast([...this.corners(x, y, z, w, d), ...this.corners(x, y, z + h, w, d)])
  }
  override mansard(b: Block) {
    this.box(b)
  }
  override roof(x: number, y: number, z: number, w: number, d: number, h: number, axis: 'x' | 'y') {
    this.cast([...this.corners(x, y, z, w, d), ...(axis === 'x' ? [[x, y + d / 2, z + h], [x + w, y + d / 2, z + h]] : [[x + w / 2, y, z + h], [x + w / 2, y + d, z + h]]) as [number, number, number][]])
  }
  override pyramid(x: number, y: number, z: number, w: number, d: number, h: number) {
    this.cast([...this.corners(x, y, z, w, d), [x + w / 2, y + d / 2, z + h]])
  }
  override tube(x: number, y: number, z: number, r: number, h: number) {
    this.cast([...this.ring(x, y, z, r), ...this.ring(x, y, z + h, r)])
  }
  override cone(x: number, y: number, z: number, r: number, h: number) {
    this.cast([...this.ring(x, y, z, r), [x, y, z + h]])
  }
  override ball(x: number, y: number, z: number, r: number) {
    this.cast([...this.ring(x, y, z - r * 0.5, r * 0.8), ...this.ring(x, y, z + r * 0.4, r * 0.9)])
  }
  override mass(x: number, y: number, z: number, r: number) {
    this.ball(x, y, z, r)
  }
}

/** Retourne la ville sous le niveau de l'eau. Ce qui est à plat ne se voit pas d'en dessous. */
export class Mirror extends Pen {
  constructor(c: CanvasRenderingContext2D, ox: number, oy: number, u: number, tone: Tone, private readonly level: number) {
    super(c, ox, oy, u, tone)
  }
  override at(x: number, y: number, z = 0): Point {
    return [this.ox + (x - y) * COS * this.u, this.oy + (x + y) * 0.5 * this.u - (2 * this.level - z) * this.u]
  }
  override floor() {}
  override pad() {}
}

/** Ombre douce sous un petit objet qui bouge : trois contours, du plus large au plus serré. */
export function under(p: Pen, corners: [number, number][], h: number) {
  const lean = p.kit?.light.shadow
  if (!lean) return
  const [cx, cy] = [0, 1].map((k) => corners.reduce((sum, q) => sum + q[k]!, 0) / corners.length) as [number, number]
  p.c.fillStyle = `rgb(14 9 18 / ${lean.alpha * 0.4})`
  for (const wide of [1.25, 1.08, 0.94]) {
    const foot = corners.map(([x, y]) => [cx + (x - cx) * wide, cy + (y - cy) * wide] as const)
    p.c.beginPath()
    for (const [x, y] of hull(foot.flatMap(([x, y]) => [p.at(x, y), p.at(x + lean.x * h, y + lean.y * h)]))) p.c.lineTo(x, y)
    p.c.fill()
  }
}
