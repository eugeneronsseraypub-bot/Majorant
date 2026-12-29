/**
 * Atelier de la ville : peint d'avance toutes les images du jeu et les range sur des feuilles.
 * `npm run ville` l'ouvre dans Chrome et enregistre le résultat dans `src/ui/city/feuilles`.
 *
 * Chaque feuille existe en deux images. La première porte les couleurs, sans lumière. La seconde dit, pour chaque point,
 * vers où il regarde (rouge : façade gauche, vert : façade droite, bleu : dessus) et s'il éclaire (transparence).
 * L'éclairage de l'heure se calcule donc sur la puce graphique, sans jamais repeindre.
 */
import type { BuildingId, DecorId } from '../../src/domain/schema'
import type { BubbleIcon } from '../../src/planning/city-view'
import { cogs, cow, LAST_LOOK, models } from '../../src/ui/city/buildings'
import { carLook, drawCar, HEADINGS } from '../../src/ui/city/cars'
import { clockHead, clockTower, cloud, DEEP, drawTile, edges, freePlot, golds, lockedPlot, towerHeight, viaduct } from '../../src/ui/city/ground'
import { studio, toneOf, type Face, type Light } from '../../src/ui/city/light'
import { brass } from '../../src/ui/city/palette'
import { COS, Pen, RX, RY, type Faces, type Kit, type Tone } from '../../src/ui/city/pen'
import { CELL, PLOT, RAIL } from '../../src/ui/city/plan'
import { carriage, coats, crate, decorItem, decorSpots, engine as locomotive, lamp, pine, tree, walker } from '../../src/ui/city/props'
import { airship, sign } from '../../src/ui/city/signs'
import { chest, decorPicture } from '../../src/ui/city/sky-items'
import { fbm, Surfaces } from '../../src/ui/city/surfaces'

/** Pixels par unité de la ville sur les feuilles. */
export const SCALE = 56
/** Marge autour d'une image : les halos lumineux y débordent. */
const PAD = 12
const WIDE = 2048

// Lumière neutre : le relief est creusé, mais aucune heure n'est choisie.
const plain: Tone = (color) => {
  const n = parseInt(color.slice(1, 7), 16)
  return `rgb(${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255})`
}
const flat: Light = { ...studio, night: 0.35, dir: [0.46, 0.6, 0.65] }
const kit: Kit = { light: flat, surfaces: new Surfaces(flat) }

const NEUTRAL = 'rgb(115 115 115)'
const facing: Record<Face, string> = { g: 'rgb(255 0 0)', d: 'rgb(0 255 0)', t: 'rgb(0 0 255)' }
/** Peint l'orientation de chaque surface à la place de sa couleur. */
class Compass extends Pen {
  override ink(color: string, face?: Face): string {
    return color.startsWith('!') || !face ? NEUTRAL : facing[face]
  }
  /** Volume rond : il regarde à gauche, puis devant, puis à droite. */
  private round(a: number, rx: number, up: number) {
    const g = this.c.createLinearGradient(a - rx, 0, a + rx, 0)
    g.addColorStop(0, `rgb(235 10 ${up})`)
    g.addColorStop(0.5, `rgb(150 150 ${up})`)
    g.addColorStop(1, `rgb(10 235 ${up})`)
    this.c.fillStyle = g
    this.c.fill()
  }
  override tube(x: number, y: number, z: number, r: number, h: number, f: Faces, top = r) {
    const { c, u } = this
    const [a, b] = this.at(x, y, z)
    const t = this.at(x, y, z + h)[1]
    c.beginPath()
    c.ellipse(a, b, r * RX * u, r * RY * u, 0, Math.PI, 0, true)
    c.lineTo(a + top * RX * u, t)
    c.ellipse(a, t, top * RX * u, top * RY * u, 0, 0, Math.PI, false)
    c.closePath()
    this.round(a, r * RX * u, 20)
    if (f.t) this.pad(x, y, z + h, top, f.t)
  }
  override cone(x: number, y: number, z: number, r: number, h: number) {
    const { c, u } = this
    const [a, b] = this.at(x, y, z)
    c.beginPath()
    c.ellipse(a, b, r * RX * u, r * RY * u, 0, Math.PI, 0, true)
    c.lineTo(a, this.at(x, y, z + h)[1])
    c.closePath()
    this.round(a, r * RX * u, 80)
  }
  override ball(x: number, y: number, z: number, r: number, color: string) {
    const [a, b] = this.at(x, y, z)
    this.outline(a, b, r * this.u, color)
    this.round(a, r * this.u, 120)
  }
}
/** Ne garde que ce qui éclaire, en blanc sur noir. */
class Lamp extends Pen {
  override ink(color: string): string {
    return color.startsWith('!') ? '#fff' : '#000'
  }
  override ball(x: number, y: number, z: number, r: number, color: string) {
    const [a, b] = this.at(x, y, z)
    this.outline(a, b, r * this.u, color)
    this.c.fillStyle = '#000'
    this.c.fill()
  }
}

interface Box { x0: number; y0: number; x1: number; y1: number; low: number; high: number }
interface Work {
  key: string
  sheet: string
  box: Box
  draw: (p: Pen) => void
  /** Pixels par unité, si l'image a besoin d'une autre finesse. */
  scale?: number
  /** Image déjà éclairée : les pictogrammes. */
  raw?: boolean
}
const works: Work[] = []
const add = (sheet: string, key: string, box: Box, draw: (p: Pen) => void, more: Partial<Work> = {}) => works.push({ sheet, key, box, draw, ...more })
const around = (r: number, high: number, low = 0.2): Box => ({ x0: -r, y0: -r, x1: r, y1: r, low, high })
const plot = (high: number): Box => ({ x0: 0, y0: 0, x1: PLOT, y1: PLOT, low: 0.15, high })

// Bâtiments : une feuille par sorte et par tranche de quatre niveaux. Le téléphone ne charge que celles dont la ville a besoin.
for (const kind of Object.keys(models) as BuildingId[]) for (const seed of kind === 'immeuble' ? [0, 1, 2] : [0]) for (let level = 1; level <= LAST_LOOK; level++) {
  const model = models[kind]
  const name = kind === 'immeuble' ? `${kind}${seed}` : kind
  add(`${name}-${Math.floor((level - 1) / 4)}`, `${name}:${level}`, plot(model.height(level) + 0.5), (p) => model.draw(p, { level, lit: true, broken: false, seed }))
}
// Sol : une feuille par état des rues.
for (const look of [0, 1, 2, 3]) for (const kind of ['quartier', 'place', 'rail'] as const) {
  const d = kind === 'rail' ? RAIL : CELL
  add(`sol${look}`, `sol:${kind}:${look}`, { x0: 0, y0: 0, x1: CELL, y1: d, low: 0.05, high: 0.05 }, (p) => drawTile(p, { kind, w: CELL, d, edgeG: false, edgeD: false }, look))
}
// Lieux : ce qui ne bouge pas.
const lieu = (key: string, box: Box, draw: (p: Pen) => void) => add('lieu', key, box, draw)
lieu('quai:g', { x0: 0, y0: 0, x1: CELL, y1: 0, low: DEEP + 0.1, high: 0.1 }, (p) => edges(p, { w: CELL, d: 0, edgeG: true, edgeD: false }))
for (const [key, d] of [['quai:d', CELL], ['quai:rail', RAIL]] as const) lieu(key, { x0: 0, y0: 0, x1: 0, y1: d, low: DEEP + 0.1, high: 0.1 }, (p) => edges(p, { w: 0, d, edgeG: false, edgeD: true }))
lieu('viaduc', { x0: 0, y0: 0, x1: 14, y1: RAIL, low: DEEP + 0.1, high: 0.1 }, (p) => viaduct(p, 14))
lieu('nuage', { x0: -3, y0: -3, x1: 3, y1: 3, low: 0, high: 0.6 }, cloud)
lieu('libre', plot(0.6), freePlot)
for (let k = 0; k < 5; k++) lieu(`ferme:${k}`, plot(0.7), (p) => lockedPlot(p, k))
// La tour la plus haute : le jeu n'en montre que les étages gagnés, et pose les cadrans dessus.
lieu('tour', around(1.6, towerHeight(9) + 0.5), (p) => clockTower(p, 9, true))
golds.forEach((gold, k) => lieu(`fleche:${k}`, around(1.3, 4.2), (p) => clockHead(p, gold)))
for (const fancy of [0, 1]) lieu(`lampe:${fancy}`, around(0.3, 1.3), (p) => lamp(p, 0, 0, true, fancy === 1))
for (const k of [0, 1]) lieu(`arbre:${k}`, around(0.5, 1.3), (p) => tree(p, 0, 0, k ? 0.75 : 0.9))
lieu('sapin', around(0.5, 1.4), (p) => pine(p, 0, 0, 0.95))
for (const id of Object.keys(decorSpots) as DecorId[]) lieu(`objet:${id}`, around(1.3, 1.9), (p) => decorItem(p, id))

// Vie : tout ce qui bouge.
const vie = (key: string, box: Box, draw: (p: Pen) => void, more: Partial<Work> = {}) => add('vie', key, box, draw, more)
const disc = (p: Pen, stops: readonly (readonly [number, number])[]) => {
  const g = p.c.createRadialGradient(p.ox, p.oy, 0, p.ox, p.oy, p.u)
  for (const [at, alpha] of stops) g.addColorStop(at, `rgb(255 255 255 / ${alpha})`)
  p.c.fillStyle = g
  p.c.fillRect(p.ox - p.u, p.oy - p.u, 2 * p.u, 2 * p.u)
}
const FLAT: Box = { x0: 0, y0: 0, x1: 0, y1: 0, low: 1, high: 1 }
/** Formes blanches, que le jeu colore : rond net, halo, bouffée, trait, faisceau, carré plein. */
vie('rond', FLAT, (p) => { p.c.fillStyle = '#fff'; p.c.beginPath(); p.c.arc(p.ox, p.oy, p.u, 0, Math.PI * 2); p.c.fill() }, { scale: 24, raw: true })
vie('halo', FLAT, (p) => disc(p, [[0, 1], [0.15, 0.72], [0.35, 0.34], [0.6, 0.1], [1, 0]]), { scale: 40, raw: true })
vie('bouffee', FLAT, (p) => {
  for (const [x, y, r, a] of [[0, 0, 0.62, 0.5], [-0.32, 0.12, 0.42, 0.45], [0.34, 0.06, 0.44, 0.45], [0.06, -0.34, 0.42, 0.45], [-0.12, 0.34, 0.4, 0.4], [0.28, -0.24, 0.32, 0.35]] as const) {
    const [cx, cy, s] = [p.ox + x * p.u, p.oy + y * p.u, r * p.u]
    const g = p.c.createRadialGradient(cx - s * 0.25, cy - s * 0.3, 0, cx, cy, s)
    for (const [at, k] of [[0, 1], [0.5, 0.7], [1, 0]] as const) g.addColorStop(at, `rgb(255 255 255 / ${a * k})`)
    p.c.fillStyle = g
    p.c.fillRect(cx - s, cy - s, 2 * s, 2 * s)
  }
}, { scale: 40, raw: true })
vie('trait', FLAT, (p) => { p.c.fillStyle = '#fff'; p.c.fillRect(p.ox - p.u, p.oy - p.u, 2 * p.u, 2 * p.u) }, { scale: 8, raw: true })
vie('faisceau', FLAT, (p) => {
  for (let i = 0; i < 60; i++) for (let j = 0; j < 60; j++) {
    const [a, b] = [(i + 0.5) / 60, (j + 0.5) / 30 - 1]
    const wide = 0.25 + 0.75 * a
    const alpha = Math.max(0, 1 - (b / wide) ** 2) ** 1.5 * (1 - a) ** 1.4 * Math.min(1, a * 9)
    p.c.fillStyle = `rgb(255 255 255 / ${alpha})`
    p.c.fillRect(p.ox - p.u + (i / 30) * p.u, p.oy - p.u + (j / 30) * p.u, p.u / 30 + 0.5, p.u / 30 + 0.5)
  }
}, { scale: 30, raw: true })
/** Ombre douce d'un petit objet : un rectangle aux bords fondus. */
vie('ombre', FLAT, (p) => {
  for (let i = 0; i < 48; i++) for (let j = 0; j < 48; j++) {
    const edge = (k: number) => { const v = Math.min(1, (1 - Math.abs((k + 0.5) / 24 - 1)) / 0.45); return v * v * (3 - 2 * v) }
    p.c.fillStyle = `rgb(255 255 255 / ${edge(i) * edge(j)})`
    p.c.fillRect(p.ox - p.u + (i / 24) * p.u, p.oy - p.u + (j / 24) * p.u, p.u / 24 + 0.5, p.u / 24 + 0.5)
  }
}, { scale: 24, raw: true })
cogs.forEach(([teeth, color, hollow], k) => vie(`roue:${k}`, FLAT, (p) => {
  // À plat : la roue tourne ensuite sans se déformer.
  const { c, ox, oy, u } = p
  const wheel = (n: number, r: (i: number) => number, ink: string) => {
    c.fillStyle = p.ink(ink, 'g')
    c.beginPath()
    for (let i = 0; i < n; i++) c.lineTo(ox + r(i) * u * Math.cos((i / n) * Math.PI * 2), oy + r(i) * u * Math.sin((i / n) * Math.PI * 2))
    c.fill()
  }
  wheel(teeth * 4, (i) => (i % 4 < 2 ? 0.96 : 0.78), color)
  wheel(40, () => 0.58, hollow)
  c.strokeStyle = p.ink(color, 'g')
  c.lineWidth = 0.24 * u
  for (let i = 0; i < 3; i++) {
    const [x, y] = [Math.cos((i / 3) * Math.PI) * 0.62 * u, Math.sin((i / 3) * Math.PI) * 0.62 * u]
    c.beginPath()
    c.moveTo(ox - x, oy - y)
    c.lineTo(ox + x, oy + y)
    c.stroke()
  }
  wheel(30, () => 0.2, color)
}, { scale: 30 }))
coats.forEach((coat, n) => {
  for (let step = 0; step < 8; step++) for (const cross of [0, 1]) vie(`passant:${n}:${step}:${cross}`, around(0.35, 1.2), (p) => walker(p, 0, 0, coat, step / 8, false, cross === 1))
})
const seen = new Set<string>()
for (const heavy of [false, true]) for (let n = 0; n < 26; n++) {
  const { kind, paint } = carLook(n, heavy)
  if (seen.has(kind + paint)) continue
  seen.add(kind + paint)
  for (let h = 0; h < HEADINGS; h++) vie(`auto:${kind}${paint}:${h}`, around(0.7, 0.8), (p) => drawCar(p, kind, paint, h, true))
}
for (let k = 0; k < 7; k++) for (const loaded of k % 3 === 2 ? [0, 1] : [0]) vie(`wagon:${k}:${loaded}`, { x0: -0.1, y0: -0.5, x1: 1.5, y1: 0.5, low: 0.1, high: 1 }, (p) => carriage(p, 0, 0, k, loaded === 1))
vie('loco', { x0: -0.2, y0: -0.5, x1: 1.6, y1: 0.5, low: 0.1, high: 1.2 }, (p) => locomotive(p, 0, 0))
for (const n of [0, 1]) for (const grazing of [0, 1]) vie(`vache:${n}${grazing}`, around(0.35, 0.6), (p) => cow(p, 0, 0, grazing === 1, n))
vie('caisse', around(0.3, 0.4), (p) => crate(p, -0.12, -0.12, 0, 0.24))
vie('borne', around(0.15, 0.4), (p) => p.box({ x: -0.06, y: -0.06, z: 0, w: 0.12, d: 0.12, h: 0.3 }, brass))
vie('dirigeable', { x0: -1.8, y0: -1.8, x1: 1.8, y1: 1.8, low: 0, high: 0 }, (p) => airship(p, 0))
for (const icon of ['plus', 'panne', 'froid', 'usure', 'coffre', 'decision'] as BubbleIcon[]) vie(`bulle:${icon}`, { x0: 0, y0: 0, x1: 0, y1: 0, low: 1.6, high: 1.2 }, ({ c, ox, oy, u }) => {
  c.fillStyle = icon === 'panne' || icon === 'froid' ? '#ff8fb0' : icon === 'plus' ? '#fff3d3e6' : '#ffd27a'
  c.beginPath()
  c.arc(ox, oy, u, 0, Math.PI * 2)
  c.fill()
  if (icon !== 'plus') {
    c.beginPath()
    c.moveTo(ox - u * 0.35, oy + u * 0.85)
    c.lineTo(ox, oy + u * 1.45)
    c.lineTo(ox + u * 0.35, oy + u * 0.85)
    c.fill()
  }
  c.strokeStyle = c.fillStyle = '#2b1a12'
  c.lineWidth = u * 0.17
  sign(c, icon, ox, oy, u * 0.52)
}, { scale: 48, raw: true })

// Peinture

interface Painted { key: string; w: number; h: number; ax: number; ay: number; scale: number; colors: HTMLCanvasElement; facts: HTMLCanvasElement }
const canvasOf = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h })
/** Pour les images sans matière, les bords autour de l'origine sont donnés par le trait le plus large. */
const flatWide = 1.35
function paint({ key, box, draw, scale = SCALE, raw }: Work): Painted {
  const { x0, y0, x1, y1, low, high } = box
  const wide = box.x0 === 0 && box.x1 === 0 && box.y0 === 0 && box.y1 === 0 ? flatWide : 0
  const left = Math.ceil(((y1 - x0) * COS + wide) * scale) + 2
  const top = Math.ceil((-(x0 + y0) * 0.5 + high) * scale) + 2
  const [w, h] = [left + Math.ceil(((x1 - y0) * COS + wide) * scale) + 2, top + Math.ceil(((x1 + y1) * 0.5 + low) * scale) + 2]
  const full = canvasOf(w, h)
  const c = full.getContext('2d', { willReadFrequently: true })!
  draw(raw ? new Pen(c, left, top, scale) : new Pen(c, left, top, scale, plain, kit))
  // Cadrage au plus juste, à un nombre pair de pixels : la seconde image est deux fois plus petite.
  const { data } = c.getImageData(0, 0, w, h)
  let [l, t, r, b] = [w, h, 0, 0]
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3]! > 2) [l, t, r, b] = [Math.min(l, x), Math.min(t, y), Math.max(r, x + 1), Math.max(b, y + 1)]
  ;[l, t] = [l - (l % 2), t - (t % 2)]
  const [cw, ch] = [r - l + ((r - l) % 2), b - t + ((b - t) % 2)]
  const colors = canvasOf(cw, ch)
  colors.getContext('2d')!.drawImage(full, -l, -t)
  const half = (make: (c: CanvasRenderingContext2D) => Pen, back: string) => {
    const canvas = canvasOf(cw / 2, ch / 2)
    const k = canvas.getContext('2d', { willReadFrequently: true })!
    k.fillStyle = back
    k.fillRect(0, 0, cw, ch)
    if (!raw) draw(make(k))
    return k.getImageData(0, 0, cw / 2, ch / 2)
  }
  const at = [(left - l) / 2, (top - t) / 2, scale / 2] as const
  const way = half((k) => new Compass(k, ...at), NEUTRAL)
  const glow = half((k) => new Lamp(k, ...at), '#000')
  for (let n = 0; n < way.data.length; n += 4) way.data[n + 3] = 255 - Math.round(glow.data[n]! / 2)
  const facts = canvasOf(cw / 2, ch / 2)
  facts.getContext('2d')!.putImageData(way, 0, 0)
  return { key, w: cw, h: ch, ax: left - l, ay: top - t, scale, colors, facts }
}

const encode = (canvas: HTMLCanvasElement, quality: number) => new Promise<string>((done) => canvas.toBlob((blob) => {
  const reader = new FileReader()
  reader.onload = () => done((reader.result as string).split(',')[1]!)
  reader.readAsDataURL(blob!)
}, 'image/webp', quality))
const show = (name: string, canvas: HTMLCanvasElement) => {
  document.body.append(`${name} : ${canvas.width} × ${canvas.height}`, canvas)
  return canvas
}

/** Rangement par étagères, du plus haut au plus bas. */
async function sheet(name: string, index: number) {
  const list = works.filter((w) => w.sheet === name).map(paint).sort((a, b) => b.h - a.h || b.w - a.w)
  const spots: { p: Painted; x: number; y: number }[] = []
  let [x, y, row, wide] = [PAD, PAD, 0, 0]
  for (const p of list) {
    if (x + p.w + PAD > WIDE) [x, y, row] = [PAD, y + row + PAD, 0]
    spots.push({ p, x, y })
    x += p.w + PAD
    row = Math.max(row, p.h)
    wide = Math.max(wide, x)
  }
  const [w, h] = [wide + (wide % 2), y + row + PAD + ((y + row + PAD) % 2)]
  const [colors, facts] = [canvasOf(w, h), canvasOf(w / 2, h / 2)]
  const [a, b] = [colors.getContext('2d')!, facts.getContext('2d')!]
  b.fillStyle = NEUTRAL
  b.fillRect(0, 0, w, h)
  const sprites: Record<string, number[]> = {}
  for (const { p, x, y } of spots) {
    a.drawImage(p.colors, x, y)
    b.clearRect(x / 2, y / 2, p.w / 2, p.h / 2)
    b.drawImage(p.facts, x / 2, y / 2)
    sprites[p.key] = [index, x, y, p.w, p.h, p.ax, p.ay, p.scale]
  }
  show(name, colors)
  show(`${name} (orientation)`, facts)
  return { name, w, h, sprites, colors: await encode(colors, 0.82), facts: await encode(facts, 1) }
}

// Images des panneaux, déjà éclairées

interface View { key: string; draw: (p: Pen) => void; w: number; h: number; low: number }
const SKY_ITEMS = new Set<DecorId>(['oiseaux', 'dirigeable', 'feux', 'neige', 'aurore', 'verger'])
const decorIds: DecorId[] = ['banc', 'fanion', 'parterre', 'horloge', 'haie', 'etal', 'fontaine', 'kiosque', 'automate', 'bassin', 'verger', 'oiseaux', 'dirigeable', 'feux', 'neige', 'aurore']
const lit: Kit = { light: studio, surfaces: new Surfaces(studio) }
const tone = toneOf(studio)
const buildingView = (kind: BuildingId, level: number): View => ({ key: `${kind}:${level}`, w: 5.4, h: 3.3 + models[kind].height(level), low: 3.1, draw: (p) => models[kind].draw(p, { level, lit: true, broken: false, seed: 1 }) })
async function views(name: string, list: View[], size: number, columns: number) {
  const canvas = canvasOf(size * columns, size * Math.ceil(list.length / columns))
  const c = canvas.getContext('2d')!
  list.forEach(({ draw, w, h, low }, n) => {
    const [x, y] = [(n % columns) * size, Math.floor(n / columns) * size]
    const u = Math.min((size - 6) / w, (size - 6) / h)
    c.save()
    c.beginPath()
    c.rect(x, y, size, size)
    c.clip()
    draw(new Pen(c, x + size / 2, y + (size + h * u) / 2 - low * u, u, tone, lit))
    c.restore()
  })
  show(name, canvas)
  return { name, columns, rows: Math.ceil(list.length / columns), keys: list.map((v) => v.key), image: await encode(canvas, 0.84) }
}

// Bruits : houle et nuages

function noise(w: number, h: number, at: (u: number, v: number) => number) {
  const canvas = canvasOf(w, h)
  const c = canvas.getContext('2d')!
  const image = c.createImageData(w, h)
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const v = Math.min(1, Math.max(0, at(i / w, j / h))) * 255
    image.data.set([v, v, v, 255], (j * w + i) * 4)
  }
  c.putImageData(image, 0, 0)
  return canvas
}
const swell = () => noise(256, 256, (u, v) => {
  // Crêtes fines, là où le bruit passe par son milieu, interrompues par un bruit plus large.
  const crest = Math.max(0, 1 - Math.abs(fbm(u, v, 9, 9, 5, 4) - 0.5) * 9) ** 1.6
  return (crest * 0.9 + 0.1) * Math.min(1, Math.max(0, (fbm(u, v, 5, 5, 29, 3) - 0.42) * 5))
})
const clouds = () => noise(512, 160, (u, v) => {
  const bend = fbm(u, v, 5, 3, 7, 3) - 0.5
  return fbm(u + bend * 0.1, v + bend * 0.16, 6, 5, 17, 5)
})

declare global {
  interface Window { cuisson?: string; faute?: string }
}
/** Le résultat reste dans la page : `cuire.mjs` vient le chercher. */
void (async () => {
  const names = [...new Set(works.map((w) => w.sheet))]
  const sheets = []
  for (const [k, name] of names.entries()) sheets.push(await sheet(name, k))
  const kinds = Object.keys(models) as BuildingId[]
  const items: View[] = [
    ...kinds.map((k) => buildingView(k, 1)),
    ...decorIds.map((id): View => ({ key: id, ...(SKY_ITEMS.has(id) ? { w: 3.1, h: 3.1, low: 0.95 } : { w: 2.2, h: 2.2, low: 0.6 }), draw: (p) => decorPicture(p, id) })),
  ]
  const panels = [
    await views('vues', items, 256, 5),
    await views('coffres', (['simple', 'beau', 'grand'] as const).map((tier): View => ({ key: tier, w: 3.2, h: 3.2, low: 1.15, draw: (p) => chest(p, tier) })), 384, 3),
  ]
  for (const kind of kinds) panels.push(await views(`vue-${kind}`, Array.from({ length: LAST_LOOK - 1 }, (_, k) => buildingView(kind, k + 2)), 256, 4))
  const noises = [{ name: 'houle', image: await encode(show('houle', swell()), 0.9) }, { name: 'nuages', image: await encode(show('nuages', clouds()), 0.95) }]
  window.cuisson = JSON.stringify({ sheets, panels, noises })
})().catch((cause: unknown) => (window.faute = String(cause)))
