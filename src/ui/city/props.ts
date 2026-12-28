/** Petits éléments : arbres, lampes, caisses, passants, wagons, objets des coffres. */
import type { DecorId } from '../../domain/schema'
import { brass, brick, copper, cream, iron, leaf, stone, verdigris, windowLit, wood } from './palette'
import type { Block, Faces, Pen } from './pen'
import { under } from './shadow'

const TAU = Math.PI * 2

export function tree(p: Pen, x: number, y: number, s = 1, z = 0) {
  p.pad(x + 0.07, y + 0.03, z, 0.24 * s, '#000000', 0.16)
  p.tube(x, y, z, 0.05 * s, 0.35 * s, { g: leaf.trunk, d: leaf.trunk })
  p.ball(x, y, z + 0.62 * s, 0.33 * s, leaf.dark, leaf.light)
}
export function pine(p: Pen, x: number, y: number, s = 1) {
  p.pad(x + 0.07, y + 0.03, 0, 0.22 * s, '#000000', 0.16)
  p.tube(x, y, 0, 0.05 * s, 0.2 * s, { g: leaf.trunk, d: leaf.trunk })
  for (const [k, r] of [[0.16, 0.28], [0.42, 0.22], [0.68, 0.15]] as const) p.cone(x, y, k * s, r * s, 0.5 * s, '#4c8a5a', '#2f6343')
}
export function crate(p: Pen, x: number, y: number, z = 0, s = 0.26, f: Faces = wood) {
  const b = { x, y, z, w: s, d: s, h: s * 0.85 }
  p.box(b, f)
  p.line([p.wall(b, 'g')(0, 0), p.wall(b, 'g')(1, s * 0.85)], f.d, 0.025)
  p.line([p.wall(b, 'd')(0, 0), p.wall(b, 'd')(1, s * 0.85)], '#4c3425', 0.025)
}
/** Pile de caisses, de l'arrière vers l'avant. */
export function crates(p: Pen, x: number, y: number, n: number, f: Faces = wood) {
  const spots = [[0, 0, 0], [0.3, 0, 0], [0, 0.3, 0], [0.3, 0.3, 0], [0.12, 0.12, 0.22], [0.6, 0, 0], [0.6, 0.3, 0], [0.42, 0.12, 0.22], [0.28, 0.12, 0.44], [0.9, 0.15, 0]] as const
  for (const [a, b, z] of spots.slice(0, n).toSorted((u, v) => u[2] - v[2] || u[0] + u[1] - v[0] - v[1])) crate(p, x + a, y + b, z, 0.26, f)
}
export function lamp(p: Pen, x: number, y: number, lit: boolean, fancy: boolean) {
  p.pad(x, y, 0, 0.09, '#000000', 0.2)
  p.line([p.at(x, y), p.at(x, y, 0.92)], fancy ? '#b07f30' : '#4c3425', fancy ? 0.08 : 0.07)
  if (fancy) p.line([p.at(x - 0.14, y, 0.86), p.at(x + 0.14, y, 0.86)], '#e2b355', 0.05)
  if (lit) {
    // Cône de lumière dans l'air, puis flaque de lumière au sol.
    const [top, foot] = [p.at(x, y, 1), p.at(x, y)]
    const cone = p.c.createLinearGradient(0, top[1], 0, foot[1] + 0.3 * p.u)
    cone.addColorStop(0, 'rgb(255 220 150 / 0.42)')
    cone.addColorStop(1, 'rgb(255 210 122 / 0.03)')
    p.c.fillStyle = cone
    p.c.beginPath()
    p.c.moveTo(top[0] - 0.05 * p.u, top[1])
    p.c.lineTo(top[0] + 0.05 * p.u, top[1])
    p.c.lineTo(top[0] + 0.7 * p.u, foot[1])
    p.c.ellipse(foot[0], foot[1], 0.7 * p.u, 0.4 * p.u, 0, 0, Math.PI)
    p.c.fill()
    p.c.save()
    p.c.translate(foot[0], foot[1])
    p.c.scale(1, 0.577)
    const pool = p.c.createRadialGradient(0, 0, 0, 0, 0, 0.95 * p.u)
    pool.addColorStop(0, 'rgb(255 214 130 / 0.5)')
    pool.addColorStop(1, 'rgb(255 210 122 / 0)')
    p.c.fillStyle = pool
    p.c.fillRect(-p.u, -p.u, 2 * p.u, 2 * p.u)
    p.c.restore()
    p.glow(x, y, 1, 0.6, '#ffd27a', 0.7)
  }
  p.dot(x, y, 1, 0.12, lit ? '!#fff0c4' : '#d9c7a0')
}
/** Toit en berceau. `side` : la façade droite montre l'arc. */
export function vault(p: Pen, { x, y, z, w, d }: Omit<Block, 'h'>, h: number, light: string, dark: string, end: string, rib?: string) {
  const n = 10
  const spot = (a: number, k: number) => p.at(a, y + d / 2 + (d / 2) * Math.cos((k / n) * Math.PI), z + h * Math.sin((k / n) * Math.PI))
  for (let k = n - 1; k >= 0; k--) p.poly([spot(x, k), spot(x + w, k), spot(x + w, k + 1), spot(x, k + 1)], k < 4 ? light : dark)
  p.poly(Array.from({ length: n + 1 }, (_, k) => spot(x + w, k)), end)
  if (rib) for (let i = 0; i <= 4; i++) p.line(Array.from({ length: n + 1 }, (_, k) => spot(x + (w * i) / 4, k)), rib, 0.035)
}
export function flag(p: Pen, x: number, y: number, z: number, t: number, color = '#d9824f') {
  p.line([p.at(x, y, z), p.at(x, y, z + 0.6)], '#e2b355', 0.04)
  const wave = (a: number) => 0.04 * Math.sin(t * 4 + a * 6)
  const [a, b] = p.at(x, y, z + 0.6)
  const q = (l: number, v: number): [number, number] => [a + l * p.u, b + (v + wave(l) * (l > 0 ? 1 : 0)) * p.u]
  p.poly([q(0, 0), q(0.18, 0), q(0.36, 0.02), q(0.3, 0.11), q(0.36, 0.2), q(0.18, 0.2), q(0, 0.2)], color)
}
/** Fumée : cinq bouffées qui montent, grossissent et s'effacent. */
export function smoke(p: Pen, x: number, y: number, z: number, t: number, size = 1, color = '#f3e6cf', seed = 0) {
  const [a, b] = p.at(x, y, z)
  p.c.fillStyle = p.ink(color)
  for (let k = 0; k < 5; k++) {
    const age = (t * 0.22 + k / 5 + seed * 0.37) % 1
    p.c.globalAlpha = 0.62 * (1 - age) * Math.min(1, age * 6)
    p.c.beginPath()
    p.c.arc(a + (age * age * 1.1 + 0.06 * Math.sin(t * 1.4 + k * 2)) * size * p.u, b - age * 1.5 * size * p.u, (0.1 + 0.3 * age) * size * p.u, 0, TAU)
    p.c.fill()
  }
  p.c.globalAlpha = 1
}

// Passants

export const coats = ['#d9824f', '#4f7a74', '#e2b355', '#8b3f52', '#5a6b8c', '#efd6ae'] as const
/** `step` de 0 à 1 : le pas. `sign` : il proteste. */
export function walker(p: Pen, x: number, y: number, coat: string, step: number, left: boolean, sign = false) {
  const swing = Math.sin(step * TAU) * 0.07
  const [a, b] = p.at(x, y)
  const { c, u } = p
  p.pad(x, y, 0, 0.09, '#000000', 0.22)
  const bob = Math.abs(Math.cos(step * TAU)) * 0.02
  const X = (v: number) => a + v * u * (left ? -1 : 1)
  const Y = (v: number) => b - (v + bob) * u
  c.strokeStyle = p.ink('#33231a')
  c.lineWidth = 0.055 * u
  c.beginPath()
  c.moveTo(X(0), Y(0.18))
  c.lineTo(X(swing), b)
  c.moveTo(X(0), Y(0.18))
  c.lineTo(X(-swing), b)
  c.stroke()
  c.fillStyle = p.ink(coat)
  c.beginPath()
  c.roundRect(a - 0.075 * u, Y(0.4), 0.15 * u, 0.25 * u, 0.06 * u)
  c.fill()
  c.fillStyle = p.ink('#f0c8a0')
  c.beginPath()
  c.arc(X(0.01), Y(0.46), 0.068 * u, 0, TAU)
  c.fill()
  c.fillStyle = p.ink('#4c3425')
  c.fillRect(a - 0.085 * u, Y(0.51), 0.17 * u, 0.025 * u)
  c.fillRect(a - 0.05 * u, Y(0.59), 0.1 * u, 0.09 * u)
  if (sign) {
    c.strokeStyle = p.ink('#6b4a34')
    c.lineWidth = 0.03 * u
    c.beginPath()
    c.moveTo(X(0.08), Y(0.3))
    c.lineTo(X(0.12), Y(0.82))
    c.stroke()
    c.fillStyle = p.ink('#efd6ae')
    c.fillRect(X(0.12) - 0.13 * u, Y(0.98), 0.26 * u, 0.18 * u)
    c.fillStyle = p.ink('#a5552e')
    c.fillRect(X(0.12) - 0.015 * u, Y(0.95), 0.03 * u, 0.08 * u)
    c.fillRect(X(0.12) - 0.015 * u, Y(0.855), 0.03 * u, 0.025 * u)
  }
}

// Train, le long de l'axe x

export const CAR = 1.5
export function engine(p: Pen, x: number, y: number) {
  const [w, d] = [0.42, 0.56]
  const cab = { x, y: y - d / 2, z: 0.16, w, d, h: 0.72 }
  under(p, [[x, y - d / 2], [x + 1.4, y - d / 2], [x + 1.4, y + d / 2], [x, y + d / 2]], 0.75)
  p.box({ x: x - 0.02, y: y - d / 2, z: 0.08, w: 1.4, d, h: 0.1 }, iron)
  p.box(cab, brick)
  p.rect(cab, 'g', 0.2, 0.34, 0.8, 0.6, windowLit)
  p.box({ x: x - 0.05, y: y - d / 2 - 0.05, z: 0.88, w: w + 0.1, d: d + 0.1, h: 0.07 }, brass)
  const body = { x: x + w, y: y - 0.2, z: 0.18, w: 0.88, d: 0.4, h: 0.42 }
  p.box(body, { g: '#4f7a74', d: '#365853', t: '#6b9a92' })
  p.rect(body, 'g', 0.3, 0, 0.36, 0.42, '#e2b355')
  p.rect(body, 'g', 0.72, 0, 0.78, 0.42, '#e2b355')
  p.disc(body, 'd', 0.5, 0.21, 0.1, '!#fff0c4')
  p.tube(x + w + 0.66, y, 0.6, 0.08, 0.28, brass, 0.12)
  p.tube(x + w + 0.3, y, 0.6, 0.08, 0.1, brass)
  const m = p.wall({ x: x - 0.02, y: y - d / 2, z: 0, w: 1.4, d, h: 0 }, 'g')
  for (const a of [0.14, 0.5, 0.72, 0.93]) {
    const [cx, cy] = m(a, 0.1)
    p.c.fillStyle = p.ink('#33231a')
    p.c.beginPath()
    p.c.ellipse(cx, cy, 0.09 * p.u, 0.105 * p.u, 0, 0, TAU)
    p.c.fill()
  }
}
const liveries = [copper, verdigris, cream, brick]
export function carriage(p: Pen, x: number, y: number, n: number, loaded: boolean) {
  const d = 0.56
  const f = liveries[n % liveries.length]!
  under(p, [[x, y - d / 2], [x + 1.28, y - d / 2], [x + 1.28, y + d / 2], [x, y + d / 2]], 0.7)
  p.box({ x, y: y - d / 2, z: 0.08, w: 1.28, d, h: 0.1 }, iron)
  if (loaded && n % 3 === 2) {
    p.box({ x: x + 0.04, y: y - d / 2 + 0.03, z: 0.18, w: 1.2, d: d - 0.06, h: 0.22 }, wood)
    for (const k of [0.1, 0.45, 0.8]) p.box({ x: x + k, y: y - 0.16, z: 0.38, w: 0.3, d: 0.32, h: 0.14 }, n % 2 ? brass : stone)
  } else {
    const b = { x: x + 0.04, y: y - d / 2, z: 0.18, w: 1.2, d, h: 0.56 }
    p.box(b, f)
    for (let i = 0; i < 4; i++) p.rect(b, 'g', 0.07 + i * 0.23, 0.2, 0.23 + i * 0.23, 0.43, windowLit)
    p.rect(b, 'd', 0.25, 0.08, 0.75, 0.44, '#5a3424')
    p.box({ x: x, y: y - d / 2 - 0.04, z: 0.74, w: 1.28, d: d + 0.08, h: 0.06 }, { g: f.d, d: '#4c3425', t: f.t ?? f.g })
  }
  const m = p.wall({ x, y: y - d / 2, z: 0, w: 1.28, d, h: 0 }, 'g')
  for (const a of [0.18, 0.82]) {
    const [cx, cy] = m(a, 0.09)
    p.c.fillStyle = p.ink('#33231a')
    p.c.beginPath()
    p.c.ellipse(cx, cy, 0.08 * p.u, 0.095 * p.u, 0, 0, TAU)
    p.c.fill()
  }
}

// Objets des coffres posés sur la place

/** Place de chaque objet sur la place de l'horloge, de 0 à 6. Absent : il est dans le ciel. */
export const decorSpots: Partial<Record<DecorId, [number, number]>> = {
  banc: [3, 5.2], fanion: [1.1, 5.4], parterre: [0.9, 1], horloge: [5.4, 5.4], haie: [5.3, 1], etal: [0.9, 3.2],
  fontaine: [4.9, 3.1], kiosque: [1.1, 4.4], automate: [4.4, 5.1], bassin: [5, 4.3], verger: [3, 0.7], neige: [1.9, 1.6], feux: [4.6, 1.7],
}
export function decorItem(p: Pen, id: DecorId) {
  switch (id) {
    case 'banc':
      for (const x of [-0.7, 0.3]) {
        p.box({ x, y: -0.1, z: 0.12, w: 0.5, d: 0.18, h: 0.05 }, copper)
        p.box({ x, y: -0.14, z: 0.2, w: 0.5, d: 0.04, h: 0.16 }, copper)
        p.line([p.at(x + 0.05, 0.05), p.at(x + 0.05, 0.05, 0.12)], '#4c3425', 0.04)
        p.line([p.at(x + 0.45, 0.05), p.at(x + 0.45, 0.05, 0.12)], '#4c3425', 0.04)
      }
      return
    case 'fanion': {
      const [a, b] = [[-0.6, 0.3], [0.6, -0.3]] as const
      for (const [x, y] of [b, a]) p.line([p.at(x, y), p.at(x, y, 1.3)], '#e2b355', 0.05)
      const at = (k: number) => p.at(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, 1.28 - 0.25 * Math.sin(k * Math.PI))
      p.line(Array.from({ length: 13 }, (_, i) => at(i / 12)), '#efd6ae', 0.03)
      for (let i = 0; i < 6; i++) {
        const [l, r] = [at((i + 0.2) / 6), at((i + 0.8) / 6)]
        p.poly([l, r, [(l[0] + r[0]) / 2, (l[1] + r[1]) / 2 + 0.2 * p.u]], ['#d9824f', '#6b9a92', '#e2b355'][i % 3]!)
      }
      return
    }
    case 'parterre':
      p.pad(0, 0, 0, 0.6, '#8d7a68')
      p.pad(0, 0, 0.04, 0.52, '#4c7a4a')
      for (let i = 0; i < 18; i++) p.dot(0.42 * Math.cos(i * 2.4) * Math.sqrt(i / 18), 0.42 * Math.sin(i * 2.4) * Math.sqrt(i / 18), 0.12, 0.06, ['#efa574', '#f5d487', '#e58a9a'][i % 3]!)
      return
    case 'horloge':
      p.tube(0, 0, 0, 0.16, 0.12, verdigris)
      p.line([p.at(0, 0, 0.1), p.at(0, 0, 1.2)], '#b07f30', 0.09)
      p.dot(0, 0, 1.36, 0.24, '#e2b355')
      p.dot(0, 0, 1.36, 0.18, '!#fff3d3')
      return
    case 'haie':
      for (const [x, y] of [[-0.4, -0.3], [0.1, -0.3], [-0.4, 0.25], [0.1, 0.25]] as const) p.box({ x, y, z: 0, w: 0.4, d: 0.28, h: 0.3 }, { g: '#3f7a4d', d: '#2f6343', t: '#5d9a62' })
      p.cone(0, 0, 0, 0.18, 0.8, '#5d9a62', '#3f7a4d')
      return
    case 'etal':
      stall(p, -0.35, -0.3, 0)
      return
    case 'fontaine':
      p.tube(0, 0, 0, 0.62, 0.16, stone)
      p.pad(0, 0, 0.16, 0.52, '#79b8c4')
      p.tube(0, 0, 0.16, 0.12, 0.4, brass)
      p.tube(0, 0, 0.52, 0.28, 0.07, brass, 0.32)
      p.pad(0, 0, 0.6, 0.26, '#a8dbe0')
      return
    case 'kiosque':
      p.tube(0, 0, 0, 0.6, 0.14, stone)
      for (let i = 0; i < 6; i++) {
        const [x, y] = [0.48 * Math.cos((i / 6) * TAU + 0.3), 0.48 * Math.sin((i / 6) * TAU + 0.3)]
        p.line([p.at(x, y, 0.14), p.at(x, y, 0.85)], '#e2b355', 0.05)
      }
      p.cone(0, 0, 0.85, 0.66, 0.5, '#6b9a92', '#3f6660')
      p.dot(0, 0, 1.4, 0.07, '#f5d487')
      return
    case 'automate':
      p.tube(0, 0, 0, 0.26, 0.14, verdigris)
      p.box({ x: -0.11, y: -0.09, z: 0.14, w: 0.22, d: 0.18, h: 0.2 }, brass)
      p.box({ x: -0.18, y: -0.14, z: 0.34, w: 0.36, d: 0.28, h: 0.4 }, copper)
      p.disc({ x: -0.18, y: -0.14, z: 0.34, w: 0.36, d: 0.28, h: 0.4 }, 'g', 0.5, 0.2, 0.09, '!#ffd27a')
      p.box({ x: -0.13, y: -0.11, z: 0.76, w: 0.26, d: 0.22, h: 0.22 }, brass)
      p.rect({ x: -0.13, y: -0.11, z: 0.76, w: 0.26, d: 0.22, h: 0.22 }, 'g', 0.15, 0.08, 0.85, 0.15, '!#fff0c4')
      p.line([p.at(0, 0, 0.98), p.at(0, 0, 1.12)], '#b07f30', 0.03)
      p.dot(0, 0, 1.14, 0.04, '#d9824f')
      return
    case 'bassin':
      p.box({ x: -0.6, y: -0.4, z: 0, w: 1.2, d: 0.8, h: 0.1 }, stone)
      p.floor(-0.52, -0.32, 1.04, 0.64, '#79b8c4', 0.1)
      for (const [x, y] of [[-0.2, 0], [0.2, -0.12], [0.3, 0.16]] as const) p.pad(x, y, 0.11, 0.09, '#5d9a62')
      return
    case 'verger':
      for (const [x, y] of [[-0.9, -0.2], [0, -0.2], [0.9, -0.2]] as const) {
        tree(p, x, y, 0.95)
        for (const [a, b] of [[-0.12, 0.62], [0.1, 0.7], [0.04, 0.48], [-0.04, 0.78]] as const) {
          const [sx, sy] = p.at(x, y, b)
          p.c.fillStyle = p.ink('#e2603f')
          p.c.beginPath()
          p.c.arc(sx + a * p.u, sy, 0.045 * p.u, 0, TAU)
          p.c.fill()
        }
      }
      return
    case 'neige':
      p.ball(0, 0, 0.18, 0.2, '#cfdfe6', '#ffffff')
      p.ball(0, 0, 0.46, 0.14, '#cfdfe6', '#ffffff')
      p.ball(0, 0, 0.67, 0.1, '#cfdfe6', '#ffffff')
      p.line([p.at(-0.1, 0.1, 0.75), p.at(0.1, -0.1, 0.75)], '#33231a', 0.05)
      return
    case 'feux':
      for (const [x, y] of [[-0.15, 0], [0.1, -0.1], [0.12, 0.15]] as const) {
        p.tube(x, y, 0, 0.07, 0.35, copper)
        p.cone(x, y, 0.35, 0.09, 0.16, '#e2b355', '#b07f30')
      }
      return
    case 'oiseaux':
    case 'dirigeable':
    case 'aurore':
  }
}
export function stall(p: Pen, x: number, y: number, n: number) {
  const stripes = [['#d9824f', '#fbe9cd'], ['#4f7a74', '#fbe9cd'], ['#e2b355', '#fbe9cd'], ['#a8485a', '#fbe9cd']][n % 4]!
  const [w, d] = [0.8, 0.6]
  for (const [a, b] of [[0.04, 0.04], [w - 0.04, 0.04]] as const) p.line([p.at(x + a, y + b), p.at(x + a, y + b, 0.8)], '#6b4a34', 0.04)
  p.box({ x: x + 0.06, y: y + 0.18, z: 0, w: w - 0.12, d: d - 0.24, h: 0.3 }, wood)
  for (let i = 0; i < 6; i++) p.dot(x + 0.14 + (i % 3) * 0.24, y + 0.28 + Math.floor(i / 3) * 0.14, 0.36, 0.06, ['#e2603f', '#f5d487', '#8fb95a'][(i + n) % 3]!)
  for (const [a, b] of [[0.04, d - 0.04], [w - 0.04, d - 0.04]] as const) p.line([p.at(x + a, y + b), p.at(x + a, y + b, 0.62)], '#6b4a34', 0.04)
  for (let i = 0; i < 6; i++) p.poly([p.at(x + (w * i) / 6, y - 0.03, 0.85), p.at(x + (w * (i + 1)) / 6, y - 0.03, 0.85), p.at(x + (w * (i + 1)) / 6, y + d + 0.08, 0.6), p.at(x + (w * i) / 6, y + d + 0.08, 0.6)], stripes[i % 2]!)
}
