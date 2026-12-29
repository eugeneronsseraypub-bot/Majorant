/** Sol, rues, voie ferrée, terrains vides et tour de l'horloge. */
import { brass, brick, stone, verdigris, windowDark, windowLit } from './palette'
import type { Brush } from './brush'
import type { Block, Pen, Side } from './pen'
import { CELL, LANE, PLOT, RAIL, SIDE, STREET, type Tile } from './plan'
import { crate } from './props'

/** Hauteur du quai : l'eau est juste en dessous. */
export const DEEP = 1.15
const HALF = STREET / 2

export function edges(p: Pen, { w, d, edgeG, edgeD }: Pick<Tile, 'w' | 'd' | 'edgeG' | 'edgeD'>) {
  const b: Block = { x: 0, y: 0, z: -DEEP, w, d, h: DEEP }
  if (edgeG) {
    p.rect(b, 'g', 0, 0, 1, DEEP, '#8d7a68')
    p.arches(b, 'g', 5, 0, 0.3, '#33231a', 0.03)
    p.rect(b, 'g', 0, DEEP - 0.2, 1, DEEP - 0.06, '#e2b355')
    p.rect(b, 'g', 0, 0, 1, 0.12, '#2c3a34', 0.55)
  }
  if (edgeD) {
    p.rect(b, 'd', 0, 0, 1, DEEP, '#6b5b4d')
    p.arches(b, 'd', 5, 0, 0.3, '#33231a', 0.03)
    p.rect(b, 'd', 0, DEEP - 0.2, 1, DEEP - 0.06, '#b07f30')
    p.rect(b, 'd', 0, 0, 1, 0.12, '#2c3a34', 0.55)
  }
}

/** La chaussée existe dès le premier jour ; les travaux lui ajoutent passages piétons, puis filets de laiton. */
const lanes = ['#5d534c', '#5f5751', '#5a5652', '#504e4c'] as const
/** Une voie sur chaque bord de la dalle : avec la dalle voisine, cela fait une route à double sens. */
function road(p: Pen, w: number, d: number, look: number) {
  const color = lanes[look]!
  for (const [x, y, a, b] of [[0, 0, w, LANE], [0, d - LANE, w, LANE], [0, LANE, LANE, d - 2 * LANE], [w - LANE, LANE, LANE, d - 2 * LANE]] as const) p.floor(x, y, a, b, color)
  // Bordure du trottoir : une arête claire, une ombre dans le caniveau.
  const ring = (k: number) => [p.at(k, k), p.at(w - k, k), p.at(w - k, d - k), p.at(k, d - k), p.at(k, k)]
  p.line(ring(LANE - 0.03), '#2a2220', 0.06, 0.45)
  p.line(ring(LANE + 0.03), look >= 3 ? '#e2b355' : '#d9c4a3', 0.05, 0.9)
  // Axe pointillé, partagé avec la dalle voisine, puis passages piétons aux coins.
  for (let k = 1.9; k < w - 1.9; k += 0.72) for (const [x, y, a, b] of [[k, 0, 0.36, 0.03], [k, d - 0.03, 0.36, 0.03], [0, k, 0.03, 0.36], [w - 0.03, k, 0.03, 0.36]] as const) if (y + b <= d - 0.5 || b < 0.1) p.floor(x, y, a, b, '#efe0c2', 0, look === 0 ? 0.45 : 0.75)
  if (look === 0) return
  for (const k of [0.07, 0.24, 0.41]) for (const [x, y, along] of [[k, HALF - 0.42, 0], [k, d - HALF + 0.02, 0], [w - k - 0.09, HALF - 0.42, 0], [w - k - 0.09, d - HALF + 0.02, 0], [HALF - 0.42, k, 1], [w - HALF + 0.02, k, 1], [HALF - 0.42, d - k - 0.09, 1], [w - HALF + 0.02, d - k - 0.09, 1]] as const) p.floor(x, y, along ? 0.4 : 0.09, along ? 0.09 : 0.4, '#efe0c2', 0, 0.6)
}
const roads = ['#9a7d60', '#a68a6b', '#ab8f70', '#b39877'] as const
export const roadLook = (level: number) => (level === 0 ? 0 : level < 4 ? 1 : level < 10 ? 2 : 3)

export function drawTile(p: Pen, tile: Pick<Tile, 'kind' | 'w' | 'd' | 'edgeG' | 'edgeD'>, look: number) {
  const { w, d, kind } = tile
  edges(p, tile)
  p.floor(0, 0, w, d, roads[look]!)
  if (kind === 'rail') {
    // Passages à niveau : la chaussée continue entre les rails.
    for (const x of [0, w - LANE]) p.floor(x, 0, LANE, d, lanes[look]!)
    return rails(p, w)
  }
  road(p, w, d, look)
  if (kind === 'place') {
    p.floor(HALF, HALF, 2 * PLOT, 2 * PLOT, '#b89a78')
    p.pad(CELL / 2, CELL / 2, 0, 2.7, '#a98b69')
    p.pad(CELL / 2, CELL / 2, 0, 2.5, '#c2a684')
    for (let i = 0; i < 16; i++) p.line([p.at(CELL / 2, CELL / 2), p.at(CELL / 2 + 2.5 * Math.cos((i / 16) * Math.PI * 2), CELL / 2 + 2.5 * Math.sin((i / 16) * Math.PI * 2))], '#ae9170', 0.03)
  } else p.floor(HALF, HALF, 2 * PLOT, 2 * PLOT, '#8f7356')
}
function rails(p: Pen, w: number) {
  const y = RAIL / 2
  p.floor(LANE, y - 0.55, w - 2 * LANE, 1.1, '#8f7356')
  for (let x = LANE + 0.05; x < w - LANE - 0.1; x += 0.4) p.floor(x, y - 0.42, 0.15, 0.84, '#54392a')
  for (const k of [-0.24, 0.24]) p.line([p.at(0, y + k), p.at(w, y + k)], '#d8cbb8', 0.055)
}
/** Viaduc : la voie continue hors de l'île et se perd dans la brume. */
export function viaduct(p: Pen, length: number) {
  const y = RAIL / 2
  for (let x = 0.4; x < length; x += 2) {
    const b = { x, y: y - 0.4, z: -DEEP, w: 0.45, d: 0.8, h: DEEP - 0.22 }
    p.box(b, { g: '#8d7a68', d: '#6b5b4d' })
  }
  p.box({ x: 0, y: y - 0.55, z: -0.22, w: length, d: 1.1, h: 0.22 }, { g: '#e2b355', d: '#b07f30', t: '#7a5c42' })
  for (let x = 0.12; x < length; x += 0.4) p.floor(x, y - 0.42, 0.15, 0.84, '#54392a')
  for (const k of [-0.24, 0.24]) p.line([p.at(0, y + k), p.at(length, y + k)], '#d8cbb8', 0.055)
}

/** Banc de brume posé sur l'eau, au bout de la voie : le train y disparaît. */
export function cloud(p: Pen) {
  const puffs = [[-2.7, -0.1, 1.5], [2.6, -0.15, 1.5], [-1.5, 0.25, 1.9], [1.5, 0.2, 1.9], [0, 0.35, 2.3], [-0.7, -0.35, 1.8], [0.9, -0.4, 1.7], [0.2, 0.9, 1.5], [-1.9, 0.7, 1.1], [1.9, 0.65, 1.1]] as const
  const [a, b] = p.at(0, 0, 0)
  for (const [color, lift, strength] of [['#a9c2bd', 0, 0.75], ['#eef3e9', 0.35, 0.7]] as const) for (const [x, y, r] of puffs) {
    const [cx, cy, size] = [a + x * p.u, b - (y + lift) * p.u, r * p.u * (lift ? 0.85 : 1)]
    const g = p.c.createRadialGradient(cx, cy, 0, cx, cy, size)
    const ink = p.ink(color)
    for (const [at, k] of [[0, 1], [0.45, 0.8], [0.75, 0.3], [1, 0]] as const) g.addColorStop(at, ink.replace(')', ` / ${strength * k})`))
    p.c.fillStyle = g
    p.c.fillRect(cx - size, cy - size, size * 2, size * 2)
  }
}

export function freePlot(p: Pen) {
  p.floor(0.12, 0.12, 2.76, 2.76, '#a78862')
  p.floor(0.3, 0.3, 2.4, 2.4, '#b39670')
  for (const [x, y] of [[0.2, 0.2], [2.8, 0.2], [0.2, 2.8], [2.8, 2.8]] as const) {
    p.line([p.at(x, y), p.at(x, y, 0.34)], '#94522f', 0.07)
    p.dot(x, y, 0.36, 0.06, '#e2b355')
  }
  const rope = (a: [number, number], b: [number, number]) => p.line([p.at(...a, 0.28), p.at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0.2), p.at(...b, 0.28)], '#efd6ae', 0.03)
  rope([0.2, 0.2], [2.8, 0.2])
  rope([0.2, 0.2], [0.2, 2.8])
  rope([2.8, 0.2], [2.8, 2.8])
  rope([0.2, 2.8], [2.8, 2.8])
}
export function lockedPlot(p: Pen, seed: number) {
  p.floor(0.12, 0.12, 2.76, 2.76, '#7d6750')
  for (let i = 0; i < 9; i++) p.pad(0.5 + ((i * 1.37 + seed) % 2.1), 0.5 + ((i * 0.93 + seed * 0.7) % 2.1), 0, 0.12 + (i % 3) * 0.08, '#6b5844', 0.8)
  for (const [x, y, s] of [[0.8, 0.9, 0.24], [2.1, 1.1, 0.18], [1.4, 2.1, 0.28]] as const) p.ball(x, y, s * 0.6, s, stone.d, stone.g)
  crate(p, 2.15, 2.1)
}

// Tour de l'horloge

export const TOWER = 1.9
/** `stage` : étages gagnés par les compétences prouvées. `gold` : niveau des travaux. */
export const towerHeight = (stage: number) => 1.5 + stage * 0.85
/** Le haut se peint à part : il monte avec les étages. */
export function clockTower(p: Pen, stage: number, lit: boolean) {
  const o = -TOWER / 2
  const h = towerHeight(stage)
  p.pad(0, 0, 0, 1.55, '#8d7a68')
  p.box({ x: o - 0.2, y: o - 0.2, z: 0, w: TOWER + 0.4, d: TOWER + 0.4, h: 0.22 }, verdigris)
  const b = { x: o, y: o, z: 0.22, w: TOWER, d: TOWER, h }
  p.box(b, brick)
  const light = lit ? windowLit : windowDark
  for (let k = 0; k <= stage; k++) {
    const v = 0.15 + k * 0.85
    if (v + 0.6 > h - 0.05) break
    p.arches(b, 'g', 2, v, 0.3, light, 0.12)
    p.arches(b, 'd', 2, v, 0.3, light, 0.12)
    if (k > 0) p.box({ x: o - 0.05, y: o - 0.05, z: 0.22 + v - 0.13, w: TOWER + 0.1, d: TOWER + 0.1, h: 0.07 }, { ...brass, t: null })
  }
}
/** Cadrans et flèche, posés à la hauteur `0.22 + towerHeight(stage)`. */
export function clockHead(p: Pen, gold: number) {
  const o = -TOWER / 2
  const head = { x: o - 0.12, y: o - 0.12, z: 0, w: TOWER + 0.24, d: TOWER + 0.24, h: 1.35 }
  p.box({ ...head, z: head.z, h: 0.12 }, brass)
  const face = { x: o, y: o, z: head.z + 0.12, w: TOWER, d: TOWER, h: 1.2 }
  p.box(face, brick)
  for (const side of ['g', 'd'] as Side[]) {
    p.disc(face, side, 0.5, 0.6, 0.55, side === 'g' ? '#e2b355' : '#b07f30')
    p.disc(face, side, 0.5, 0.6, 0.45, side === 'g' ? '!#fff3d3' : '!#ecd29a')
  }
  const z = head.z + 1.32
  p.box({ ...head, z, h: 0.13 }, brass)
  p.pyramid(o, o, z + 0.13, TOWER, TOWER, 1.5, gold >= 5 ? '#e2b355' : '#6b9a92', gold >= 5 ? '#b07f30' : '#3f6660', 0.08)
  p.line([p.at(0, 0, z + 1.6), p.at(0, 0, z + 2.2)], '#f5d487', 0.08)
  p.dot(0, 0, z + 2.25, 0.13, gold >= 1 ? '!#ffe9a8' : '#f5d487')
  if (gold >= 2) for (const [x, y] of [[o + 0.05, -o - 0.05], [-o - 0.05, -o - 0.05], [-o - 0.05, o + 0.05]] as const) {
    p.tube(x, y, z + 0.13, 0.12, 0.3, brass)
    p.cone(x, y, z + 0.43, 0.15, 0.4, '#f5d487', '#b07f30')
  }
}
/** Le haut change avec les travaux du monument : nu, perle allumée, clochetons, flèche dorée. */
export const goldLook = (level: number) => (level >= 5 ? 3 : level >= 2 ? 2 : level >= 1 ? 1 : 0)
export const golds = [0, 1, 2, 5] as const

/** Aiguilles à l'heure vraie. */
export function clockHands(p: Brush, stage: number, now: Date) {
  const o = -TOWER / 2
  const face = { x: o, y: o, z: 0.22 + towerHeight(stage) + 0.12, w: TOWER, d: TOWER, h: 1.2 }
  const minute = (now.getMinutes() / 60) * Math.PI * 2
  const hour = ((now.getHours() % 12) / 12) * Math.PI * 2 + minute / 12
  for (const side of ['g', 'd'] as Side[]) {
    const m = p.wall(face, side)
    const hand = (turn: number, long: number, wide: number) => p.line([m(0.5, 0.6), m(0.5 + (Math.sin(turn) * long) / TOWER, 0.6 + Math.cos(turn) * long)], '!#4c3425', wide)
    hand(hour, 0.24, 0.07)
    hand(minute, 0.37, 0.05)
  }
}
/** Barrière d'un passage à niveau. `open` : 1 levée, 0 baissée. */
export function barrier(p: Brush, way: 1 | -1, open: number, blink: boolean) {
  p.stamp('borne', 0, 0)
  const turn = open * 1.35
  const tip = (k: number) => p.at(way * k * Math.cos(turn), 0, 0.26 + k * Math.sin(turn))
  for (let i = 0; i < 4; i++) p.line([tip((i / 4) * (LANE + 0.02)), tip(((i + 1) / 4) * (LANE + 0.02))], i % 2 ? '#a8352c' : '#f3e6cf', 0.05)
  p.line([p.at(0, 0, 0.3), p.at(0, 0, 0.62)], '#4c3425', 0.045)
  p.dot(0, 0, 0.66, 0.06, blink ? '!#ff5a48' : '#7d2f22')
  if (blink) p.glow(0, 0, 0.66, 0.4, '#ff5a48', 0.6)
}
/** Où se dressent les barrières, de part et d'autre de la voie, pour le quartier d'abscisse `x0`. */
export const barrierSpots = (x0: number): { x: number; y: number; way: 1 | -1 }[] => [
  { x: x0 + 2 * PLOT + SIDE - 0.1, y: CELL - HALF - 0.1, way: 1 },
  { x: x0 - SIDE + 0.1, y: CELL - HALF + RAIL + 0.1, way: -1 },
]
