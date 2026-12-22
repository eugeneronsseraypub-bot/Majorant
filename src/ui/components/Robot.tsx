/**
 * Jarvis en robot : casque clair, visière sombre, yeux lumineux, π sur la poitrine. Il flotte.
 * Volumes par dégradés, sans filtre ni flou : rien ne coûte au téléphone.
 */
import { useId, type CSSProperties } from 'react'
import { moodLabels } from '../../pedagogy/mascot'
import { Face, poses, Star, type Pose } from './face'
import type { MascotProps } from './Mascot'

/** Couleurs du visage : des traits de lumière sur la visière, dans les deux thèmes. */
const lit = { '--ink': '#ffc685', '--accent': '#ff9d70', '--accent-soft': '#ffffff' } as CSSProperties
const PI = 'M-9 -5.5 Q-7 -8 -3.5 -8 L9 -8 M-3.5 -8 L-5.5 7 M4 -8 L4 4 Q4 7.5 8 6.5'
const VISOR = 'M120 50 C154 50 171 62 171 87 C171 112 154 122 120 122 C86 122 69 112 69 87 C69 62 86 50 120 50 Z'

export function Robot({ mood, size = 96, accessories = [], animate = true, big = false, greeting = false, posture = 'debout', className = '' }: MascotProps) {
  const id = useId().replaceAll(':', '')
  const url = (name: string) => `url(#${id}${name})`
  const asleep = posture === 'sommeil'
  const reading = posture === 'lecture'
  const base = poses[mood]
  const pose: Pose = asleep
    ? { ...poses.fatigue, eyes: 'ferme', brows: poses.neutre.brows, mouth: 'M56 69 Q60 71.5 64 69' }
    : reading ? { ...base, eyes: base.eyes === 'plisse' ? 'ovale' : base.eyes, look: [0, 3], brows: poses.neutre.brows, mouth: base.eyes === 'plisse' ? poses.neutre.mouth : base.mouth } : base
  const still = asleep || reading
  /** En petit, seul le visage se lit : on cadre la tête. */
  const bust = size <= 60 && !still
  const celebrate = !still && (mood === 'fete' || big)
  const enter = still ? '' : greeting ? 'saut' : celebrate ? 'fete' : pose.enter
  const armMoves = greeting ? (['', 'salut'] as const) : (pose.armMoves ?? ['', ''])
  const arms: [number, number] = greeting && mood !== 'fete' ? [pose.arms[0], -120] : pose.arms
  const [tilt, drop] = asleep ? [15, 14] : reading ? [5, 3] : pose.head
  return (
    <svg
      viewBox={asleep ? '0 34 240 170' : bust ? '36 18 168 168' : '20 20 200 200'}
      width={size}
      height={asleep ? (size * 170) / 240 : size}
      role="img"
      aria-label={`Jarvis, ${asleep ? 'endormi' : moodLabels[mood]}`}
      className={`mascot shrink-0 ${bust ? 'overflow-hidden rounded-full' : 'overflow-visible'} ${animate ? '' : 'mascot-still'} ${className}`}
      data-mood={mood}
    >
      <defs>
        <linearGradient id={`${id}coque`} x1="0.2" y1="0" x2="0.85" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.45" stopColor="#fbe9df" />
          <stop offset="1" stopColor="#d9a48e" />
        </linearGradient>
        <linearGradient id={`${id}ombre`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a8543c" />
          <stop offset="1" stopColor="#4f2119" />
        </linearGradient>
        <linearGradient id={`${id}visiere`} x1="0.2" y1="0" x2="0.7" y2="1">
          <stop offset="0" stopColor="#4d261c" />
          <stop offset="0.5" stopColor="#220f0b" />
          <stop offset="1" stopColor="#100605" />
        </linearGradient>
        <radialGradient id={`${id}halo`}>
          <stop offset="0" stopColor="#ff9a4d" stopOpacity="0.55" />
          <stop offset="1" stopColor="#ff9a4d" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}nuage`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffdcc6" />
          <stop offset="0.55" stopColor="#c9775a" />
          <stop offset="1" stopColor="#58261b" />
        </linearGradient>
        <linearGradient id={`${id}livre`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#d0592f" />
          <stop offset="1" stopColor="#612116" />
        </linearGradient>
      </defs>
      {!asleep && <ellipse cx={120} cy={reading ? 219 : 216} rx={reading ? 58 : 34} ry={reading ? 6 : 4.5} fill="#0d0504" opacity={0.35} />}
      {/* La clé relance les animations d'entrée à chaque changement d'humeur. */}
      <g key={`${mood}-${big}-${greeting}-${posture}`} className={enter ? `mascot-${enter}` : ''}>
        <g className={asleep ? 'mascot-souffle' : 'mascot-bob'}>
          {asleep && <ellipse cx={160} cy={156} rx={42} ry={28} fill={url('coque')} />}
          {!still && (
            <>
              <Arm side={-1} angle={arms[0]} move={armMoves[0]} shell={url('coque')} joint={url('ombre')} />
              <Arm side={1} angle={arms[1]} move={armMoves[1]} shell={url('coque')} joint={url('ombre')} />
            </>
          )}
          {!asleep && (
            <>
              <ellipse cx={120} cy={138} rx={20} ry={9} fill={url('ombre')} />
              <path d="M82 158 Q84 139 104 138 L136 138 Q156 139 158 158 Q160 192 136 205 Q120 212 104 205 Q80 192 82 158 Z" fill={url('coque')} />
              <path d="M88 158 Q90 145 104 143" fill="none" stroke="#fff" strokeWidth={3} strokeLinecap="round" opacity={0.9} />
            </>
          )}
          {!still && (
            <g style={lit}>
              <circle cx={120} cy={170} r={24} fill={url('halo')} />
              <circle cx={120} cy={170} r={15.5} fill={url('visiere')} />
              <path d={PI} transform="translate(120 170.5) scale(0.95)" fill="none" stroke="var(--ink)" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
            </g>
          )}
          {accessories.includes('echarpe') && !asleep && (
            <g>
              <path d="M84 137 Q120 153 156 137 L158 149 Q120 167 82 149 Z" fill="#f27043" />
              <path d="M140 150 L155 147 L156 178 L143 176 Z" fill="#d2562b" />
            </g>
          )}
          {reading && <Book shell={url('coque')} cover={url('livre')} />}
          <g className="mascot-head" style={{ transform: `rotate(${tilt}deg) translateY(${drop}px)` }}>
            <rect x={42} y={66} width={22} height={40} rx={11} fill={url('ombre')} />
            <rect x={176} y={66} width={22} height={40} rx={11} fill={url('ombre')} />
            <rect x={41} y={74} width={6} height={24} rx={3} fill="#ffc685" opacity={0.85} />
            <rect x={193} y={74} width={6} height={24} rx={3} fill="#ffc685" opacity={0.85} />
            <path d="M120 32 C163 32 185 52 185 87 C185 121 163 137 120 137 C77 137 55 121 55 87 C55 52 77 32 120 32 Z" fill={url('coque')} />
            <path d="M72 56 Q84 41 108 38" fill="none" stroke="#fff" strokeWidth={5} strokeLinecap="round" opacity={0.95} />
            <path d={VISOR} fill={url('visiere')} />
            <path d={VISOR} fill="none" stroke="#d9a48e" strokeWidth={1.6} opacity={0.8} />
            <path d="M80 72 Q90 57 112 56" fill="none" stroke="#ffcfa6" strokeWidth={3} strokeLinecap="round" opacity={0.45} />
            {accessories.includes('etoile') && <g fill="#ffc04d"><Star x={120} y={26} r={11} /></g>}
            <g style={lit}>
              <circle cx={104} cy={85} r={19} fill={url('halo')} />
              <circle cx={136} cy={85} r={19} fill={url('halo')} />
              {/* Cadre et non « transform » : la feuille de style recentre les transformations de la mascotte, le visage glisserait. */}
              <svg x={40.8} y={12.08} width={158.4} height={158.4} viewBox="0 0 120 120" overflow="visible">
                <Face pose={pose} glasses={accessories.includes('lunettes')} plain />
              </svg>
            </g>
          </g>
        </g>
        {asleep && (
          <>
            <path d="M18 196 Q2 196 4 178 Q8 162 28 164 Q30 140 58 142 Q72 124 94 138 Q112 122 132 138 Q152 128 164 146 Q188 134 200 156 Q226 150 234 172 Q240 196 214 197 Z" fill={url('nuage')} />
            <path d="M28 166 Q34 146 58 146 M96 142 Q112 130 130 142 M166 150 Q186 142 198 160" fill="none" stroke="#fff0e6" strokeWidth={3} strokeLinecap="round" opacity={0.7} />
            <g fill="var(--accent)" fontWeight={700}>
              <text x={186} y={78} className="mascot-zzz" fontSize={20}>z</text>
              <text x={206} y={58} className="mascot-zzz" fontSize={27} style={{ animationDelay: '0.8s' }}>z</text>
            </g>
          </>
        )}
        {celebrate && (
          <g fill="#ffc04d">
            <g className="mascot-sparkle"><Star x={36} y={44} r={9} /></g>
            <g className="mascot-sparkle" style={{ animationDelay: '200ms' }}><Star x={206} y={40} r={8} /></g>
            <g className="mascot-sparkle" style={{ animationDelay: '400ms' }}><Star x={210} y={176} r={6} /></g>
          </g>
        )}
      </g>
    </svg>
  )
}

function Arm({ side, angle, move, shell, joint }: { side: 1 | -1; angle: number; move: string; shell: string; joint: string }) {
  const x = 120 + side * 47
  return (
    <g className={`mascot-arm ${move ? `mascot-${move}` : ''}`} style={{ transform: `rotate(${angle}deg)` }}>
      <circle cx={x} cy={152} r={11} fill={shell} />
      <rect x={x - 7} y={153} width={14} height={26} rx={7} fill={shell} />
      <rect x={x - 5.5} y={173} width={11} height={9} rx={4} fill={joint} />
      <rect x={x - 7.5} y={179} width={15} height={17} rx={7.5} fill={shell} />
      <circle cx={x} cy={198} r={8.5} fill={joint} />
    </g>
  )
}

/** Assis, un livre ouvert devant lui. */
function Book({ shell, cover }: { shell: string; cover: string }) {
  return (
    <g>
      <path d="M84 152 Q62 160 60 184 M156 152 Q178 160 180 184" fill="none" stroke="#ecc7b5" strokeWidth={15} strokeLinecap="round" />
      <rect x={66} y={196} width={46} height={24} rx={12} fill={shell} />
      <rect x={128} y={196} width={46} height={24} rx={12} fill={shell} />
      <path d="M62 163 Q92 158 120 169 Q148 158 178 163 L178 166 Q148 161 120 172 Q92 161 62 166 Z" fill="#fff8f2" />
      <path d="M58 166 Q92 161 120 173 L120 212 Q92 200 62 205 Z" fill={cover} />
      <path d="M182 166 Q148 161 120 173 L120 212 Q148 200 178 205 Z" fill={cover} />
      <path d="M120 173 L120 212" stroke="#350f09" strokeWidth={2.5} />
      <path d={PI} transform="translate(149 185) scale(0.9)" fill="none" stroke="#ffc685" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
      <ellipse cx={60} cy={186} rx={8} ry={10} fill="#a8543c" />
      <ellipse cx={180} cy={186} rx={8} ry={10} fill="#a8543c" />
    </g>
  )
}

/** Casque figé, pour l'onglet de navigation. */
export function RobotIcon({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden>
      <rect x={1} y={9.5} width={3.4} height={6.4} rx={1.7} fill="currentColor" />
      <rect x={19.6} y={9.5} width={3.4} height={6.4} rx={1.7} fill="currentColor" />
      <rect x={3.6} y={3.6} width={16.8} height={16.4} rx={7.4} fill="currentColor" />
      <rect x={6} y={7.2} width={12} height={9.4} rx={4.6} fill="var(--bg)" />
      <path d="M8.4 12.3 q1.1 -1.7 2.2 0 M13.4 12.3 q1.1 -1.7 2.2 0" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" />
    </svg>
  )
}
