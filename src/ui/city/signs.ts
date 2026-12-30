/** Pictogrammes des bulles et dirigeable, tracés au trait. Peints d'avance, comme le reste. */
import type { BubbleIcon } from '../../planning/city-view'
import type { Pen } from './pen'

export function airship(p: Pen, z: number) {
  const { c, u } = p
  const [a, b] = p.at(0, 0, z)
  const k = u / 41
  c.save()
  c.translate(a, b)
  c.scale(k, k)
  const fill = (color: string, path: string) => {
    c.fillStyle = p.ink(color)
    c.fill(new Path2D(path))
  }
  fill('#d9824f', 'M-92 0C-70 -44 48 -48 96 -4C52 40 -66 40 -92 0Z')
  fill('#a5552e', 'M-92 0C-66 40 52 40 96 -4C50 14 -50 16 -92 0Z')
  c.strokeStyle = p.ink('#e2b355')
  c.lineWidth = 4
  c.stroke(new Path2D('M-40 -31C-52 -10 -50 14 -38 28M10 -38C2 -12 4 16 12 32M56 -30C52 -10 54 10 58 22'))
  fill('#6b9a92', 'M-84 -4L-112 -24L-104 0L-112 22L-82 6Z')
  fill('#6b4a34', 'M-22 34L-16 50H40L46 32Z')
  c.fillStyle = '#ffd27a'
  for (let i = 0; i < 4; i++) c.fillRect(-12 + i * 13, 37, 7, 6)
  c.restore()
}

/** Pictogrammes des bulles, tracés au trait. */
export function sign(c: CanvasRenderingContext2D, icon: Exclude<BubbleIcon, 'pieces' | 'metal'>, x: number, y: number, s: number) {
  const line = (...points: number[]) => {
    c.beginPath()
    for (let i = 0; i < points.length; i += 2) c.lineTo(x + points[i]! * s, y + points[i + 1]! * s)
    c.stroke()
  }
  switch (icon) {
    case 'plus':
      line(-0.8, 0, 0.8, 0)
      return line(0, -0.8, 0, 0.8)
    case 'decision':
      line(0, -0.9, 0, 0.25)
      c.beginPath()
      c.arc(x, y + 0.8 * s, 0.17 * s, 0, Math.PI * 2)
      return c.fill()
    case 'panne':
      c.beginPath()
      c.arc(x + 0.42 * s, y - 0.42 * s, 0.46 * s, -0.2, Math.PI * 1.45)
      c.stroke()
      return line(0.1, -0.1, -0.85, 0.85)
    case 'usure':
      line(0, -0.95, 0.9, 0.7, -0.9, 0.7, 0, -0.95)
      return line(0, -0.3, 0, 0.25)
    case 'froid':
      for (let k = 0; k < 3; k++) {
        const [a, b] = [Math.cos((k * Math.PI) / 3 + Math.PI / 6), Math.sin((k * Math.PI) / 3 + Math.PI / 6)]
        line(-a, -b, a, b)
      }
      return
    case 'coffre':
      line(-0.9, -0.1, -0.9, 0.75, 0.9, 0.75, 0.9, -0.1, -0.9, -0.1, -0.65, -0.75, 0.65, -0.75, 0.9, -0.1)
      return line(0, -0.1, 0, 0.3)
  }
}
