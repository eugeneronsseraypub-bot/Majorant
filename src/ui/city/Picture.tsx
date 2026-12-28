import { useEffect, useRef } from 'react'
import { studio, toneOf } from './light'
import { Pen } from './pen'
import { Surfaces } from './surfaces'

const tone = toneOf(studio)
const kit = { light: studio, surfaces: new Surfaces(studio) }

/** Petite image peinte une fois. `box` : largeur et hauteur du dessin, et ce qui dépasse sous son origine, en unités de la ville. */
export function Picture({ draw, box, size = 64, className = '' }: { draw: (p: Pen) => void; box: { w: number; h: number; low: number }; size?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { w, h, low } = box
  useEffect(() => {
    const canvas = ref.current
    const c = canvas?.getContext('2d')
    if (!canvas || !c) return
    const scale = Math.min(3, window.devicePixelRatio || 1)
    canvas.width = canvas.height = Math.round(size * scale)
    const u = Math.min(canvas.width / w, canvas.height / h)
    draw(new Pen(c, canvas.width / 2, (canvas.height + h * u) / 2 - low * u, u, tone, kit))
  }, [draw, w, h, low, size])
  return <canvas ref={ref} aria-hidden style={{ width: size, height: size }} className={`shrink-0 ${className}`} />
}
