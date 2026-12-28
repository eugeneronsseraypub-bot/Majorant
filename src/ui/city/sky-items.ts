/** Petites images des coffres et de leurs objets, dessinées comme la ville. */
import type { DecorId } from '../../domain/schema'
import type { ChestTier } from '../../planning/city-rules'
import { airship } from './engine'
import { brass, copper, iron, verdigris, wood } from './palette'
import type { Faces, Pen } from './pen'
import { decorItem, vault } from './props'

const skins: Record<ChestTier, { body: Faces; band: Faces }> = {
  simple: { body: wood, band: iron },
  beau: { body: copper, band: verdigris },
  grand: { body: verdigris, band: brass },
}
/** Coffre à couvercle bombé, bandes et serrure de métal. */
export function chest(p: Pen, tier: ChestTier) {
  const { body, band } = skins[tier]
  p.pad(0, 0, 0, 1.15, '#0f1f20', 0.45)
  const b = { x: -1, y: -0.65, z: 0, w: 2, d: 1.3, h: 0.8 }
  p.box(b, body)
  vault(p, { x: -1, y: -0.65, z: 0.8, w: 2, d: 1.3 }, 0.62, body.t ?? body.g, body.g, body.d, band.g)
  p.rect(b, 'g', 0, 0.66, 1, 0.8, band.g)
  p.rect(b, 'd', 0, 0.66, 1, 0.8, band.d)
  for (const k of [0, 0.28, 0.66, 0.94]) p.rect(b, 'g', k, 0, k + 0.06, 0.8, band.g)
  for (const k of [0, 0.9]) p.rect(b, 'd', k, 0, k + 0.1, 0.8, band.d)
  p.rect(b, 'g', 0.42, 0.36, 0.58, 0.8, '#f5d487')
  p.rect(b, 'g', 0.48, 0.46, 0.52, 0.66, '#2b1a12')
}

/** Un objet de coffre, y compris ceux qui vivent dans le ciel. */
export function decorPicture(p: Pen, id: DecorId) {
  const { c, u } = p
  const [a, b] = p.at(0, 0, 0.6)
  const dot = (x: number, y: number, r: number, color: string) => {
    c.fillStyle = color
    c.beginPath()
    c.arc(a + x * u, b + y * u, r * u, 0, Math.PI * 2)
    c.fill()
  }
  switch (id) {
    case 'oiseaux':
      for (const [x, y, s] of [[-0.5, 0.1, 1], [0.55, -0.45, 0.8], [0.4, 0.55, 0.65]] as const) p.line([[a + (x - 0.5 * s) * u, b + (y - 0.28 * s) * u], [a + x * u, b + y * u], [a + (x + 0.5 * s) * u, b + (y - 0.28 * s) * u]], '#f5d487', 0.13 * s)
      return
    case 'dirigeable':
      c.save()
      c.translate(a, b)
      c.scale(0.44, 0.44)
      c.translate(-a, -b)
      airship(p, 0.6)
      return c.restore()
    case 'feux':
      for (const [x, y, s, color] of [[-0.3, 0, 1, '#ffcf70'], [0.7, -0.5, 0.6, '#9fe0d0'], [0.6, 0.6, 0.5, '#f2a0b8']] as const) for (let i = 0; i < 14; i++) dot(x + Math.cos((i / 14) * Math.PI * 2) * s * (i % 2 ? 0.85 : 0.5), y + Math.sin((i / 14) * Math.PI * 2) * s * (i % 2 ? 0.85 : 0.5), 0.07, color)
      return
    case 'neige':
      for (let i = 0; i < 16; i++) dot((i % 4) * 0.7 - 1.05 + 0.3 * Math.sin(i * 5), Math.floor(i / 4) * 0.65 - 1 + 0.25 * Math.cos(i * 7), 0.07 + (i % 3) * 0.03, '#ffffff')
      return
    case 'aurore':
      for (const [y, color] of [[-0.5, '#6fe0b8'], [0, '#b39ae0'], [0.45, '#6fe0b8']] as const) {
        c.globalAlpha = 0.6
        p.line(Array.from({ length: 17 }, (_, i) => [a + (i / 16 - 0.5) * 2.6 * u, b + (y + 0.18 * Math.sin(i * 0.7 + y * 4)) * u]), color, 0.3)
        c.globalAlpha = 1
      }
      return
    default:
      decorItem(p, id)
  }
}
