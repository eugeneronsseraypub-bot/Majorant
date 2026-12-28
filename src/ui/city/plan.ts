/** Plan de la ville : où se trouve chaque terrain, chaque rue, la voie ferrée. Il s'étend sans jamais déplacer ce qui existe. */
import { BLOCK } from '../../planning/city-rules'

export const PLOT = 3
export const STREET = 2.4
/** Un quartier et la moitié des rues qui l'entourent. */
export const CELL = 2 * PLOT + STREET
export const RAIL = 1.7
const HALF = STREET / 2
/** Trottoir, puis une voie de circulation de chaque côté de l'axe. */
export const SIDE = 0.55
export const LANE = HALF - SIDE
/** Milieu de la voie, depuis le bord des terrains. */
const DRIVE = SIDE + LANE / 2

export interface Cell {
  i: number
  j: number
}
/** La place de l'horloge est au centre ; les quartiers viennent autour, dans cet ordre. */
export const cells: Cell[] = (() => {
  const list: Cell[] = []
  for (let i = -5; i <= 5; i++) for (let j = -4; j <= 5; j++) if (i !== 0 || j !== 0) list.push({ i, j })
  const first = ['0,1', '-1,0', '-1,1', '1,0', '1,1', '0,-1']
  const rank = ({ i, j }: Cell) => {
    const k = first.indexOf(`${i},${j}`)
    return k >= 0 ? k : 10 + Math.max(Math.abs(i), Math.abs(j - 0.4)) * 10 + Math.hypot(i, j - 0.4) + (i + j) * 0.001
  }
  return list.sort((a, b) => rank(a) - rank(b))
})()

export const cellX = (i: number) => i * CELL
/** La voie ferrée passe entre la place et le quartier de devant. */
export const cellY = (j: number) => j * CELL + (j >= 1 ? RAIL : 0)
export const railY = CELL - HALF + RAIL / 2

export const blockCount = (plots: number) => Math.min(cells.length, Math.ceil(plots / BLOCK))
export const cellOf = (plot: number): Cell | undefined => cells[Math.floor(plot / BLOCK)]
/** Coin arrière du terrain. */
export function plotAt(plot: number): { x: number; y: number } | null {
  const cell = cellOf(plot)
  if (!cell) return null
  const k = plot % BLOCK
  return { x: cellX(cell.i) + (k % 2) * PLOT, y: cellY(cell.j) + Math.floor(k / 2) * PLOT }
}

export interface Tile {
  x: number
  y: number
  w: number
  d: number
  kind: 'quartier' | 'place' | 'rail'
  /** Bord de l'île, à gauche et à droite. */
  edgeG: boolean
  edgeD: boolean
}
export interface Plan {
  tiles: Tile[]
  /** Limites du monde, rues comprises. */
  box: { x0: number; y0: number; x1: number; y1: number }
  /** Carrefours, et rues qui les relient. */
  nodes: { x: number; y: number }[]
  links: number[][]
  open: Cell[]
  /** Routes : chaque voie tourne autour de son quartier, en gardant sa droite. */
  roads: Roads
}
export interface Roads {
  nodes: { x: number; y: number; corner: string }[]
  /** Suites possibles depuis chaque virage. */
  links: { to: number; crossing: boolean; rail: boolean }[][]
}
function roadsOf(open: Cell[]): Roads {
  const nodes: Roads['nodes'] = []
  const links: Roads['links'] = []
  const first = new Map(open.map((c, k) => [`${c.i},${c.j}`, k * 4]))
  for (const { i, j } of open) {
    const [x0, x1, y0, y1] = [cellX(i) - DRIVE, cellX(i) + 2 * PLOT + DRIVE, cellY(j) - DRIVE, cellY(j) + 2 * PLOT + DRIVE]
    nodes.push({ x: x0, y: y0, corner: `${i},${j}` }, { x: x1, y: y0, corner: `${i + 1},${j}` }, { x: x1, y: y1, corner: `${i + 1},${j + 1}` }, { x: x0, y: y1, corner: `${i},${j + 1}` })
  }
  open.forEach(({ i, j }, k) => {
    // Coins : fond, droite, devant, gauche. Tout droit, on passe dans la voie du quartier voisin.
    const across = [[i, j - 1, 3], [i + 1, j, 0], [i, j + 1, 1], [i - 1, j, 2]] as const
    across.forEach(([a, b, turn], side) => {
      const list: Roads['links'][number] = [{ to: k * 4 + ((side + 1) % 4), crossing: false, rail: false }]
      const next = first.get(`${a},${b}`)
      if (next !== undefined) list.push({ to: next + turn, crossing: true, rail: Math.min(b, j) === 0 && b !== j })
      links.push(list)
    })
  })
  return { nodes, links }
}

export function planOf(plots: number): Plan {
  const open: Cell[] = [{ i: 0, j: 0 }, ...cells.slice(0, blockCount(plots))]
  const has = (i: number, j: number) => open.some((c) => c.i === i && c.j === j)
  const rail = (i: number) => has(i, 0) || has(i, 1)
  const tiles: Tile[] = open.map(({ i, j }) => ({
    x: cellX(i) - HALF, y: cellY(j) - HALF, w: CELL, d: CELL, kind: i === 0 && j === 0 ? 'place' : 'quartier',
    edgeG: j === 0 ? !rail(i) : !has(i, j + 1),
    edgeD: !has(i + 1, j),
  }))
  for (const i of new Set(open.filter((c) => c.j === 0 || c.j === 1).map((c) => c.i))) {
    tiles.push({ x: cellX(i) - HALF, y: CELL - HALF, w: CELL, d: RAIL, kind: 'rail', edgeG: !has(i, 1), edgeD: !rail(i + 1) })
  }
  const nodes: Plan['nodes'] = []
  const links: number[][] = []
  const index = new Map<string, number>()
  const node = (x: number, y: number) => {
    const key = `${x.toFixed(2)},${y.toFixed(2)}`
    const known = index.get(key)
    if (known !== undefined) return known
    index.set(key, nodes.length)
    nodes.push({ x, y })
    links.push([])
    return nodes.length - 1
  }
  const link = (a: number, b: number) => {
    if (links[a]!.includes(b)) return
    links[a]!.push(b)
    links[b]!.push(a)
  }
  // Les passants longent les quartiers, un peu à l'intérieur du bord.
  const inner = 0.2
  for (const { i, j } of open) {
    const [x0, x1, y0, y1] = [cellX(i) - inner, cellX(i) + 2 * PLOT + inner, cellY(j) - inner, cellY(j) + 2 * PLOT + inner]
    const [a, b, c, d] = [node(x0, y0), node(x1, y0), node(x1, y1), node(x0, y1)]
    link(a, b)
    link(b, c)
    link(c, d)
    link(d, a)
    if (has(i + 1, j)) {
      link(b, node(cellX(i + 1) - inner, y0))
      link(c, node(cellX(i + 1) - inner, y1))
    }
    if (has(i, j + 1)) {
      link(d, node(x0, cellY(j + 1) - inner))
      link(c, node(x1, cellY(j + 1) - inner))
    }
  }
  return {
    tiles: tiles.sort((a, b) => a.x + a.y - b.x - b.y), nodes, links, open, roads: roadsOf(open),
    box: { x0: Math.min(...tiles.map((t) => t.x)), y0: Math.min(...tiles.map((t) => t.y)), x1: Math.max(...tiles.map((t) => t.x + t.w)), y1: Math.max(...tiles.map((t) => t.y + t.d)) },
  }
}
