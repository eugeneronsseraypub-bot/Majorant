/** Maîtrise en images : anneau, courbe dans le temps, médaille. Chaque dessin a son équivalent en texte. */
import { useId, useState, type ReactNode } from 'react'
import type { HistoryPoint } from '../../pedagogy/history'

/** Anneau d'une part entre 0 et 1. */
export function Ring({ value, size, stroke, label, tone = 'gain', children }: { value: number; size: number; stroke: number; label?: string; tone?: 'gain' | 'soir'; children?: ReactNode }) {
  const id = useId().replaceAll(':', '')
  const radius = (size - stroke) / 2
  const length = 2 * Math.PI * radius
  const part = Math.max(0, Math.min(1, value))
  return (
    <div className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} className="absolute inset-0 -rotate-90">
        <defs>
          <linearGradient id={id} x1="1" y1="0.7" x2="0" y2="0.2">
            <stop offset="0" stopColor={tone === 'gain' ? 'var(--anneau-1)' : '#ffe6bd'} />
            <stop offset="1" stopColor={tone === 'gain' ? 'var(--anneau-2)' : '#ffb07f'} />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={tone === 'gain' ? 'var(--sunken)' : '#ffffff'} strokeOpacity={tone === 'gain' ? 1 : 0.22} strokeWidth={stroke} />
        {part > 0 && <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={`url(#${id})`} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${part * length} ${length}`} />}
      </svg>
      <div className="relative text-center">{children}</div>
    </div>
  )
}

const percent = (value: number) => `${Math.round(value * 100)} %`

/** Tangentes horizontales : la courbe ne dépasse jamais les valeurs réelles. */
function smooth(points: [number, number][]): string {
  return points.map(([x, y], i) => {
    if (i === 0) return `M${x.toFixed(1)} ${y.toFixed(1)}`
    const [px, py] = points[i - 1]!
    const middle = ((px + x) / 2).toFixed(1)
    return `C${middle} ${py.toFixed(1)} ${middle} ${y.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`
  }).join(' ')
}
/** Haut de l'échelle : le quart juste au-dessus de la plus grande valeur. */
const ceiling = (values: number[]) => Math.min(1, Math.max(0.25, Math.ceil((Math.max(...values) + 0.02) * 4) / 4))

const W = 358, H = 168, LEFT = 40, RIGHT = 14, TOP = 26, BOTTOM = 28

/** Courbe de maîtrise. Un appui sur un jour affiche sa valeur. */
export function ProgressChart({ points, labels, title }: { points: HistoryPoint[]; labels: string[]; title: string }) {
  const id = useId().replaceAll(':', '')
  const [picked, setPicked] = useState<number | null>(null)
  const known = points.flatMap((p, i) => (p.value === null ? [] : [{ i, value: p.value }]))
  if (known.length === 0) return null
  const top = ceiling(known.map((k) => k.value))
  const step = points.length > 1 ? (W - LEFT - RIGHT) / (points.length - 1) : 0
  const at = (i: number, value: number): [number, number] => [LEFT + i * step, H - BOTTOM - (value / top) * (H - TOP - BOTTOM)]
  const line = known.map((k) => at(k.i, k.value))
  const shown = known.find((k) => k.i === picked) ?? known.at(-1)!
  const [sx, sy] = at(shown.i, shown.value)
  return (
    <figure className="mx-auto max-w-[460px]">
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full touch-pan-y" role="img" aria-label={`${title} : ${known.map((k) => `${labels[k.i]} ${percent(k.value)}`).join(', ')}`}>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--accent)" stopOpacity="0.42" />
            <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((share) => {
          const y = at(0, top * share)[1]
          return (
            <g key={share}>
              <path d={`M${LEFT} ${y} H${W - RIGHT}`} stroke="var(--line)" strokeWidth={1} />
              <text x={LEFT - 8} y={y + 4} textAnchor="end" fontSize={12} fill="var(--muted)">{Math.round(top * share * 100)}{share === 1 && ' %'}</text>
            </g>
          )
        })}
        {line.length > 1 && <path d={`${smooth(line)} L${line.at(-1)![0]} ${H - BOTTOM} L${line[0]![0]} ${H - BOTTOM} Z`} fill={`url(#${id})`} />}
        <path d={`M${sx} ${sy} V${H - BOTTOM}`} stroke="var(--accent)" strokeWidth={1} strokeDasharray="2 4" />
        {line.length > 1 && <path d={smooth(line)} fill="none" stroke="var(--accent)" strokeWidth={2.5} strokeLinecap="round" />}
        {line.map(([x, y], n) => <circle key={n} cx={x} cy={y} r={3.5} fill="var(--accent)" stroke="var(--bg)" strokeWidth={2} />)}
        <circle cx={sx} cy={sy} r={6} fill="var(--ink)" stroke="var(--accent)" strokeWidth={3} />
        <text x={Math.min(W - RIGHT - 14, Math.max(LEFT + 14, sx))} y={sy - 13} textAnchor="middle" fontSize={14} fontWeight={700} fill="var(--ink)">{percent(shown.value)}</text>
        {labels.map((label, i) => (
          <text key={i} x={at(i, 0)[0]} y={H - 8} textAnchor={points.length === 1 ? 'start' : 'middle'} fontSize={12} fontWeight={i === shown.i ? 700 : 400} fill={i === shown.i ? 'var(--ink)' : 'var(--muted)'}>{label}</text>
        ))}
        {known.map((k) => <rect key={k.i} x={at(k.i, 0)[0] - Math.max(step, 44) / 2} y={0} width={Math.max(step, 44)} height={H} fill="transparent" onPointerEnter={() => setPicked(k.i)} onClick={() => setPicked(k.i)} />)}
      </svg>
    </figure>
  )
}

/** La même courbe en miniature, sans axe : la valeur est écrite à côté. */
export function Sparkline({ points, className = '' }: { points: HistoryPoint[]; className?: string }) {
  const id = useId().replaceAll(':', '')
  const known = points.flatMap((p, i) => (p.value === null ? [] : [{ i, value: p.value }]))
  if (known.length < 2) return null
  const top = ceiling(known.map((k) => k.value))
  const line = known.map((k): [number, number] => [4 + (k.i * 112) / (points.length - 1), 40 - (k.value / top) * 32])
  const [x, y] = line.at(-1)!
  return (
    <svg viewBox="0 0 122 44" aria-hidden className={className}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--accent)" stopOpacity="0.45" />
          <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${smooth(line)} L${x} 44 L${line[0]![0]} 44 Z`} fill={`url(#${id})`} />
      <path d={smooth(line)} fill="none" stroke="var(--accent)" strokeWidth={2.2} strokeLinecap="round" />
      <circle cx={x} cy={y} r={3.4} fill="var(--ink)" />
    </svg>
  )
}

const HEX = 'M80 10 L140 44 V112 L80 146 L20 112 V44 Z'
const HEX_IN = 'M80 28 L124 53 V103 L80 128 L36 103 V53 Z'
const STAR = 'M80 48 L88.8 67.8 L110.4 70.1 L94.3 84.6 L98.8 105.9 L80 95 L61.2 105.9 L65.7 84.6 L49.6 70.1 L71.2 67.8 Z'

/** Médaille du défi : dorée une fois relevé, en attente avant. */
export function Medal({ won, size = 132 }: { won: boolean; size?: number }) {
  const id = useId().replaceAll(':', '')
  return (
    <svg viewBox="0 0 160 156" width={size} height={(size * 156) / 160} aria-hidden className="overflow-visible">
      <defs>
        <radialGradient id={`${id}h`}>
          <stop offset="0" stopColor="#ffb547" stopOpacity="0.55" />
          <stop offset="1" stopColor="#ffb547" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}o`} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor="#ffe3a0" />
          <stop offset="0.5" stopColor="#ffab35" />
          <stop offset="1" stopColor="#c05f12" />
        </linearGradient>
        <linearGradient id={`${id}i`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5a2619" />
          <stop offset="1" stopColor="#260f0a" />
        </linearGradient>
      </defs>
      <circle cx={80} cy={78} r={104} fill={`url(#${id}h)`} opacity={won ? 1 : 0.6} />
      <path d={HEX} fill={`url(#${id}o)`} stroke="#ffd98a" strokeWidth={3} strokeLinejoin="round" />
      <path d={HEX_IN} fill={`url(#${id}i)`} stroke="#8f4710" strokeWidth={3} strokeLinejoin="round" />
      <path d={STAR} fill={won ? `url(#${id}o)` : 'none'} stroke="#ffcf74" strokeWidth={4} strokeLinejoin="round" />
    </svg>
  )
}
