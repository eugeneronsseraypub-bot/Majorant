/**
 * Jarvis. Deux allures : le robot (Robot.tsx) et Pi, un π vivant dessiné ici.
 * Pi : Une grande tête qui porte le visage, deux bras, deux pattes dont une recourbée.
 * Les bras et les pattes disent l'humeur autant que le visage. Dessin SVG, animations CSS
 * de transformation et d'opacité seulement : rien ne coûte au téléphone.
 */
import { useMascotPrefs } from '../../data/jarvis-store'
import type { Accessory, Mood } from '../../pedagogy/mascot'
import { moodLabels } from '../../pedagogy/mascot'
import { Face, poses, Star, type Legs } from './face'
import { Robot, RobotIcon } from './Robot'

const legMoves: Record<Legs, [string, string]> = {
  pas: ['mascot-pas-g', 'mascot-pas-d'],
  coup: ['mascot-coup-g', 'mascot-coup-d'],
  course: ['mascot-course-g', 'mascot-course-d'],
  tape: ['', 'mascot-tape'],
  ecart: ['', ''],
  immobiles: ['', ''],
}

export interface MascotProps {
  mood: Mood
  size?: number
  accessories?: Accessory[]
  /** Faux : dessin figé, sans aucune animation. */
  animate?: boolean
  /** Grande réaction : double saut, pirouette, étincelles. */
  big?: boolean
  /** Première ouverture du jour : un saut et un salut de la main. */
  greeting?: boolean
  /** Robot seulement : assis avec un livre, ou endormi. Pi garde ses pattes. */
  posture?: 'debout' | 'lecture' | 'sommeil'
  className?: string
}

/** Jarvis, dans l'allure choisie par l'étudiant. */
export function Mascot({ look, ...props }: MascotProps & { look?: 'robot' | 'pi' }) {
  const chosen = useMascotPrefs().look
  return (look ?? chosen) === 'pi' ? <Pi {...props} /> : <Robot {...props} />
}

function Pi({ mood, size = 96, accessories = [], animate = true, big = false, greeting = false, className = '' }: MascotProps) {
  const pose = poses[mood]
  const celebrate = mood === 'fete' || big
  const enter = greeting ? 'saut' : celebrate ? 'fete' : pose.enter
  const armMoves = greeting ? (['', 'salut'] as const) : (pose.armMoves ?? ['', ''])
  const arms: [number, number] = greeting && mood !== 'fete' ? [pose.arms[0], -120] : pose.arms
  const [legLeft, legRight] = legMoves[celebrate ? 'coup' : pose.legs]
  const splay = pose.legs === 'ecart'
  return (
    <svg
      viewBox="-6 -4 132 132"
      width={size}
      height={size}
      role="img"
      aria-label={`Jarvis, ${moodLabels[mood]}`}
      className={`mascot shrink-0 overflow-visible ${animate ? '' : 'mascot-still'} ${className}`}
      data-mood={mood}
    >
      <ellipse cx={60} cy={116} rx={30} ry={3.5} fill="var(--ink)" opacity={0.12} />
      {/* La clé relance les animations d'entrée à chaque changement d'humeur. */}
      <g key={`${mood}-${big}-${greeting}`} className={enter ? `mascot-${enter}` : ''}>
        <g className={mood === 'fatigue' ? 'mascot-tangue' : ''}>
          <g className={`mascot-leg ${legLeft}`} style={splay ? { transform: 'rotate(12deg)' } : undefined}>
            <rect x={35} y={74} width={14} height={38} rx={7} fill="var(--accent)" />
          </g>
          <g className={`mascot-leg ${legRight}`} style={splay ? { transform: 'rotate(-12deg)' } : undefined}>
            <path d="M78 76 L78 102 Q78 111 90 109" stroke="var(--accent)" strokeWidth={14} fill="none" strokeLinecap="round" />
          </g>
          {accessories.includes('echarpe') && (
            <g fill="var(--ink)" opacity={0.85}>
              <path d="M30 78 Q60 90 90 78 L90 87 Q60 99 30 87 Z" />
              <path d="M79 86 L89 86 L87 104 L79 102 Z" />
            </g>
          )}
          <g className="mascot-head" style={{ transform: `rotate(${pose.head[0]}deg) translateY(${pose.head[1]}px)` }}>
            <g className="mascot-bob">
              <g className={`mascot-arm ${armMoves[0] ? `mascot-${armMoves[0]}` : ''}`} style={{ transform: `rotate(${arms[0]}deg)` }}>
                <rect x={3} y={46} width={11} height={28} rx={5.5} fill="var(--accent)" />
                <circle cx={8.5} cy={75} r={6.5} fill="var(--accent)" />
              </g>
              <g className={`mascot-arm ${armMoves[1] ? `mascot-${armMoves[1]}` : ''}`} style={{ transform: `rotate(${arms[1]}deg)` }}>
                <rect x={106} y={46} width={11} height={28} rx={5.5} fill="var(--accent)" />
                <circle cx={111.5} cy={75} r={6.5} fill="var(--accent)" />
              </g>
              <rect x={6} y={20} width={108} height={62} rx={28} fill="var(--accent)" />
              <rect x={17} y={28} width={86} height={47} rx={22} fill="var(--accent-soft)" />
              {accessories.includes('etoile') && (
                <g fill="var(--accent)" stroke="var(--surface)" strokeWidth={1}>
                  <Star x={60} y={12} r={7} />
                </g>
              )}
              <Face pose={pose} glasses={accessories.includes('lunettes')} />
            </g>
          </g>
        </g>
        {celebrate && (
          <g fill="var(--accent)">
            <g className="mascot-sparkle" style={{ animationDelay: '0ms' }}><Star x={10} y={16} r={6} /></g>
            <g className="mascot-sparkle" style={{ animationDelay: '200ms' }}><Star x={110} y={14} r={5} /></g>
            <g className="mascot-sparkle" style={{ animationDelay: '400ms' }}><Star x={112} y={70} r={4} /></g>
          </g>
        )}
        {mood === 'fatigue' && <text x={104} y={22} className="mascot-zzz" fill="var(--muted)" fontSize={14} fontWeight={700}>z</text>}
      </g>
    </svg>
  )
}

/** Jarvis figé, pour l'onglet de navigation. */
export function MascotIcon({ size = 22 }: { size?: number }) {
  return useMascotPrefs().look === 'pi' ? <PiIcon size={size} /> : <RobotIcon size={size} />
}

function PiIcon({ size }: { size: number }) {
  return (
    <svg viewBox="2 4 116 112" width={size} height={size} aria-hidden>
      <rect x={35} y={72} width={15} height={40} rx={7.5} fill="currentColor" />
      <path d="M78 74 L78 102 Q78 111 90 109" stroke="currentColor" strokeWidth={15} fill="none" strokeLinecap="round" />
      <rect x={6} y={18} width={108} height={64} rx={28} fill="currentColor" />
      <rect x={17} y={27} width={86} height={48} rx={22} fill="var(--bg)" />
      <ellipse cx={48} cy={50} rx={6} ry={7.5} fill="currentColor" />
      <ellipse cx={72} cy={50} rx={6} ry={7.5} fill="currentColor" />
      <path d="M50 63 Q60 71 70 63" fill="none" stroke="currentColor" strokeWidth={4} strokeLinecap="round" />
    </svg>
  )
}
