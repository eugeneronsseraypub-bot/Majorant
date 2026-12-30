/** Ramasser au doigt : l'effet est immédiat ; l'écriture suit, une seule pour plusieurs appuis rapprochés. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { collect, type Chief } from '../../data/city-journal'
import type { City } from '../../planning/city'
import { harvestWords, readyIn, type Ready } from '../../planning/city-view'

/** Les pièces arrivent en haut quand le compteur monte. */
const WAIT_MS = 500
/** Entre deux bâtiments, quand un seul appui vide tout. */
const WAVE_MS = 70
/** Temps que met l'écran à relire la ville une fois la récolte écrite. */
const SETTLE_MS = 400

export interface Pop {
  id: number
  x: number
  y: number
  text: string
  gold: boolean
}
type Burst = (ready: Ready) => readonly [number, number] | null

export function useHarvest(city: City | null, chief: Chief, burst: Burst) {
  const [taken, setTaken] = useState<ReadonlySet<number>>(new Set())
  const [pops, setPops] = useState<Pop[]>([])
  const [told, setTold] = useState('')
  const queue = useRef(new Set<number>())
  const timer = useRef(0)
  const seq = useRef(0)
  const latest = useRef({ chief, burst })
  latest.current = { chief, burst }
  const ready = useMemo(() => (city ? readyIn(city).filter((r) => !taken.has(r.plot)) : []), [city, taken])

  const flush = useCallback(() => {
    clearTimeout(timer.current)
    const plots = [...queue.current]
    if (plots.length === 0) return
    queue.current.clear()
    const release = () => setTaken((t) => new Set([...t].filter((n) => !plots.includes(n) || queue.current.has(n))))
    // Une récolte refusée laisse tout en place : la bulle revient.
    collect(latest.current.chief, plots).then(() => setTimeout(release, SETTLE_MS), release)
  }, [])
  useEffect(() => {
    const leave = () => document.visibilityState === 'hidden' && flush()
    document.addEventListener('visibilitychange', leave)
    return () => {
      document.removeEventListener('visibilitychange', leave)
      flush()
    }
  }, [flush])

  const show = (r: Ready) => {
    const spot = latest.current.burst(r)
    const text = r.coins < 1 && r.metal < 1 ? 'Réserve pleine' : `+${harvestWords(r)}`
    if (spot) setPops((all) => [...all.slice(-20), { id: ++seq.current, x: spot[0], y: spot[1], text, gold: r.gold }])
  }
  /** Faux s'il n'y a rien à ramasser ici. */
  const take = (plot: number): boolean => {
    const r = ready.find((x) => x.plot === plot)
    if (!r) return false
    show(r)
    if (r.coins < 1 && r.metal < 1) return true
    setTold(`${harvestWords(r)} en réserve`)
    queue.current.add(plot)
    setTaken((t) => new Set(t).add(plot))
    clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, WAIT_MS)
    return true
  }
  const takeAll = () => {
    const all = ready.filter((r) => r.coins >= 1 || r.metal >= 1)
    all.forEach((r, i) => {
      queue.current.add(r.plot)
      setTimeout(() => show(r), i * WAVE_MS)
    })
    setTaken((t) => new Set([...t, ...all.map((r) => r.plot)]))
    clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, WAIT_MS + all.length * WAVE_MS)
  }
  return { taken, ready, take, takeAll, flush, pops, told, drop: (id: number) => setPops((all) => all.filter((p) => p.id !== id)) }
}

/** « +120 pièces » au-dessus du bâtiment touché. */
export function Pops({ pops, told, onEnd }: { pops: Pop[]; told: string; onEnd: (id: number) => void }) {
  return (
    <>
      <p className="sr-only" aria-live="polite">{told}</p>
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        {pops.map((p) => (
          <span key={p.id} onAnimationEnd={() => onEnd(p.id)} style={{ left: p.x, top: p.y }} className={`gain-vole absolute rounded-full px-3 py-1 text-[17px] font-bold whitespace-nowrap tabular-nums ${p.gold ? 'bg-gold text-[#2b1a12]' : 'bg-bg/85 text-gold'}`}>{p.gold && '×3 '}{p.text}</span>
        ))}
      </div>
    </>
  )
}

/** Un nombre qui monte jusqu'à sa nouvelle valeur. Il descend d'un coup : un prix payé n'est pas une fête. */
export function useRolling(value: number, still: boolean): number {
  const [shown, setShown] = useState(value)
  const now = useRef(value)
  useEffect(() => {
    const [from, start] = [now.current, performance.now()]
    const set = (n: number) => setShown((now.current = n))
    if (still || value <= from) return set(value)
    let frame = requestAnimationFrame(function step() {
      const k = Math.min(1, (performance.now() - start) / 600)
      set(from + (value - from) * (1 - (1 - k) ** 3))
      if (k < 1) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [value, still])
  return shown
}
