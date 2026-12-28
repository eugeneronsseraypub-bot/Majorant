/**
 * Lumière de la ville : hauteur vraie du soleil selon l'heure et la saison, couleurs du ciel, ombres, étalonnage.
 * Tout le dessin part d'ici, pour que ciel, façades, ombres et reflets racontent la même heure.
 */
export type Phase = 'jour' | 'soir' | 'nuit'
export type Rgb = readonly [number, number, number]
/** Orientation d'une surface : façade gauche, façade droite, dessus. */
export type Face = 'g' | 'd' | 't'

export interface Light {
  /** Change quand il faut repeindre. */
  key: string
  phase: Phase
  /** 0 en plein jour, 1 en pleine nuit. */
  night: number
  /** Vers le soleil ou la lune : x descend à droite de l'écran, y à gauche, z monte. */
  dir: readonly [number, number, number]
  /** Décalage de l'ombre pour une hauteur de 1, et force. */
  shadow: { x: number; y: number; alpha: number }
  ambient: Rgb
  sun: Rgb
  sky: { top: string; mid: string; low: string; water: string; deep: string; glow: string }
  /** Place du soleil ou de la lune dans le ciel : de -1 à gauche à 1 à droite, et de 0 à l'horizon à 1 tout en haut. */
  orb: { x: number; y: number; moon: boolean }
  /** Force des rayons visibles dans l'air. */
  beams: number
}

const LATITUDE = (48 * Math.PI) / 180
const RAD = Math.PI / 180
/** Hauteur du soleil et angle horaire, en degrés. Midi solaire vers 12 h 50 l'hiver, une heure plus tard l'été. */
export function sunAt(now: Date): { height: number; turn: number } {
  const start = new Date(now.getFullYear(), 0, 0)
  const day = Math.floor((now.getTime() - start.getTime()) / 86_400_000)
  const summer = now.getTimezoneOffset() < Math.max(new Date(now.getFullYear(), 0, 1).getTimezoneOffset(), new Date(now.getFullYear(), 6, 1).getTimezoneOffset())
  const turn = (now.getHours() + now.getMinutes() / 60 - (summer ? 13.83 : 12.83)) * 15
  const tilt = -23.44 * RAD * Math.cos(((day + 10) / 365.25) * 2 * Math.PI)
  const height = Math.asin(Math.sin(LATITUDE) * Math.sin(tilt) + Math.cos(LATITUDE) * Math.cos(tilt) * Math.cos(turn * RAD)) / RAD
  return { height, turn: ((turn + 540) % 360) - 180 }
}

interface Mood {
  at: number
  top: number
  mid: number
  low: number
  water: number
  deep: number
  glow: number
  ambient: Rgb
  sun: Rgb
  beams: number
}
/** Ciels relevés du plus sombre au plus haut soleil ; entre deux, tout se mélange. */
const moods: Mood[] = [
  { at: -16, top: 0x0b1626, mid: 0x14293d, low: 0x2c4a5c, water: 0x17303d, deep: 0x0a1720, glow: 0xcfdcf0, ambient: [0.4, 0.47, 0.66], sun: [0.16, 0.2, 0.3], beams: 0.25 },
  { at: -7, top: 0x172c46, mid: 0x3b4f6d, low: 0xa86f66, water: 0x2b4657, deep: 0x122530, glow: 0xe8d6d0, ambient: [0.56, 0.58, 0.76], sun: [0.16, 0.16, 0.24], beams: 0.35 },
  { at: -1, top: 0x35506f, mid: 0x8c7383, low: 0xf2a46c, water: 0x4d6470, deep: 0x203c47, glow: 0xffb878, ambient: [0.74, 0.67, 0.74], sun: [0.34, 0.19, 0.1], beams: 0.8 },
  { at: 6, top: 0x5689a0, mid: 0xb9b49a, low: 0xffd592, water: 0x5f8c8a, deep: 0x2c5a5c, glow: 0xffd594, ambient: [0.8, 0.77, 0.8], sun: [0.52, 0.34, 0.14], beams: 1 },
  { at: 18, top: 0x4a93ab, mid: 0x93c4c2, low: 0xf6e7c3, water: 0x5a9a97, deep: 0x2c6668, glow: 0xfff0cd, ambient: [0.82, 0.86, 0.9], sun: [0.4, 0.34, 0.23], beams: 0.6 },
  { at: 45, top: 0x3d8fb0, mid: 0x86c5d0, low: 0xe2f1e4, water: 0x4f9da0, deep: 0x276b72, glow: 0xffffff, ambient: [0.86, 0.91, 0.95], sun: [0.36, 0.33, 0.26], beams: 0.4 },
]
const lerp = (a: number, b: number, k: number) => a + (b - a) * k
const hex = (a: number, b: number, k: number) => '#' + [16, 8, 0].map((s) => Math.round(lerp((a >> s) & 255, (b >> s) & 255, k)).toString(16).padStart(2, '0')).join('')
const rgb = (a: Rgb, b: Rgb, k: number): Rgb => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]

export function lightAt(now: Date): Light {
  const sun = sunAt(now)
  const hour = now.getHours() + now.getMinutes() / 60
  // Les soirs d'hiver restent à l'heure bleue jusqu'à 21 h 30 : la ville reste lisible quand on joue.
  const late = Math.min(1, Math.max(0, hour - 21.5))
  const height = hour > 12 && sun.height < -7 ? lerp(-7, Math.max(-16, sun.height), late) : sun.height
  // Un cran tous les deux degrés : on ne repeint pas à chaque minute.
  const h = Math.min(45, Math.max(-16, Math.round(height / 2) * 2))
  return makeLight(h, Math.round((sun.turn * 0.9) / 6) * 6)
}
/** `height` : degrés au-dessus de l'horizon. `turn` : 0 à midi, négatif le matin. */
export function makeLight(height: number, turn: number): Light {
  const up = Math.max(1, moods.findIndex((m) => m.at >= height))
  const [a, b] = [moods[up - 1]!, moods[up]!]
  const k = Math.min(1, Math.max(0, (height - a.at) / (b.at - a.at)))
  const night = Math.min(1, Math.max(0, (6 - height) / 14))
  const moon = height < -4
  // Le soleil se lève à droite, passe devant, se couche à gauche. La lune éclaire de trois quarts.
  // Il quitte vite l'axe de la vue : une ombre de côté se voit, une ombre derrière un mur non.
  const way = (moon ? 96 : 45 + 48 * Math.tanh(turn / 14) + turn * 0.25) * RAD
  const rise = Math.max(17, moon ? 38 : height) * RAD
  const dir = [Math.cos(way) * Math.cos(rise), Math.sin(way) * Math.cos(rise), Math.sin(rise)] as const
  const long = Math.min(1.5, 1 / Math.tan(rise))
  return {
    key: moon ? `lune${height}` : `${height}:${turn}`,
    phase: height >= 4 ? 'jour' : height > -12 ? 'soir' : 'nuit',
    night, dir,
    shadow: { x: -Math.cos(way) * long, y: -Math.sin(way) * long, alpha: lerp(0.42, 0.3, night) },
    ambient: rgb(a.ambient, b.ambient, k),
    sun: rgb(a.sun, b.sun, k),
    sky: { top: hex(a.top, b.top, k), mid: hex(a.mid, b.mid, k), low: hex(a.low, b.low, k), water: hex(a.water, b.water, k), deep: hex(a.deep, b.deep, k), glow: hex(a.glow, b.glow, k) },
    orb: { x: (Math.cos(way) - Math.sin(way)) / Math.SQRT2, y: moon ? 0.7 : Math.min(1, Math.max(0, height / 42)), moon },
    beams: lerp(a.beams, b.beams, k),
  }
}
/** Bel après-midi : pour les petites images des panneaux. */
export const studio = makeLight(26, 36)

/** Part de lumière reçue par chaque face, déjà sortie du noir par le ciel. */
function received(light: Light, face?: Face): Rgb {
  const { dir, ambient, sun } = light
  const direct = face === 'g' ? Math.max(0, dir[1]) : face === 'd' ? Math.max(0, dir[0]) : face === 't' ? dir[2] * 1.1 : 0.45
  const open = face === 't' ? 1.04 : face ? 0.94 : 0.98
  return [0, 1, 2].map((i) => ambient[i]! * open + sun[i]! * direct) as unknown as Rgb
}
/** Étalonnage : contraste doux, ombres tirées vers le bleu-vert, hautes lumières vers l'ambre. */
function grade(r: number, g: number, b: number): string {
  const luma = (r * 0.3 + g * 0.59 + b * 0.11) / 255
  const tint = luma - 0.42
  const out = [r + tint * 16, g + tint * 3 + 1, b - tint * 20 + 2].map((v) => {
    const x = Math.min(1, Math.max(0, (luma * 255 + (v - luma * 255) * 1.1) / 255))
    return Math.round(255 * lerp(x, x * x * (3 - 2 * x), 0.28))
  })
  return `rgb(${out[0]} ${out[1]} ${out[2]})`
}
/** Couleur d'une surface à cette heure. Garde en mémoire ce qu'elle a déjà calculé. */
export function toneOf(light: Light): (color: string, face?: Face) => string {
  const cache = new Map<string, string>()
  const parts = { g: received(light, 'g'), d: received(light, 'd'), t: received(light, 't'), n: received(light) }
  return (color, face) => {
    const key = (face ?? 'n') + color
    const known = cache.get(key)
    if (known) return known
    const n = parseInt(color.slice(1, 7), 16)
    const [r, g, b] = parts[face ?? 'n']
    const made = grade(((n >> 16) & 255) * r, ((n >> 8) & 255) * g, (n & 255) * b)
    cache.set(key, made)
    return made
  }
}
