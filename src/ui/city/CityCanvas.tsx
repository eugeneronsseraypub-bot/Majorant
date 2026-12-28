/** La ville au doigt : glisser, pincer, toucher. Le dessin est dans `engine.ts`. */
import { useEffect, useRef, type PointerEvent } from 'react'
import type { CityScene } from '../../planning/city-view'
import { CityEngine, type Hit } from './engine'

const TAP = 9

export function CityCanvas({ scene, now, still, selected = null, covered = 0, insets, onHit }: {
  scene: CityScene
  now: Date
  still: boolean
  /** Terrain entouré et ramené dans la partie visible. */
  selected?: number | null
  /** Bas de l'écran caché par un panneau, en pixels. */
  covered?: number
  /** Place prise par les boutons. */
  insets: { top: number; bottom: number }
  onHit?: (hit: Hit) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const engine = useRef<CityEngine | null>(null)

  useEffect(() => {
    const element = canvas.current
    // Certains navigateurs et les tests n'ont pas de dessin : la liste des terrains suffit alors pour jouer.
    if (!element?.getContext('2d')) return
    const city = new CityEngine(element, { still })
    engine.current = city
    const measure = () => city.resize(element.clientWidth, element.clientHeight, Math.min(3, window.devicePixelRatio || 1))
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    const show = () => city.wake()
    document.addEventListener('visibilitychange', show)
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const box = element.getBoundingClientRect()
      city.zoom(Math.exp(-event.deltaY * 0.0016), event.clientX - box.left, event.clientY - box.top)
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', show)
      element.removeEventListener('wheel', wheel)
      city.stop()
      engine.current = null
    }
  }, [still])
  useEffect(() => engine.current?.setInsets(insets.top, insets.bottom), [insets.top, insets.bottom, still])
  useEffect(() => engine.current?.setScene(scene, now), [scene, now, still])
  useEffect(() => engine.current?.focus(selected, covered), [selected, covered, still])

  const fingers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef({ moved: 0, at: 0, vx: 0, vy: 0 })
  const spot = (event: PointerEvent) => {
    const box = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }
  const down = (event: PointerEvent) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    if (fingers.current.size === 0) gesture.current = { moved: 0, at: event.timeStamp, vx: 0, vy: 0 }
    fingers.current.set(event.pointerId, spot(event))
    engine.current?.hold()
  }
  const move = (event: PointerEvent) => {
    const before = fingers.current.get(event.pointerId)
    const city = engine.current
    if (!before || !city) return
    const now = spot(event)
    const g = gesture.current
    const [dx, dy] = [now.x - before.x, now.y - before.y]
    g.moved += Math.hypot(dx, dy)
    const others = [...fingers.current].filter(([id]) => id !== event.pointerId).map(([, p]) => p)
    fingers.current.set(event.pointerId, now)
    if (g.moved < TAP) return
    const other = others[0]
    if (other) {
      const [was, is] = [Math.hypot(before.x - other.x, before.y - other.y), Math.hypot(now.x - other.x, now.y - other.y)]
      city.pan(dx / 2, dy / 2)
      if (was > 10) city.zoom(is / was, (now.x + other.x) / 2, (now.y + other.y) / 2)
      g.vx = g.vy = 0
    } else {
      city.pan(dx, dy)
      const dt = Math.max(1, event.timeStamp - g.at) / 1000
      g.vx = 0.7 * (dx / dt) + 0.3 * g.vx
      g.vy = 0.7 * (dy / dt) + 0.3 * g.vy
    }
    g.at = event.timeStamp
  }
  const up = (event: PointerEvent) => {
    const known = fingers.current.delete(event.pointerId)
    if (!known || fingers.current.size > 0) return
    const g = gesture.current
    const city = engine.current
    if (event.type === 'pointercancel') return
    const { x, y } = spot(event)
    if (g.moved < TAP) onHit?.(city?.hit(x, y) ?? null)
    // Doigt immobile avant de se lever : pas d'élan.
    else if (event.timeStamp - g.at < 60) city?.fling(g.vx, g.vy)
  }
  return <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full touch-none select-none" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
}
