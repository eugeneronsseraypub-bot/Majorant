/**
 * Décors du soir, dessinés : quelques formes et des dégradés, aucun fichier à charger.
 * Les couleurs viennent des variables `--ciel-*` et `--crete-*` ; le bas se fond dans la page.
 */
import { useId } from 'react'

export type SceneKind = 'nuit' | 'bivouac' | 'crepuscule' | 'lune'

/** Étoiles : position et taille fixes, pour que le ciel ne change pas à chaque affichage. */
const STARS: [number, number, number][] = [
  [22, 70, 1.1], [58, 34, 0.8], [96, 92, 1.3], [131, 48, 0.9], [168, 26, 1.2], [205, 78, 0.8], [243, 40, 1.4], [281, 96, 0.9],
  [318, 58, 1.1], [352, 30, 0.8], [372, 110, 1.3], [40, 132, 0.8], [148, 126, 0.9], [230, 140, 1.1], [300, 150, 0.8], [76, 168, 1],
]
const pine = (x: number, y: number, h: number) =>
  `M${x} ${y} l${h * 0.24} ${h * 0.42} h${-h * 0.12} l${h * 0.2} ${h * 0.38} h${-h * 0.64} l${h * 0.2} ${-h * 0.38} h${-h * 0.12} Z`
const PINES = [pine(300, 262, 60), pine(326, 276, 46), pine(354, 254, 66), pine(380, 272, 50), pine(12, 270, 56), pine(36, 284, 42)].join(' ')

export function Scene({ kind, tall = false, className = '' }: { kind: SceneKind; /** Plein écran de téléphone : plus de ciel au-dessus des mêmes montagnes. */ tall?: boolean; className?: string }) {
  const id = useId().replaceAll(':', '')
  const moon = kind === 'lune'
  const camp = kind === 'bivouac'
  const height = tall ? 844 : 420
  return (
    <svg viewBox={`0 0 390 ${height}`} preserveAspectRatio={tall ? 'none' : moon ? 'xMidYMin slice' : 'xMidYMax slice'} aria-hidden className={`scene scene-${kind} pointer-events-none absolute inset-0 size-full ${className}`}>
      <defs>
        <linearGradient id={`${id}ciel`} x1="0" y1="0" x2="0" y2="1">
          <stop offset={tall ? 0.05 : 0.11} stopColor="var(--ciel-1)" />
          <stop offset="0.42" stopColor="var(--ciel-2)" />
          <stop offset="0.72" stopColor="var(--ciel-3)" />
        </linearGradient>
        <radialGradient id={`${id}lueur`}>
          <stop offset="0" stopColor="var(--lueur)" stopOpacity="0.75" />
          <stop offset="1" stopColor="var(--lueur)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}bas`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--bg)" stopOpacity="0" />
          <stop offset="1" stopColor="var(--bg)" />
        </linearGradient>
      </defs>
      <rect width={390} height={height} fill={`url(#${id}ciel)`} />
      <g className="scene-etoiles" fill="#fff">
        {STARS.map(([x, y, r]) => <circle key={`${x}-${y}`} cx={x} cy={tall ? y * 2.1 : y} r={r} />)}
      </g>
      <g transform={tall ? 'translate(0 344)' : undefined}>
      {moon ? (
        <>
          <circle cx={228} cy={104} r={92} fill={`url(#${id}lueur)`} />
          <path d="M230 66 A36 36 0 1 0 256 120 A30 30 0 0 1 230 66 Z" fill="var(--lune)" />
        </>
      ) : (
        <ellipse cx={camp ? 312 : 205} cy={300} rx={camp ? 130 : 230} ry={camp ? 90 : 105} fill={`url(#${id}lueur)`} />
      )}
      {!moon && <path d="M0 262 L46 224 L84 252 L138 190 L176 232 L214 206 L262 254 L304 212 L346 246 L390 216 V420 H0 Z" fill="var(--crete-1)" />}
      <path d="M0 306 Q40 268 88 288 Q132 250 182 284 Q226 262 268 290 Q320 256 390 292 V420 H0 Z" fill="var(--crete-2)" />
      {!moon && <path d={PINES} fill="var(--crete-3)" />}
      <path d="M0 344 Q70 306 150 330 Q240 352 300 326 Q350 310 390 326 V500 H0 Z" fill="var(--crete-3)" />
      {camp && (
        <g>
          <path d="M296 342 L330 330 M330 342 L296 330" stroke="#200c08" strokeWidth={6} strokeLinecap="round" />
          <path d="M313 296 Q328 314 324 328 Q320 338 312 338 Q302 338 300 326 Q300 316 308 310 Q308 318 312 318 Q314 308 313 296 Z" fill="#ffb04d" />
          <path d="M313 316 Q320 324 318 331 Q315 336 311 335 Q306 332 308 325 Q312 324 313 316 Z" fill="#ffe3a6" />
        </g>
      )}
      <rect y={300} width={390} height={tall ? 200 : 120} fill={`url(#${id}bas)`} />
      </g>
    </svg>
  )
}
