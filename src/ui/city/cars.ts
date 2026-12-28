/** Automobiles à vapeur de la Cité des machines, tournées dans n'importe quelle direction. */
import { brass, brick, copper, cream, iron, verdigris, windowDark, windowLit, wood } from './palette'
import type { Faces, Pen, Point } from './pen'
import { under } from './shadow'

export type CarKind = 'berline' | 'torpedo' | 'camion' | 'omnibus'
export const HEADINGS = 16
export const headingOf = (angle: number) => ((Math.round((angle / (Math.PI * 2)) * HEADINGS) % HEADINGS) + HEADINGS) % HEADINGS
const paints: Faces[] = [copper, verdigris, cream, { g: '#8b3f52', d: '#642b3b', t: '#a8566a' }, brick, { g: '#5a6b8c', d: '#414e69', t: '#7788a8' }]
export const carLook = (n: number, heavy: boolean): { kind: CarKind; paint: number } => ({
  kind: n % 7 === 3 ? 'omnibus' : heavy && n % 4 === 1 ? 'camion' : n % 3 === 2 ? 'torpedo' : 'berline',
  paint: (n * 5 + 1) % paints.length,
})

export function drawCar(p: Pen, kind: CarKind, paint: number, heading: number, night: boolean) {
  const angle = (heading / HEADINGS) * Math.PI * 2
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  const spot = (a: number, b: number, z: number): Point => p.at(a * cos - b * sin, a * sin + b * cos, z)
  /** Bloc posé dans le repère de la voiture : `a` vers l'avant, `b` vers sa droite. */
  const slab = (a0: number, a1: number, b0: number, b1: number, z: number, h: number, f: Faces, glazed?: string) => {
    const sides = [[1, 0, a1, b0, a1, b1], [0, 1, a1, b1, a0, b1], [-1, 0, a0, b1, a0, b0], [0, -1, a0, b0, a1, b0]] as const
    for (const [na, nb, pa, pb, qa, qb] of sides) {
      const [nx, ny] = [na * cos - nb * sin, na * sin + nb * cos]
      if (nx + ny <= 0.01) continue
      const left = ny > nx
      const face = left ? 'g' : 'd'
      const wall = (k: number, v: number): Point => spot(pa + (qa - pa) * k, pb + (qb - pb) * k, z + v * h)
      p.poly([wall(0, 0), wall(1, 0), wall(1, 1), wall(0, 1)], left ? f.g : f.d, 1, face)
      if (glazed) {
        const n = Math.hypot(qa - pa, qb - pb) > 0.4 ? 3 : 1
        for (let i = 0; i < n; i++) p.poly([wall((i + 0.14) / n, 0.2), wall((i + 0.86) / n, 0.2), wall((i + 0.86) / n, 0.86), wall((i + 0.14) / n, 0.86)], glazed, 1, face)
      }
    }
    p.poly([spot(a0, b0, z + h), spot(a1, b0, z + h), spot(a1, b1, z + h), spot(a0, b1, z + h)], f.t ?? f.g, 1, 't')
  }
  const wheels = (list: number[], wide: number) => {
    for (const a of list) for (const side of [-1, 1]) {
      // Seules les roues du côté visible se voient.
      if (side * (cos - sin) <= 0.05) continue
      const ring = (r: number): Point[] => Array.from({ length: 14 }, (_, i) => spot(a + r * Math.cos((i / 14) * Math.PI * 2), side * (wide + 0.012), 0.085 + r * Math.sin((i / 14) * Math.PI * 2)))
      p.poly(ring(0.088), '#241a16')
      p.poly(ring(0.045), '#d9b56a')
    }
  }
  const lamps = (a: number, b: number, z: number) => {
    if (cos + sin > -0.2) for (const k of [-b, b]) {
      const [x, y] = spot(a, k, z)
      p.c.fillStyle = night ? '#fff3cf' : p.ink('#f3e2b8')
      p.c.beginPath()
      p.c.arc(x, y, 0.042 * p.u, 0, Math.PI * 2)
      p.c.fill()
    } else for (const k of [-b, b]) p.poly([spot(-a, k - 0.03, z), spot(-a, k + 0.03, z), spot(-a, k + 0.03, z + 0.05), spot(-a, k - 0.03, z + 0.05)], night ? '!#ff5a48' : '#a8352c')
  }
  if (night) {
    // Faisceau des phares sur la chaussée.
    const nose = kind === 'omnibus' ? 0.45 : 0.32
    const [from, to] = [spot(nose, 0, 0), spot(nose + 1.5, 0, 0)]
    const g = p.c.createLinearGradient(from[0], from[1], to[0], to[1])
    g.addColorStop(0, 'rgb(255 231 170 / 0.55)')
    g.addColorStop(1, 'rgb(255 231 170 / 0)')
    p.c.fillStyle = g
    p.c.beginPath()
    for (const [x, y] of [spot(nose, -0.1, 0), spot(nose + 1.5, -0.42, 0), spot(nose + 1.5, 0.42, 0), spot(nose, 0.1, 0)]) p.c.lineTo(x, y)
    p.c.fill()
  }
  const [half, side, tall] = kind === 'omnibus' ? [0.48, 0.18, 0.5] : kind === 'camion' ? [0.43, 0.17, 0.38] : [0.34, 0.15, 0.34]
  under(p, ([[-half, -side], [half, -side], [half, side], [-half, side]] as const).map(([a, b]) => [a * cos - b * sin, a * sin + b * cos]), tall)
  const f = paints[paint]!
  const pane = night ? windowLit : windowDark
  switch (kind) {
    case 'berline':
      wheels([-0.2, 0.2], 0.15)
      slab(-0.33, 0.33, -0.15, 0.15, 0.07, 0.14, f)
      slab(-0.29, 0.08, -0.135, 0.135, 0.21, 0.16, f, pane)
      slab(-0.31, 0.1, -0.15, 0.15, 0.37, 0.025, iron)
      slab(0.31, 0.345, -0.09, 0.09, 0.08, 0.14, brass)
      return lamps(0.35, 0.115, 0.17)
    case 'torpedo':
      wheels([-0.2, 0.21], 0.14)
      slab(-0.33, 0.32, -0.14, 0.14, 0.07, 0.13, f)
      slab(-0.24, -0.04, -0.11, 0.11, 0.2, 0.05, { g: '#6c3a22', d: '#4f2917', t: '#8a4c2e' })
      slab(0.02, 0.04, -0.12, 0.12, 0.2, 0.12, { g: '#bfe0c8', d: '#8fbda4', t: '#d5eddb' })
      p.dot(-0.14 * cos, -0.14 * sin, 0.36, 0.055, '#f0c8a0')
      slab(0.31, 0.335, -0.08, 0.08, 0.08, 0.12, brass)
      return lamps(0.34, 0.1, 0.16)
    case 'camion':
      wheels([-0.26, 0.27], 0.16)
      slab(-0.42, 0.42, -0.14, 0.14, 0.08, 0.06, iron)
      slab(-0.42, 0.12, -0.17, 0.17, 0.14, 0.12, wood)
      for (const [a, b] of [[-0.36, -0.12], [-0.12, -0.12], [-0.36, 0.02], [-0.12, 0.02]] as const) slab(a, a + 0.2, b, b + 0.11, 0.24, 0.1, paint % 2 ? copper : brass)
      slab(0.16, 0.42, -0.15, 0.15, 0.14, 0.26, f, pane)
      slab(0.14, 0.44, -0.165, 0.165, 0.4, 0.025, iron)
      return lamps(0.43, 0.11, 0.18)
    case 'omnibus':
      wheels([-0.3, 0.3], 0.17)
      slab(-0.47, 0.47, -0.17, 0.17, 0.07, 0.15, f)
      slab(-0.46, 0.44, -0.165, 0.165, 0.22, 0.19, f, pane)
      slab(-0.48, 0.48, -0.18, 0.18, 0.41, 0.03, brass)
      slab(-0.4, 0.3, -0.14, 0.14, 0.44, 0.09, cream)
      return lamps(0.48, 0.12, 0.17)
  }
}
