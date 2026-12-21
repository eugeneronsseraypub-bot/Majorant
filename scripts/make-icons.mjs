// Génère les icônes PNG de l'application sans dépendance graphique.
// Motif : une courbe croissante sous sa borne supérieure — un majorant.
import { mkdirSync, writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'

const BACKGROUND = [31, 92, 74]
const LINE = [244, 244, 242]
const BOUND = [140, 208, 180]

/** Distance d'un point au segment [a, b]. */
function distance(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax
  const dy = by - ay
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(px - ax - t * dx, py - ay - t * dy)
}

// Le motif tient dans la zone sûre des icônes « maskable » (80 % centraux).
const curve = Array.from({ length: 41 }, (_, i) => {
  const t = i / 40
  return [0.24 + 0.52 * t, 0.74 - 0.31 * (1 - Math.exp(-3.4 * t)) * 1.035]
})
const bound = [[0.24, 0.31], [0.76, 0.31]]

function pixel(x, y, size) {
  const cover = (d, half) => Math.max(0, Math.min(1, (half - d) * size + 0.5))
  let curveDistance = Infinity
  for (let i = 1; i < curve.length; i++) curveDistance = Math.min(curveDistance, distance(x, y, curve[i - 1], curve[i]))
  const a = cover(curveDistance, 0.034)
  const b = cover(distance(x, y, ...bound), 0.024)
  return [0, 1, 2].map((c) => {
    const withBound = BACKGROUND[c] * (1 - b) + BOUND[c] * b
    return Math.round(withBound * (1 - a) + LINE[c] * a)
  })
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data])
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), body.length + 4)
  return out
}

function png(size) {
  const raw = Buffer.alloc(size * (size * 3 + 1))
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      raw.set(pixel((col + 0.5) / size, (row + 0.5) / size, size), row * (size * 3 + 1) + 1 + col * 3)
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

mkdirSync('public/icons', { recursive: true })
for (const [name, size] of [['apple-touch-icon', 180], ['icon-192', 192], ['icon-512', 512]]) {
  writeFileSync(`public/icons/${name}.png`, png(size))
}
