/** Ce qui bouge, posé à chaque image avec quelques formes toutes prêtes. Mêmes repères que `Pen` : une unité vaut `u` pixels. */
import { ADD, ink, LIT, mode, RAW, type Painter } from './painter'
import { COS, type Block, type Point, type Side } from './pen'
import { spriteOf } from './sheets'

const round = spriteOf('rond')
const halo = spriteOf('halo')
const smoke = spriteOf('bouffee')
const bar = spriteOf('trait')
const beam = spriteOf('faisceau')
const soft = spriteOf('ombre')

export class Brush {
  ox = 0
  oy = 0
  u = 1
  constructor(private readonly to: Painter) {}

  at(x: number, y: number, z = 0): Point {
    return [this.ox + (x - y) * COS * this.u, this.oy + (x + y) * 0.5 * this.u - z * this.u]
  }
  wall({ x, y, z, w, d }: Block, side: Side): (a: number, v: number) => Point {
    return side === 'g' ? (a, v) => this.at(x + a * w, y + d, z + v) : (a, v) => this.at(x + w, y + d - a * d, z + v)
  }
  /** Rond net, à un point de l'écran. Une couleur qui commence par « ! » éclaire. */
  blob(x: number, y: number, r: number, color: string, alpha = 1) {
    this.to.image(round, x, y, r, ink(color, alpha), color.startsWith('!') ? RAW : LIT)
  }
  dot(x: number, y: number, z: number, r: number, color: string, alpha = 1) {
    const [a, b] = this.at(x, y, z)
    this.blob(a, b, r * this.u, color, alpha)
  }
  /** Bouffée de fumée ou de poussière, qui tourne sur elle-même. */
  puff(x: number, y: number, r: number, color: string, alpha: number, turn = 0) {
    const [c, s] = [Math.cos(turn) * r, Math.sin(turn) * r]
    this.to.affine(smoke, x, y, c, s, -s, c, ink(color, alpha), LIT)
  }
  /** Lumière ajoutée à ce qui est dessous. */
  shine(x: number, y: number, r: number, color: string, alpha: number) {
    this.to.image(halo, x, y, r, ink(color, alpha), ADD)
  }
  glow(x: number, y: number, z: number, r: number, color: string, alpha: number) {
    const [a, b] = this.at(x, y, z)
    this.shine(a, b, r * this.u, color, alpha)
  }
  line(points: readonly Point[], color: string, width: number, alpha = 1) {
    const half = Math.max(0.45, (width * this.u) / 2)
    const [tint, how] = [ink(color, alpha), color.startsWith('!') ? RAW : LIT]
    for (let i = 0; i + 1 < points.length; i++) {
      const [a, b] = [points[i]!, points[i + 1]!]
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
      const long = Math.hypot(dx, dy)
      if (long < 0.01) continue
      const [ex, ey] = [dx / long, dy / long]
      const [hx, hy] = [dx / 2 + ex * half * 0.6, dy / 2 + ey * half * 0.6]
      this.to.affine(bar, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, hx, hy, -ey * half, ex * half, tint, how)
    }
  }
  quad(points: readonly [Point, Point, Point, Point], color: string, alpha = 1) {
    this.to.solid(points, ink(color, alpha), color.startsWith('!') ? RAW : LIT)
  }
  /** Image peinte d'avance, posée dans le repère du moment. */
  stamp(key: string, x: number, y: number, z = 0, how = LIT) {
    const [a, b] = this.at(x, y, z)
    this.to.image(spriteOf(key), a, b, this.u, undefined, how)
  }
  /** Roue plaquée sur une façade gauche ; `turn` en radians. */
  cog(b: Block, a: number, v: number, r: number, turn: number, key: string) {
    const [x, y] = this.wall(b, 'g')(a, v)
    const [c, s, k] = [Math.cos(turn), Math.sin(turn), r * this.u]
    // Un cercle à plat, tourné, puis penché comme la façade.
    this.to.affine(spriteOf(key), x, y, c * COS * k, (c * 0.5 + s) * k, -s * COS * k, (c - s * 0.5) * k)
  }
  /** Image couchée au sol : son centre, sa demi-longueur dans la direction `angle`, sa demi-largeur. */
  private lay(s: typeof soft, x: number, y: number, long: number, wide: number, angle: number, tint: number, how: number) {
    const [a, b] = this.at(x, y)
    const [c, n] = [Math.cos(angle), Math.sin(angle)]
    this.to.affine(s, a, b, (c - n) * COS * this.u * long, (c + n) * 0.5 * this.u * long, (-n - c) * COS * this.u * wide, (c - n) * 0.5 * this.u * wide, tint, how)
  }
  shadow(x: number, y: number, long: number, wide: number, angle: number, alpha: number) {
    this.lay(soft, x, y, long, wide, angle, ink('#0e0912', alpha), RAW)
  }
  headlight(x: number, y: number, long: number, wide: number, angle: number, alpha: number) {
    this.lay(beam, x + (Math.cos(angle) * long) / 2, y + (Math.sin(angle) * long) / 2, long / 2, wide, angle, ink('#ffe7aa', alpha), ADD)
  }
  pool(x: number, y: number, r: number, color: string, alpha: number) {
    this.lay(halo, x, y, r, r, 0, ink(color, alpha), ADD)
  }
  /** Lumière qui tombe d'une lampe. */
  cone(x: number, y: number, z: number, wide: number, alpha: number) {
    const [a, top] = this.at(x, y, z)
    const long = (z + 0.2) * this.u
    this.to.affine(beam, a, top + long / 2, 0, long / 2, wide * this.u, 0, ink('#ffdc96', alpha), ADD)
  }
}
export const litMode = (lit: number) => mode(1, lit)
