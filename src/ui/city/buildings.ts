/**
 * Les bâtiments de la Cité des machines, chacun sur un terrain de 3 × 3. Chaque niveau change quelque chose :
 * un étage, une cheminée, un silo, une verrière. `draw` est peint d'avance sur l'ordinateur (voir `scripts/ville`),
 * `live` pose à chaque image ce qui bouge.
 */
import type { BuildingId } from '../../domain/schema'
import { randomFrom } from '../../planning/city-random'
import type { Brush } from './brush'
import { brass, brick, copper, cream, glass, iron, roofs, stone, verdigris, windowDark, windowLit, wood } from './palette'
import type { Block, Faces, Pen } from './pen'
import { crates, flag, lamp, pine, smoke, stall, tree, vault } from './props'

export interface Look {
  level: number
  /** Chauffé, ou en marche. */
  lit: boolean
  broken: boolean
  seed: number
}
export interface Model {
  height: (level: number) => number
  draw: (p: Pen, look: Look) => void
  live?: (p: Brush, look: Look, t: number) => void
}
/** Au-delà, le dessin ne change plus. */
export const LAST_LOOK = 12

/** Croissance qui ralentit : les premiers niveaux se voient de loin, les suivants enrichissent. */
const grow = (level: number, most: number, per: number) => most * (1 - Math.exp((-(level - 1) * per) / most))
const windows = ({ lit, seed }: Look) => {
  const random = randomFrom(`fenetres:${seed}`)
  return () => (lit && random() < 0.8 ? windowLit : windowDark)
}
const base = (p: Pen, color: Faces = stone) => p.box({ x: 0.1, y: 0.1, z: 0, w: 2.8, d: 2.8, h: 0.07 }, color)
const trim = (p: Pen, b: Block, v: number, thick = 0.07) => {
  p.rect(b, 'g', 0, v, 1, v + thick, '#e2b355')
  p.rect(b, 'd', 0, v, 1, v + thick, '#b07f30')
}
const foot = (p: Pen, b: Block) => {
  p.rect(b, 'g', 0, 0, 1, 0.1, '#6b4a34')
  p.rect(b, 'd', 0, 0, 1, 0.1, '#4c3425')
}

// Immeuble

const FLOOR = 0.6
const skins = [brick, cream, copper]
const floorsOf = (level: number) => Math.min(8, 1 + level)
const wingFloors = (level: number) => Math.min(6, level - 1)
const immeuble: Model = {
  height: (l) => floorsOf(l) * FLOOR + 2.2,
  draw(p, look) {
    const { level, seed } = look
    const light = windows(look)
    const skin = skins[seed % 3]!
    base(p)
    const main = { x: 0.3, y: 0.3, z: 0.07, w: 1.75, d: 2.3, h: floorsOf(level) * FLOOR + 0.12 }
    p.box(main, skin)
    foot(p, main)
    for (let f = 0; f < floorsOf(level); f++) {
      const v = 0.12 + f * FLOOR
      p.arches(main, 'g', 3, v + 0.08, 0.22, light)
      p.arches(main, 'd', 4, v + 0.08, 0.22, light)
      if (level >= 6 && f > 0) {
        p.rect(main, 'g', 0.06, v, 0.94, v + 0.035, '#e2b355')
        p.rect(main, 'd', 0.06, v, 0.94, v + 0.035, '#b07f30')
      }
    }
    p.rect(main, 'g', 0.4, 0, 0.6, 0.4, '#4c3425')
    if (level >= 2) trim(p, main, main.h - 0.08)
    top(p, main, level, seed, look.lit)
    if (level >= 3) {
      const wing = { x: 2.05, y: 0.75, z: 0.07, w: 0.72, d: 1.6, h: wingFloors(level) * FLOOR }
      p.box(wing, skins[(seed + 1) % 3]!)
      foot(p, wing)
      for (let f = 0; f < wingFloors(level); f++) {
        p.arches(wing, 'g', 1, 0.16 + f * FLOOR, 0.2, light, 0.2)
        p.arches(wing, 'd', 3, 0.16 + f * FLOOR, 0.2, light)
      }
      if (level >= 9) {
        p.box({ ...wing, z: wing.z + wing.h, h: 0.08 }, brass)
        for (const y of [1, 1.5, 2]) tree(p, 2.4, y, 0.55, wing.z + wing.h + 0.08)
      } else p.roof(wing.x, wing.y, wing.z + wing.h, wing.w, wing.d, 0.32, 'y', roofs.vert, 0.06)
    }
    if (level >= 4) tree(p, 2.55, 2.65, 0.6)
    if (level >= 7) tree(p, 0.5, 2.75, 0.5)
  },
  live(p, { level, lit, seed }, t) {
    if (lit) smoke(p, 0.72, 0.62, floorsOf(level) * FLOOR + 1.25, t, 0.45, '#f3e6cf', seed)
    if (level >= 12) flag(p, 1.17, 1.45, floorsOf(level) * FLOOR + 1.9, t, '#4f7a74')
  },
}
function top(p: Pen, b: Block, level: number, seed: number, lit: boolean) {
  const z = b.z + b.h
  const chimney = () => {
    p.box({ x: 0.6, y: 0.5, z, w: 0.24, d: 0.24, h: 0.98 }, brick)
    p.box({ x: 0.57, y: 0.47, z: z + 0.98, w: 0.3, d: 0.3, h: 0.07 }, brass)
  }
  if (level < 5) {
    chimney()
    return p.roof(b.x, b.y, z, b.w, b.d, 0.62, seed % 2 ? 'y' : 'x', seed % 3 === 1 ? roofs.rouge : roofs.vert)
  }
  if (level < 9) {
    chimney()
    p.mansard({ ...b, x: b.x - 0.06, y: b.y - 0.06, w: b.w + 0.12, d: b.d + 0.12, z, h: 0.6 }, 0.3, { g: '#5c8a83', d: '#3f6660', t: '#6b9a92' })
    const roofline = { ...b, z, w: b.w - 0.14, d: b.d - 0.14, x: b.x, y: b.y }
    p.arches(roofline, 'g', 2, 0.08, 0.16, lit ? windowLit : windowDark, 0.2)
    p.arches(roofline, 'd', 3, 0.08, 0.16, lit ? windowLit : windowDark, 0.16)
    if (level >= 7) p.line([p.at(b.x + 0.3, b.y + b.d - 0.3, z + 0.62), p.at(b.x + b.w - 0.3, b.y + b.d - 0.3, z + 0.62), p.at(b.x + b.w - 0.3, b.y + 0.3, z + 0.62)], '#e2b355', 0.06)
    return
  }
  // Toit-terrasse : verrière, puis coupole dorée.
  p.box({ x: b.x - 0.07, y: b.y - 0.07, z, w: b.w + 0.14, d: b.d + 0.14, h: 0.12 }, brass)
  chimney()
  const house = { x: b.x + 0.55, y: b.y + 0.55, z: z + 0.12, w: 0.95, d: 1.3, h: 0.5 }
  p.box(house, glass)
  p.roof(house.x, house.y, house.z + house.h, house.w, house.d, 0.3, 'y', roofs.verre, 0.05)
  if (level >= 11) {
    p.tube(b.x + 0.85, b.y + 1.15, z + 0.75, 0.36, 0.22, brass)
    p.ball(b.x + 0.85, b.y + 1.15, z + 1.05, 0.34, '#d9a441', '#f5d487')
  }
}

// Étable

const barnHeight = (level: number) => 0.85 + grow(level, 0.7, 0.09)
const siloCount = (level: number) => Math.min(3, 1 + Math.floor(level / 3))
const siloHeight = (level: number) => 1.1 + grow(level, 1.4, 0.15)
const etable: Model = {
  height: () => 3.4,
  draw(p, look) {
    const { level, lit } = look
    p.floor(0.1, 0.1, 2.8, 2.8, '#7f9152')
    p.floor(0.15, 1.95, 2.7, 0.9, '#8fa35c')
    const barn = { x: 0.25, y: 0.25, z: 0, w: 1.75, d: 1.4, h: barnHeight(level) }
    p.box(barn, { g: '#a8452f', d: '#7d2f22' })
    for (const a of [0.2, 0.4, 0.6, 0.8]) p.line([p.wall(barn, 'g')(a, 0), p.wall(barn, 'g')(a, barn.h)], '#8a3525', 0.02)
    p.arches(barn, 'g', 3, 0.35, 0.16, lit ? windowLit : windowDark, 0.12)
    p.rect(barn, 'd', 0.28, 0, 0.72, 0.62, lit ? windowLit : '#4c2a1c')
    p.line([p.wall(barn, 'd')(0.28, 0), p.wall(barn, 'd')(0.5, 0.62), p.wall(barn, 'd')(0.72, 0)], '#efd6ae', 0.04)
    p.roof(barn.x, barn.y, barn.h, barn.w, barn.d, 0.7, 'x', level >= 4 ? roofs.vert : roofs.brun)
    if (level >= 6) for (const x of [0.6, 1.25]) {
      p.box({ x, y: 0.78, z: barn.h + 0.62, w: 0.24, d: 0.24, h: 0.2 }, brass)
      p.pyramid(x, 0.78, barn.h + 0.82, 0.24, 0.24, 0.18, '#6b9a92', '#3f6660', 0.03)
    }
    for (let k = 0; k < siloCount(level); k++) {
      const y = 0.45 + k * 0.62
      p.tube(2.45, y, 0, 0.26, siloHeight(level), copper)
      p.tube(2.45, y, siloHeight(level) * 0.55, 0.265, 0.07, brass)
      p.cone(2.45, y, siloHeight(level), 0.29, 0.34, '#6b9a92', '#3f6660')
    }
    if (level >= 2) for (const [x, y] of [[0.5, 1.85], [0.95, 1.85]] as const) p.tube(x, y, 0, 0.16, 0.2, { g: '#e2b355', d: '#b98a35', t: '#f3d27e' })
    if (level >= 5) {
      const house = { x: 0.25, y: 2.12, z: 0.06, w: 1.15, d: 0.62, h: 0.38 }
      p.box({ x: 0.2, y: 2.07, z: 0, w: 1.25, d: 0.72, h: 0.08 }, verdigris)
      for (const k of [0.2, 0.5, 0.8]) p.dot(house.x + house.w * k, house.y + 0.4, 0.26, 0.15, '#5d9a62')
      p.box(house, { g: '#cfeed8', d: '#a5d0b8' })
      p.roof(house.x, house.y, 0.44, house.w, house.d, 0.26, 'x', roofs.verre, 0.04)
    }
    const fence = (from: [number, number], to: [number, number]) => {
      for (const z of [0.12, 0.24]) p.line([p.at(...from, z), p.at(...to, z)], '#c79a63', 0.035)
      for (let i = 0; i <= 5; i++) {
        const [x, y] = [from[0] + ((to[0] - from[0]) * i) / 5, from[1] + ((to[1] - from[1]) * i) / 5]
        p.line([p.at(x, y), p.at(x, y, 0.3)], '#94522f', 0.045)
      }
    }
    fence([2.85, 2], [2.85, 2.85])
    fence([level >= 5 ? 1.5 : 0.15, 2.87], [2.85, 2.87])
  },
  live(p, { level, broken }, t) {
    const n = broken ? 0 : Math.min(4, 1 + Math.floor((level + 1) / 2))
    for (let k = 0; k < n; k++) {
      const wide = level >= 5 ? 0.9 : 2
      const x = 2.55 - ((k * 0.61) % wide) - 0.12 * Math.sin(t * 0.25 + k * 2)
      p.stamp(`vache:${k % 2}${Number(Math.sin(t * 0.8 + k * 1.7) > 0.3)}`, x, 2.25 + ((k * 0.37) % 0.5))
    }
  },
}
export function cow(p: Pen, x: number, y: number, grazing: boolean, n: number) {
  const coat = n % 2 ? '#8a5a3c' : '#f3e6d3'
  p.pad(x, y, 0, 0.14, '#000000', 0.16)
  for (const [a, b] of [[-0.09, 0.05], [0.09, 0.05], [-0.09, -0.04], [0.09, -0.04]] as const) p.line([p.at(x + a, y + b), p.at(x + a, y + b, 0.14)], '#4c3425', 0.035)
  p.box({ x: x - 0.14, y: y - 0.07, z: 0.12, w: 0.28, d: 0.14, h: 0.14 }, { g: coat, d: n % 2 ? '#6c432b' : '#d5c2a6', t: n % 2 ? '#a06e4b' : '#ffffff' })
  const z = grazing ? 0.05 : 0.22
  p.box({ x: x + 0.14, y: y - 0.045, z, w: 0.1, d: 0.09, h: 0.1 }, { g: coat, d: '#d9a08a', t: coat })
}

// Fonderie

const hallHeight = (level: number) => 1.05 + grow(level, 0.9, 0.12)
const stackCount = (level: number) => Math.min(4, 1 + Math.floor(level / 2))
const stackHeight = (level: number) => 1.35 + grow(level, 1.6, 0.18)
const fonderie: Model = {
  height: (l) => hallHeight(l) + stackHeight(l) + 0.6,
  draw(p, look) {
    const { level, lit } = look
    const light = windows(look)
    base(p, { g: '#6b4a34', d: '#4c3425', t: '#8f7356' })
    const b = { x: 0.2, y: 0.25, z: 0.07, w: 2.55, d: 1.85, h: hallHeight(level) }
    for (let i = 0; i < stackCount(level); i++) {
      const x = 0.55 + i * 0.6
      p.tube(x, 0.5, b.h, 0.19, stackHeight(level), brick, 0.14)
      p.tube(x, 0.5, b.h + stackHeight(level), 0.19, 0.12, brass)
    }
    p.box(b, brick)
    foot(p, b)
    trim(p, b, b.h - 0.09, 0.09)
    p.arches(b, 'g', 5, 0.2, 0.3, light)
    p.arches(b, 'd', 1, 0, 0.45, lit ? '!#ff9a3c' : '#4c2a1c', 0.24)
    if (lit) p.arches(b, 'd', 1, 0, 0.26, '!#ffe08a', 0.36)
    const step = b.w / 3
    for (let i = 0; i < 3; i++) {
      const x = b.x + i * step
      const z = b.z + b.h
      p.poly([p.at(x, b.y + b.d, z), p.at(x + step, b.y + b.d, z), p.at(x + step, b.y + b.d, z + 0.46)], '#cf8152')
      p.poly([p.at(x, b.y, z), p.at(x, b.y + b.d, z), p.at(x + step, b.y + b.d, z + 0.46), p.at(x + step, b.y, z + 0.46)], '#4f7a74')
      p.poly([p.at(x + step, b.y, z), p.at(x + step, b.y + b.d, z), p.at(x + step, b.y + b.d, z + 0.46), p.at(x + step, b.y, z + 0.46)], lit ? windowLit : '#7a5c42')
    }
    // Lingots : la réserve grossit avec le niveau.
    const stock = Math.min(9, level + 1)
    for (let i = 0; i < stock; i++) {
      const row = Math.floor(i / 4)
      p.box({ x: 0.35 + (i % 4) * 0.34 + row * 0.17, y: 2.42, z: 0.07 + row * 0.12, w: 0.28, d: 0.26, h: 0.12 }, { g: '#c9a86a', d: '#97763d', t: '#ecd29a' })
    }
    if (level >= 5) {
      p.box({ x: 2.05, y: 2.25, z: 0.07, w: 0.5, d: 0.5, h: 0.16 }, iron)
      p.tube(2.3, 2.5, 0.23, 0.17, 0.26, copper, 0.24)
      p.pad(2.3, 2.5, 0.5, 0.19, lit ? '!#ffb54a' : '#6b4a34')
    }
    if (level >= 8) {
      p.line([p.at(1.85, 2.8, 0.07), p.at(1.85, 2.8, 1.5), p.at(2.75, 2.8, 1.5), p.at(2.75, 2.8, 0.07)], '#b07f30', 0.09)
      p.line([p.at(2.3, 2.8, 1.5), p.at(2.3, 2.5, 0.75)], '#4c3425', 0.04)
    }
  },
  live(p, { level, lit, broken }, t) {
    const b = { x: 0.2, y: 0.25, z: 0.07, w: 2.55, d: 1.85, h: 0 }
    const turn = lit && !broken ? t * 0.7 : 0.4
    const v = hallHeight(level) - 0.4
    p.cog(b, 0.68, v, 0.3, turn, 'roue:0')
    p.cog(b, 0.487, v + 0.06, 0.2, -turn * (10 / 7) + 0.25, 'roue:1')
    if (lit && !broken) for (let i = 0; i < stackCount(level); i++) smoke(p, 0.55 + i * 0.6, 0.5, hallHeight(level) + stackHeight(level) + 0.15, t, 0.75, '#cdbfae', i)
    // Étincelles à la porte du four.
    if (lit && !broken) for (let i = 0; i < 7; i++) {
      const age = (t * 0.55 + i * 0.143) % 1
      p.dot(2.85 + age * 0.5, 1.2 + 0.35 * Math.sin(i * 2.4) * (0.4 + age), 0.25 + age * 0.9 - age * age * 0.75, 0.032 * (1.2 - age), i % 2 ? '!#ffd27a' : '!#ff9a3c', 1 - age * age)
    }
  },
}

// Gare

const gareHeight = (level: number) => 0.85 + grow(level, 0.7, 0.1)
const gare: Model = {
  height: (l) => 3.2 + grow(l, 1.2, 0.15),
  draw(p, look) {
    const { level, lit } = look
    const light = windows(look)
    base(p, { g: '#8d7a68', d: '#6b5b4d', t: '#c7ab86' })
    const h = gareHeight(level)
    if (level >= 6) tower(p, 0.3, 0.3, h + 1.3, lit)
    const b = { x: 0.25, y: 0.45, z: 0.07, w: 2.45, d: 1.5, h }
    p.box(b, cream)
    foot(p, b)
    trim(p, b, h - 0.08)
    p.arches(b, 'g', 5, 0, 0.42, light)
    p.arches(b, 'd', 2, 0, 0.42, light, 0.12)
    vault(p, { x: b.x - 0.05, y: b.y - 0.05, z: b.z + h, w: b.w + 0.1, d: b.d + 0.1 }, 0.62, level >= 3 ? '#d5eddb' : '#5c8a83', level >= 3 ? '#8fbda4' : '#365853', '#dcb98c', '#e2b355')
    const end = { ...b, z: b.z + h, h: 0.6 }
    p.disc(end, 'd', 0.5, 0.26, 0.21, '#e2b355')
    p.disc(end, 'd', 0.5, 0.26, 0.16, '!#fff3d3')
    p.line([p.wall(end, 'd')(0.5, 0.26), p.wall(end, 'd')(0.5, 0.38)], '#4c3425', 0.03)
    p.line([p.wall(end, 'd')(0.5, 0.26), p.wall(end, 'd')(0.57, 0.22)], '#4c3425', 0.03)
    // Quai couvert.
    if (level >= 2) {
      for (const x of [0.4, 1.2, 2, 2.7]) p.line([p.at(x, 2.45, 0.07), p.at(x, 2.45, 0.72)], '#b07f30', 0.06)
      p.poly([p.at(0.25, 1.98, 0.86), p.at(2.85, 1.98, 0.86), p.at(2.85, 2.6, 0.7), p.at(0.25, 2.6, 0.7)], '#5c8a83')
      p.line([p.at(0.25, 2.6, 0.7), p.at(2.85, 2.6, 0.7)], '#e2b355', 0.06)
    }
    crates(p, 0.4, 2.45, Math.min(5, level), copper)
    if (level >= 4) lamp(p, 2.75, 2.75, lit, true)
  },
  live(p, { level }, t) {
    flag(p, 2.68, 0.48, gareHeight(level) + 0.12, t)
  },
}
function tower(p: Pen, x: number, y: number, h: number, lit: boolean) {
  const b = { x, y, z: 0.07, w: 0.62, d: 0.62, h }
  p.box(b, brick)
  p.arches(b, 'g', 1, h - 0.75, 0.3, lit ? windowLit : windowDark, 0.2)
  p.arches(b, 'd', 1, h - 0.75, 0.3, lit ? windowLit : windowDark, 0.2)
  p.box({ x: x - 0.05, y: y - 0.05, z: h + 0.07, w: 0.72, d: 0.72, h: 0.08 }, brass)
  p.pyramid(x, y, h + 0.15, 0.62, 0.62, 0.75, '#6b9a92', '#3f6660')
}

// Chaufferie

const tankCount = (level: number) => Math.min(3, 1 + Math.floor((level - 1) / 3))
const tankSpots = [[0.85, 1.15], [2.05, 1.05], [1.95, 2.15]] as const
const tankSize = (level: number) => 0.42 + grow(level, 0.16, 0.03)
const chaudiere: Model = {
  height: (l) => 3.1 + grow(l, 0.9, 0.12),
  draw(p, { level, lit }) {
    base(p, { g: '#4f7a74', d: '#365853', t: '#7d8f80' })
    const h = 1.7 + grow(level, 0.9, 0.12)
    p.tube(0.5, 0.45, 0.07, 0.22, h, brick, 0.16)
    p.tube(0.5, 0.45, 0.07 + h, 0.21, 0.12, brass)
    const r = tankSize(level)
    const top = 0.4 + r * 2.15
    const tank = (x: number, y: number) => {
      p.tube(x, y, 0.07, r * 1.02, 0.28, verdigris)
      const [a, b] = p.at(x, y, 0.33 + r)
      const R = r * p.u * 1.16
      const { c } = p
      c.fillStyle = p.ink(copper.g)
      c.beginPath()
      c.arc(a, b, R, 0, Math.PI * 2)
      c.fill()
      c.fillStyle = p.ink(copper.d)
      c.beginPath()
      c.arc(a, b, R, -Math.PI / 2, Math.PI / 2)
      c.quadraticCurveTo(a + R * 0.7, b, a, b - R)
      c.fill()
      c.lineWidth = 0.1 * p.u
      c.strokeStyle = p.ink('#e2b355')
      c.beginPath()
      c.moveTo(a - R * 0.98, b)
      c.quadraticCurveTo(a, b + R * 0.62, a + R * 0.98, b)
      c.stroke()
      c.lineWidth = 0.08 * p.u
      c.strokeStyle = p.ink('#f7c9a4')
      c.beginPath()
      c.moveTo(a - R * 0.6, b - R * 0.35)
      c.quadraticCurveTo(a - R * 0.42, b - R * 0.68, a - R * 0.1, b - R * 0.78)
      c.stroke()
      p.mass(x, y, 0.33 + r, r * 1.1)
      if (p.kit) {
        const shine = c.createRadialGradient(a - R * 0.3, b - R * 0.4, 0, a, b, R)
        shine.addColorStop(0, `rgb(255 240 214 / ${0.5 - 0.3 * p.kit.light.night})`)
        shine.addColorStop(0.5, 'rgb(255 240 214 / 0)')
        shine.addColorStop(1, 'rgb(14 9 18 / 0.45)')
        c.fillStyle = shine
        c.beginPath()
        c.arc(a, b, R, 0, Math.PI * 2)
        c.fill()
      }
      p.tube(x, y, 0.33 + r * 2.05, 0.09, 0.28, brass)
      const [u, v] = p.at(x, y, 0.33 + r * 0.95)
      c.fillStyle = p.ink(lit ? windowLit : windowDark)
      c.beginPath()
      c.arc(u - R * 0.28, v + R * 0.12, 0.09 * p.u, 0, Math.PI * 2)
      c.fill()
    }
    for (const [x, y] of tankSpots.slice(0, tankCount(level))) tank(x, y)
    const pipe = tankSpots.slice(0, tankCount(level)).flatMap(([x, y], i) => (i === 0 ? [p.at(0.5, 0.45, 1.3), p.at(0.5, 0.45, top + 0.18), p.at(x, y, top + 0.18)] : [p.at(x, y, top + 0.18)]))
    p.line(pipe, '#8a5a24', 0.17)
    p.line(pipe, '#e2b355', 0.11)
    // Charbon.
    p.box({ x: 0.3, y: 2.05, z: 0.07, w: 0.9, d: 0.65, h: 0.2 }, wood)
    for (const [x, y, s] of [[0.55, 2.3, 0.16], [0.85, 2.3, 0.18], [0.72, 2.48, 0.15]] as const) p.ball(x, y, 0.3, s, '#2a2320', '#4a403a')
    if (level >= 5) {
      p.line([p.at(1.35, 2.75, 0.07), p.at(1.35, 2.75, 0.75)], '#b07f30', 0.07)
      p.dot(1.35, 2.75, 0.85, 0.18, '#e2b355')
      p.dot(1.35, 2.75, 0.85, 0.13, '!#fff3d3')
    }
  },
  live(p, { level, lit, broken }, t) {
    if (!lit || broken) return
    smoke(p, 0.5, 0.45, 1.95 + grow(level, 0.9, 0.12), t, 0.85, '#e9dfd0', 2)
    tankSpots.slice(0, tankCount(level)).forEach(([x, y], i) => {
      if ((t * 0.4 + i * 0.37) % 1 < 0.35) smoke(p, x, y, 0.75 + tankSize(level) * 2.05, t * 2, 0.3, '#ffffff', i)
    })
    if (level >= 5) {
      const [a, b] = p.at(1.35, 2.75, 0.85)
      const turn = -Math.PI / 2 + Math.sin(t * 0.9) * 0.9
      p.line([[a, b], [a + Math.cos(turn) * 0.1 * p.u, b + Math.sin(turn) * 0.1 * p.u]], '#4c3425', 0.03)
    }
  },
}

// Entrepôt

const storeHeight = (level: number) => 0.95 + grow(level, 1.1, 0.13)
const entrepot: Model = {
  height: (l) => storeHeight(l) + 2,
  draw(p, look) {
    const { level } = look
    const lit = { ...look, lit: true }
    const light = windows(lit)
    base(p)
    const b = { x: 0.25, y: 0.25, z: 0.07, w: 2.35, d: 1.65, h: storeHeight(level) }
    p.box(b, brick)
    foot(p, b)
    for (const a of [0, 0.32, 0.64, 0.96]) p.rect(b, 'g', a, 0, a + 0.04, b.h, '#cf8152')
    p.arches(b, 'g', 3, 0, 0.42, '#5a3424', 0.06)
    if (b.h > 1.2) p.arches(b, 'g', 3, 0.72, 0.12, light, 0.06)
    p.arches(b, 'd', 1, 0, 0.5, '#4c3425', 0.25)
    trim(p, b, b.h - 0.08)
    vault(p, { x: b.x - 0.06, y: b.y - 0.06, z: b.z + b.h, w: b.w + 0.12, d: b.d + 0.12 }, 0.52, '#6b9a92', '#3f6660', '#cf8152', '#e2b355')
    crates(p, 0.4, 2.15, Math.min(10, 1 + level))
    if (level >= 5) for (const [x, y] of [[1.65, 2.35], [1.95, 2.35], [1.8, 2.62]] as const) p.tube(x, y, 0.07, 0.13, 0.3, copper)
    if (level >= 4) {
      p.line([p.at(2.75, 2.2, 0.07), p.at(2.75, 2.2, 2)], '#b07f30', 0.1)
      p.line([p.at(2.75, 2.2, 1.95), p.at(1.5, 2.2, 1.95)], '#e2b355', 0.08)
      p.line([p.at(2.75, 2.2, 1.5), p.at(2.2, 2.2, 1.95)], '#b07f30', 0.05)
    }
  },
  live(p, { level }, t) {
    if (level < 4) return
    const x = 1.95 + 0.4 * Math.sin(t * 0.35)
    const z = 1.05 + 0.35 * Math.sin(t * 0.5 + 1)
    p.line([p.at(x, 2.2, 1.93), p.at(x, 2.2, z + 0.24)], '#4c3425', 0.03)
    p.stamp('caisse', x, 2.2, z)
  },
}

// Parc

const parkTrees = [[0.45, 0.45], [1.5, 0.4], [2.55, 0.5], [0.4, 1.5], [2.6, 1.5], [0.45, 2.55], [2.55, 2.55], [1, 0.75], [2.05, 0.8], [1.5, 2.65]] as const
const parc: Model = {
  height: () => 2.4,
  draw(p, { level, seed }) {
    p.box({ x: 0.1, y: 0.1, z: 0, w: 2.8, d: 2.8, h: 0.06 }, { g: '#8d7a68', d: '#6b5b4d', t: '#6f9a5a' })
    p.floor(1.3, 0.1, 0.4, 2.8, '#d3b98c', 0.06)
    p.floor(0.1, 1.3, 2.8, 0.4, '#d3b98c', 0.06)
    p.pad(1.5, 1.5, 0.065, 0.62, '#d3b98c')
    const list = parkTrees.slice(0, Math.min(10, 3 + level)).map(([x, y], i) => ({ x, y, pine: (i + seed) % 3 === 0 }))
    const front = (x: number, y: number) => x + y > 3
    const plant = (t: (typeof list)[number]) => (t.pine ? pine(p, t.x, t.y, 1) : tree(p, t.x, t.y, 0.95))
    list.filter((t) => !front(t.x, t.y)).sort((a, b) => a.x + a.y - b.x - b.y).forEach(plant)
    if (level >= 2) for (let i = 0; i < 14; i++) p.dot([0.85, 2.15][i % 2]! + 0.28 * Math.cos(i * 2.1), [0.95, 2.1][(i >> 1) % 2]! + 0.24 * Math.sin(i * 2.1), 0.12, 0.05, ['#efa574', '#f5d487', '#e58a9a'][i % 3]!)
    if (level >= 6) {
      p.tube(1.5, 1.5, 0.06, 0.52, 0.12, stone)
      for (let i = 0; i < 6; i++) {
        const [x, y] = [1.5 + 0.42 * Math.cos(i * 1.047 + 0.3), 1.5 + 0.42 * Math.sin(i * 1.047 + 0.3)]
        p.line([p.at(x, y, 0.18), p.at(x, y, 0.88)], '#e2b355', 0.05)
      }
      p.cone(1.5, 1.5, 0.88, 0.6, 0.5, '#6b9a92', '#3f6660')
      if (level >= 9) p.ball(1.5, 1.5, 1.45, 0.13, '#d9a441', '#f5d487')
    } else {
      p.tube(1.5, 1.5, 0.06, 0.46, 0.13, stone)
      p.pad(1.5, 1.5, 0.19, 0.38, '#79b8c4')
      if (level >= 3) p.tube(1.5, 1.5, 0.19, 0.08, 0.32, brass)
    }
    for (const [x, y] of [[0.75, 1.15], [1.85, 1.15]] as const) p.box({ x, y, z: 0.12, w: 0.38, d: 0.12, h: 0.05 }, copper)
    list.filter((t) => front(t.x, t.y)).sort((a, b) => a.x + a.y - b.x - b.y).forEach(plant)
  },
  live(p, { level }, t) {
    if (level >= 3 && level < 6) jets(p, 1.5, 1.5, 0.5, t)
  },
}
export function jets(p: Brush, x: number, y: number, z: number, t: number) {
  const [a, b] = p.at(x, y, z)
  for (let i = 0; i < 24; i++) {
    const age = (t * 0.9 + i / 24) % 1
    const way = (i % 6) * 1.047
    p.blob(a + Math.cos(way) * age * 0.36 * p.u, b - (age * 0.9 - age * age * 1.35) * 0.62 * p.u + Math.sin(way) * age * 0.18 * p.u, 0.035 * p.u, '!#d8f1f4', 0.85 * (1 - age * 0.5))
  }
}
/** Roues dentées peintes à plat, puis posées sur leur façade : dents, couleur, creux. */
export const cogs = [[10, '#e2b355', '#87452a'], [7, '#d9824f', '#87452a'], [9, '#f5d487', '#5a3020']] as const

// Atelier

const shopHeight = (level: number) => 0.85 + grow(level, 0.8, 0.1)
const atelier: Model = {
  height: (l) => shopHeight(l) + 2.1,
  draw(p, look) {
    const { level, lit } = look
    const light = windows(look)
    base(p, { g: '#6b4a34', d: '#4c3425', t: '#a08160' })
    const b = { x: 0.3, y: 0.3, z: 0.07, w: 1.8, d: 1.6, h: shopHeight(level) }
    p.tube(0.7, 0.6, b.h, 0.13, 1.05, brick, 0.1)
    p.tube(0.7, 0.6, b.h + 1.05, 0.14, 0.08, brass)
    p.box(b, copper)
    foot(p, b)
    p.arches(b, 'g', 3, 0.12, 0.3, light)
    p.arches(b, 'd', 2, 0, 0.36, light, 0.14)
    p.roof(b.x, b.y, b.z + b.h, b.w, b.d, 0.62, 'x', roofs.vert)
    if (level >= 3) {
      const wing = { x: 2.1, y: 0.55, z: 0.07, w: 0.65, d: 1.1, h: 0.62 + grow(level, 0.5, 0.08) }
      p.box(wing, brick)
      p.arches(wing, 'd', 2, 0.1, 0.22, light)
      p.arches(wing, 'g', 1, 0.1, 0.22, light, 0.18)
      p.roof(wing.x, wing.y, wing.z + wing.h, wing.w, wing.d, 0.3, 'y', roofs.brun, 0.05)
    }
    // Établi et pièces détachées.
    p.box({ x: 0.45, y: 2.25, z: 0.07, w: 0.8, d: 0.34, h: 0.26 }, wood)
    for (let i = 0; i < Math.min(5, level); i++) p.tube(1.55 + (i % 3) * 0.42, 2.3 + Math.floor(i / 3) * 0.35, 0.07, 0.16, 0.08, i % 2 ? copper : brass)
    if (level >= 6) {
      p.line([p.at(2.75, 2.75, 0.07), p.at(2.75, 2.75, 1.4), p.at(2, 2.35, 1.7)], '#b07f30', 0.09)
      p.line([p.at(2, 2.35, 1.7), p.at(2, 2.35, 0.9)], '#4c3425', 0.03)
    }
    if (lit) p.dot(0.85, 2.42, 0.42, 0.07, '!#ffe08a')
  },
  live(p, { level, lit, broken }, t) {
    const b = { x: 0.3, y: 0.3, z: 0.07, w: 1.8, d: 1.6, h: 0 }
    p.cog(b, 0.5, shopHeight(level) + 0.02, 0.26, lit && !broken ? t * 0.9 : 0, 'roue:2')
    if (lit && !broken) smoke(p, 0.7, 0.6, shopHeight(level) + 1.2, t, 0.5, '#f3e6cf', 1)
  },
}

// Marché

const stallSpots = [[0.25, 0.4], [1.15, 0.4], [2.05, 0.4], [0.25, 2.1], [1.15, 2.1], [2.05, 2.1]] as const
const marche: Model = {
  height: () => 2.9,
  draw(p, look) {
    const { level, lit } = look
    base(p, { g: '#8d7a68', d: '#6b5b4d', t: '#c7ab86' })
    const count = Math.min(6, 2 + Math.floor(level / 2))
    stallSpots.slice(0, Math.min(3, count)).forEach(([x, y], i) => stall(p, x, y, i))
    if (level >= 4) {
      const b = { x: 0.4, y: 1.15, z: 0.07, w: 2.1, d: 0.8, h: 0.7 + grow(level, 0.6, 0.08) }
      p.box(b, { g: lit ? '!#ffdf9a' : '#c79a63', d: '#b98a55' })
      for (let i = 0; i <= 6; i++) p.rect(b, 'g', Math.min(0.97, i / 6), 0, Math.min(1, i / 6 + 0.03), b.h, '#4f7a74')
      p.arches(b, 'd', 1, 0, 0.35, '#5a3424', 0.2)
      vault(p, { x: b.x - 0.06, y: b.y - 0.06, z: b.z + b.h, w: b.w + 0.12, d: b.d + 0.12 }, 0.42, '#d5eddb', '#8fbda4', '#dcb98c', '#e2b355')
    } else crates(p, 0.9, 1.35, 2 + level)
    stallSpots.slice(3, count).forEach(([x, y], i) => stall(p, x, y, i + 1))
    if (count < 4) crates(p, 1.4, 2.2, 3, copper)
  },
  live(p, { level }, t) {
    if (level >= 6) flag(p, 2.46, 1.55, 1.15 + grow(level, 0.6, 0.08), t, '#a8485a')
  },
}

export const models: Record<BuildingId, Model> = { immeuble, etable, fonderie, gare, chaudiere, entrepot, parc, atelier, marche }
