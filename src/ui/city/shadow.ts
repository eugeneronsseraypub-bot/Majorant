/** Ombres portées : les mêmes modèles, repassés avec un crayon qui ne garde que la trace de chaque volume sur le sol. */
import { Pen, type Block, type Point } from './pen'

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

/** Les modèles peignent parfois directement : ici, rien ne doit se dessiner. */
const nothing: unknown = new Proxy(() => undefined, { get: () => nothing, apply: () => nothing, set: () => true })

/** Couche chaque volume sur le sol, dans la direction opposée au soleil. */
export class Caster extends Pen {
  /** `lift` : hauteur à laquelle le modèle est posé. */
  constructor(private readonly keep: (shape: Point[]) => void, ox: number, oy: number, u: number, private readonly lean: { x: number; y: number }, private readonly lift = 0) {
    super(nothing as CanvasRenderingContext2D, ox, oy, u)
  }
  private cast(points: [number, number, number][]) {
    this.keep(hull(points.map(([x, y, z]) => {
      const high = Math.max(0, z + this.lift)
      return this.at(x + this.lean.x * high, y + this.lean.y * high)
    })))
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
