/**
 * Matières de la ville. Chaque matière est un relief calculé par bruit procédural ; on en tire la pente de chaque point,
 * puis la lumière de l'heure l'éclaire selon l'orientation de la face et sa rugosité. Aucune image à télécharger.
 */
import type { Face, Light } from './light'

export type Material = 'brique' | 'pierre' | 'enduit' | 'bois' | 'tuile' | 'metal' | 'pave' | 'route' | 'terre' | 'herbe' | 'feuille'

const SIZE = 128
const hash = (x: number, y: number, seed: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2147483647)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
const smooth = (x: number) => x * x * (3 - 2 * x)
const mod = (n: number, m: number) => ((n % m) + m) % m
/** Bruit continu, de 0 à 1, qui se répète tous les `w` × `h` carreaux. */
export function noise(x: number, y: number, w: number, h: number, seed: number): number {
  const [i, j] = [Math.floor(x), Math.floor(y)]
  const [a, b] = [smooth(x - i), smooth(y - j)]
  const at = (p: number, q: number) => hash(mod(p, w), mod(q, h), seed)
  return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b
}
/** Plusieurs bruits de plus en plus fins, superposés. */
export function fbm(u: number, v: number, w: number, h: number, seed: number, octaves = 4): number {
  let [sum, weight, total] = [0, 0.5, 0]
  for (let k = 0; k < octaves; k++) {
    sum += weight * noise(u * w * 2 ** k, v * h * 2 ** k, w * 2 ** k, h * 2 ** k, seed + k)
    total += weight
    weight /= 2
  }
  return sum / total
}

interface Recipe {
  /** Côté du motif, en unités de la ville. */
  span: number
  /** Force du relief. */
  bump: number
  /** 1 : mat. 0 : poli. */
  rough: number
  /** Relief et écart de teinte en un point du motif, de 0 à 1. */
  at: (u: number, v: number) => [height: number, tint: number]
}
/** Distance au bord d'une case, adoucie : donne des arêtes arrondies. */
const bevel = (a: number, b: number, ra: number, rb: number) => smooth(Math.min(1, Math.min(a, 1 - a) / ra)) * smooth(Math.min(1, Math.min(b, 1 - b) / rb))
/** Rangées décalées d'une demi-case. */
const course = (u: number, v: number, cols: number, rows: number) => {
  const row = Math.floor(v * rows)
  const x = u * cols + (row % 2) * 0.5
  return { a: x - Math.floor(x), b: v * rows - row, id: hash(mod(Math.floor(x), cols), row, 7) }
}
const recipes: Record<Material, Recipe> = {
  brique: { span: 1, bump: 1.5, rough: 0.9, at: (u, v) => {
    const { a, b, id } = course(u, v, 4, 8)
    const k = bevel(a, b, 0.09, 0.2)
    return [k * (0.8 + 0.2 * id) + 0.3 * fbm(u, v, 16, 16, 3, 3), k < 0.5 ? 0.05 : (id - 0.5) * 0.24 + (fbm(u, v, 4, 4, 9) - 0.5) * 0.14]
  } },
  pierre: { span: 1.5, bump: 1.3, rough: 0.95, at: (u, v) => {
    const { a, b, id } = course(u, v, 3, 4)
    const k = bevel(a, b, 0.05, 0.08)
    return [k + 0.7 * fbm(u, v, 8, 8, 21), (id - 0.5) * 0.16 + (fbm(u, v, 5, 5, 23) - 0.5) * 0.26]
  } },
  enduit: { span: 2, bump: 0.55, rough: 1, at: (u, v) => [fbm(u, v, 14, 14, 31), (fbm(u, v, 3, 4, 33) - 0.5) * 0.22] },
  bois: { span: 1, bump: 1, rough: 0.85, at: (u, v) => {
    const x = u * 6
    const id = hash(Math.floor(x), 0, 41)
    const a = x - Math.floor(x)
    return [smooth(Math.min(1, Math.min(a, 1 - a) / 0.12)) + 0.35 * fbm(u, v, 48, 3, 43, 2), (id - 0.5) * 0.2 + (fbm(u, v, 40, 2, 47, 2) - 0.5) * 0.2]
  } },
  tuile: { span: 1, bump: 1.7, rough: 0.7, at: (u, v) => {
    const { a, b, id } = course(u, v, 6, 6)
    const edge = Math.min(1, Math.hypot((a - 0.5) * 1.5, Math.max(0, 0.45 - b) * 1.7))
    return [(1 - b) * 0.9 + (1 - edge * edge) * 0.5, (id - 0.5) * 0.2 + (fbm(u, v, 4, 4, 53) - 0.5) * 0.16]
  } },
  metal: { span: 1.5, bump: 0.8, rough: 0.3, at: (u, v) => {
    const [x, y] = [u * 2, v * 3]
    const [a, b] = [x - Math.floor(x), y - Math.floor(y)]
    const rivet = Math.max(0, 1 - Math.hypot((Math.abs(a - 0.5) - 0.4) * 9, (Math.abs(b - 0.5) - 0.34) * 6))
    return [bevel(a, b, 0.03, 0.04) + rivet * 1.2 + 0.12 * fbm(u, v, 40, 6, 61, 2), (fbm(u, v, 5, 5, 63) - 0.5) * 0.3]
  } },
  pave: { span: 1.2, bump: 1.5, rough: 0.75, at: (u, v) => {
    const { a, b, id } = course(u, v, 6, 6)
    return [bevel(a, b, 0.26, 0.26) + 0.35 * fbm(u, v, 12, 12, 71, 3), (id - 0.5) * 0.26 + (fbm(u, v, 3, 3, 73) - 0.5) * 0.18]
  } },
  route: { span: 2.4, bump: 0.75, rough: 0.8, at: (u, v) => [fbm(u, v, 40, 40, 81, 2), (fbm(u, v, 4, 4, 83) - 0.5) * 0.3] },
  terre: { span: 3, bump: 1.4, rough: 1, at: (u, v) => [fbm(u, v, 9, 9, 91, 4), (fbm(u, v, 4, 4, 93, 5) - 0.5) * 0.4] },
  herbe: { span: 2, bump: 1.6, rough: 1, at: (u, v) => [fbm(u, v, 26, 18, 101, 3), (fbm(u, v, 5, 5, 103, 5) - 0.5) * 0.5] },
  feuille: { span: 0.8, bump: 2, rough: 0.9, at: (u, v) => [fbm(u, v, 7, 7, 111, 3), (fbm(u, v, 6, 6, 113, 3) - 0.5) * 0.7] },
}

interface Relief {
  slopeU: Float32Array
  slopeV: Float32Array
  tint: Float32Array
}
const reliefs = new Map<Material, Relief>()
/** Carte de relief : la pente en chaque point. Calculée une seule fois. */
export function reliefOf(material: Material): Relief {
  const known = reliefs.get(material)
  if (known) return known
  const { at, bump, span } = recipes[material]
  const height = new Float32Array(SIZE * SIZE)
  const tint = new Float32Array(SIZE * SIZE)
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) [height[j * SIZE + i], tint[j * SIZE + i]] = at((i + 0.5) / SIZE, (j + 0.5) / SIZE)
  const slopeU = new Float32Array(SIZE * SIZE)
  const slopeV = new Float32Array(SIZE * SIZE)
  const k = (bump * 0.75) / Math.sqrt(span)
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
    const n = j * SIZE + i
    slopeU[n] = (height[j * SIZE + ((i + 1) % SIZE)]! - height[j * SIZE + ((i + SIZE - 1) % SIZE)]!) * k
    slopeV[n] = (height[((j + 1) % SIZE) * SIZE + i]! - height[((j + SIZE - 1) % SIZE) * SIZE + i]!) * k
  }
  const made = { slopeU, slopeV, tint }
  reliefs.set(material, made)
  return made
}

/** Lumière vue depuis la face : le long de la face, vers le haut de la face, en face. */
function facing({ dir: [x, y, z] }: Light, face: Face): [number, number, number] {
  const seen: [number, number, number] = face === 'g' ? [x, z, y] : face === 'd' ? [-y, z, x] : [x, y, z]
  // À l'ombre, il reste la lumière du ciel, qui vient d'en haut.
  if (seen[2] < 0.18) return face === 't' ? [0.2, 0.2, 0.96] : [0, 0.62, 0.78]
  return seen
}

export class Surfaces {
  private readonly made = new Map<string, HTMLCanvasElement>()
  private readonly patterns = new Map<string, CanvasPattern | null>()
  constructor(readonly light: Light) {}

  /** Le motif éclairé, à la finesse voulue. Ses pixels noirs assombrissent, ses pixels clairs éclairent. */
  private sheet(material: Material, face: Face, size: number): HTMLCanvasElement {
    const key = `${material}${face}${size}`
    const known = this.made.get(key)
    if (known) return known
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const c = canvas.getContext('2d')!
    if (size < SIZE) {
      c.imageSmoothingQuality = 'high'
      c.drawImage(this.sheet(material, face, size * 2), 0, 0, size, size)
    } else {
      const { slopeU, slopeV, tint } = reliefOf(material)
      const { rough } = recipes[material]
      const [lu, lv, ln] = facing(this.light, face)
      const image = c.createImageData(SIZE, SIZE)
      const { data } = image
      const [hu, hv, hn] = [lu, lv + 0.35, ln + 0.9]
      const hl = Math.hypot(hu, hv, hn)
      const gloss = 4 + 60 * (1 - rough) ** 2
      const flat = Math.pow(hn / hl, gloss)
      for (let n = 0; n < SIZE * SIZE; n++) {
        const [a, b] = [-slopeU[n]!, -slopeV[n]!]
        const long = Math.sqrt(a * a + b * b + 1)
        const diffuse = Math.max(0, (a * lu + b * lv + ln) / long)
        const shine = Math.pow(Math.max(0, (a * hu + b * hv + hn) / (long * hl)), gloss) - flat
        const delta = (diffuse / ln - 1) * 0.55 + tint[n]! + shine * (1 - rough) * 0.9
        const strong = Math.min(0.62, Math.abs(delta))
        const p = n * 4
        if (delta > 0) [data[p], data[p + 1], data[p + 2]] = [255, 244, 222]
        else [data[p], data[p + 1], data[p + 2]] = [16, 12, 22]
        data[p + 3] = strong * 255 * (delta > 0 ? 0.62 : 0.9)
      }
      c.putImageData(image, 0, 0)
    }
    this.made.set(key, canvas)
    return canvas
  }

  /** Remplissage prêt à poser sur une face. `a` et `b` : ses deux axes à l'écran, en pixels par unité. */
  fill(c: CanvasRenderingContext2D, material: Material, face: Face, u: number, origin: readonly [number, number], a: readonly [number, number], b: readonly [number, number]): CanvasPattern | null {
    const { span } = recipes[material]
    let size = SIZE
    while (size > 16 && size / 2 >= u * span * 0.8) size /= 2
    const key = `${material}${face}${size}`
    let pattern = this.patterns.get(key)
    if (pattern === undefined) this.patterns.set(key, (pattern = c.createPattern(this.sheet(material, face, size), 'repeat')))
    const k = span / size
    pattern?.setTransform(new DOMMatrix([a[0] * k, a[1] * k, b[0] * k, b[1] * k, origin[0], origin[1]]))
    return pattern
  }
}

/** Floute un petit dessin gris ou transparent, sans filtre du navigateur : iOS n'en a pas sur les canevas. */
export function soften(canvas: HTMLCanvasElement, radius: number) {
  const { width: w, height: h } = canvas
  const c = canvas.getContext('2d')!
  const image = c.getImageData(0, 0, w, h)
  const { data } = image
  let from = new Float32Array(w * h)
  let to = new Float32Array(w * h)
  for (let n = 0; n < w * h; n++) from[n] = data[n * 4 + 3]!
  const pass = (long: number, count: number, step: number, stride: number) => {
    const size = 2 * radius + 1
    for (let line = 0; line < count; line++) {
      let sum = 0
      const base = line * stride
      const at = (k: number) => (k < 0 || k >= long ? 0 : from[base + k * step]!)
      for (let k = -radius; k <= radius; k++) sum += at(k)
      for (let k = 0; k < long; k++) {
        to[base + k * step] = sum / size
        sum += at(k + radius + 1) - at(k - radius)
      }
    }
    ;[from, to] = [to, from]
  }
  for (let turn = 0; turn < 2; turn++) {
    pass(w, h, 1, w)
    pass(h, w, w, 1)
  }
  for (let n = 0; n < w * h; n++) data[n * 4 + 3] = from[n]!
  c.putImageData(image, 0, 0)
}
