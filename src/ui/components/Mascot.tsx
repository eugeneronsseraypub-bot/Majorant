/**
 * Jarvis : un π vivant. Une grande tête qui porte le visage, deux bras, deux pattes dont une recourbée.
 * Les bras et les pattes disent l'humeur autant que le visage. Dessin SVG, animations CSS
 * de transformation et d'opacité seulement : rien ne coûte au téléphone.
 */
import type { Accessory, Mood } from '../../pedagogy/mascot'
import { moodLabels } from '../../pedagogy/mascot'

type Eye = 'ovale' | 'grand' | 'heureux' | 'mi-clos' | 'plisse'
type Legs = 'pas' | 'coup' | 'course' | 'tape' | 'ecart' | 'immobiles'
type Enter = 'saut' | 'sursaut' | 'affaisse' | 'elan' | 'fete' | ''
interface Pose {
  eyes: Eye
  look?: [number, number]
  /** Sourcils : décalage vertical et rotation, gauche puis droite. */
  brows: [[number, number], [number, number]]
  mouth: string
  filledMouth?: boolean
  blush?: boolean
  /** Bras : rotation en degrés depuis l'épaule ; positif lève le bras gauche, négatif le droit. */
  arms: [number, number]
  armMoves?: ['' | 'salut' | 'menton', '' | 'salut' | 'menton']
  legs: Legs
  /** Tête : inclinaison et décalage vertical. */
  head: [number, number]
  enter: Enter
}

const poses: Record<Mood, Pose> = {
  neutre: { eyes: 'ovale', brows: [[0, 0], [0, 0]], mouth: 'M52 68 Q60 73 68 68', arms: [18, -18], legs: 'pas', head: [0, 0], enter: '' },
  content: { eyes: 'heureux', brows: [[-2, 0], [-2, 0]], mouth: 'M50 65 Q60 77 70 65 Q60 69 50 65 Z', filledMouth: true, blush: true, arms: [30, -120], armMoves: ['', 'salut'], legs: 'coup', head: [0, 0], enter: 'saut' },
  fier: { eyes: 'heureux', brows: [[-3, -8], [-3, 8]], mouth: 'M51 67 Q62 74 70 63', blush: true, arms: [-35, 35], legs: 'immobiles', head: [-6, -3], enter: 'sursaut' },
  concentre: { eyes: 'plisse', look: [0, 1.5], brows: [[2, 10], [2, -10]], mouth: 'M55 69 L65 69', arms: [6, -6], legs: 'immobiles', head: [3, 1], enter: '' },
  intrigue: { eyes: 'ovale', look: [2, -2], brows: [[0, 0], [-6, -12]], mouth: 'M62 69 a2.6 3 0 1 0 5.2 0 a2.6 3 0 1 0 -5.2 0', filledMouth: true, arms: [15, -118], armMoves: ['', 'menton'], legs: 'tape', head: [-9, 0], enter: '' },
  surpris: { eyes: 'grand', brows: [[-7, 0], [-7, 0]], mouth: 'M55.5 69 a4.5 5.5 0 1 0 9 0 a4.5 5.5 0 1 0 -9 0', filledMouth: true, arms: [128, -128], legs: 'ecart', head: [0, -4], enter: 'sursaut' },
  decu: { eyes: 'ovale', look: [0, 2], brows: [[-1, -15], [-1, 15]], mouth: 'M52 71 Q60 65 68 71', arms: [4, -4], legs: 'immobiles', head: [7, 3], enter: 'affaisse' },
  determine: { eyes: 'ovale', brows: [[1, 16], [1, -16]], mouth: 'M52 68 Q60 72 68 68', arms: [-55, 55], legs: 'course', head: [6, 0], enter: 'elan' },
  fatigue: { eyes: 'mi-clos', brows: [[3, -6], [3, 6]], mouth: 'M53 69 Q56.5 67 60 69 Q63.5 71 67 69', arms: [2, -2], legs: 'immobiles', head: [5, 4], enter: '' },
  fete: { eyes: 'heureux', brows: [[-5, 0], [-5, 0]], mouth: 'M48 64 Q60 80 72 64 Q60 68.5 48 64 Z', filledMouth: true, blush: true, arms: [135, -135], legs: 'coup', head: [0, -2], enter: 'fete' },
}

const EYES: [number, number][] = [[48, 55], [72, 55]]
const BROWS: [number, number][] = [[47.5, 42], [72.5, 42]]

function EyeShape({ kind, x, y, look }: { kind: Eye; x: number; y: number; look: [number, number] }) {
  const stroke = { fill: 'none', stroke: 'var(--ink)', strokeWidth: 3.4, strokeLinecap: 'round' as const }
  const [lx, ly] = look
  if (kind === 'heureux') return <path d={`M${x - 5.5} ${y + 2} Q${x} ${y - 6} ${x + 5.5} ${y + 2}`} {...stroke} />
  if (kind === 'mi-clos') {
    return (
      <g>
        <path d={`M${x - 5} ${y} A5 5 0 0 0 ${x + 5} ${y} Z`} fill="var(--ink)" />
        <path d={`M${x - 6} ${y} L${x + 6} ${y}`} {...stroke} strokeWidth={2.6} />
      </g>
    )
  }
  const [rx, ry] = kind === 'grand' ? [5.8, 7.6] : kind === 'plisse' ? [5, 2.8] : [4.8, 6.2]
  return (
    <g>
      <ellipse cx={x + lx} cy={y + ly} rx={rx} ry={ry} fill="var(--ink)" />
      {kind !== 'plisse' && <circle cx={x + lx + 1.6} cy={y + ly - 2.4} r={1.6} fill="var(--accent-soft)" />}
    </g>
  )
}

function Star({ x, y, r }: { x: number; y: number; r: number }) {
  const points = Array.from({ length: 10 }, (_, i) => {
    const angle = (Math.PI / 5) * i - Math.PI / 2
    const radius = i % 2 === 0 ? r : r * 0.45
    return `${(x + radius * Math.cos(angle)).toFixed(2)},${(y + radius * Math.sin(angle)).toFixed(2)}`
  })
  return <polygon points={points.join(' ')} />
}

const legMoves: Record<Legs, [string, string]> = {
  pas: ['mascot-pas-g', 'mascot-pas-d'],
  coup: ['mascot-coup-g', 'mascot-coup-d'],
  course: ['mascot-course-g', 'mascot-course-d'],
  tape: ['', 'mascot-tape'],
  ecart: ['', ''],
  immobiles: ['', ''],
}

export function Mascot({ mood, size = 96, accessories = [], animate = true, big = false, greeting = false, className = '' }: {
  mood: Mood
  size?: number
  accessories?: Accessory[]
  /** Faux : dessin figé, sans aucune animation. */
  animate?: boolean
  /** Grande réaction : double saut, pirouette, étincelles. */
  big?: boolean
  /** Première ouverture du jour : un saut et un salut de la main. */
  greeting?: boolean
  className?: string
}) {
  const pose = poses[mood]
  const celebrate = mood === 'fete' || big
  const enter = greeting ? 'saut' : celebrate ? 'fete' : pose.enter
  const armMoves = greeting ? (['', 'salut'] as const) : (pose.armMoves ?? ['', ''])
  const arms: [number, number] = greeting && mood !== 'fete' ? [pose.arms[0], -120] : pose.arms
  const [legLeft, legRight] = legMoves[celebrate ? 'coup' : pose.legs]
  const splay = pose.legs === 'ecart'
  return (
    <svg
      viewBox="0 0 120 120"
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
              {pose.blush && (
                <g fill="var(--accent)" opacity={0.45}>
                  <circle cx={33} cy={64} r={5} />
                  <circle cx={87} cy={64} r={5} />
                </g>
              )}
              <g className="mascot-eyes">
                {EYES.map(([x, y], i) => <EyeShape key={i} kind={pose.eyes} x={x} y={y} look={pose.look ?? [0, 0]} />)}
              </g>
              {accessories.includes('lunettes') && (
                <g fill="none" stroke="var(--ink)" strokeWidth={2}>
                  <circle cx={48} cy={55} r={9.5} />
                  <circle cx={72} cy={55} r={9.5} />
                  <path d="M57.5 54 Q60 52 62.5 54" />
                </g>
              )}
              {BROWS.map(([x, y], i) => (
                <path
                  key={i}
                  className="mascot-brow"
                  d={`M${x - 6} ${y} L${x + 6} ${y}`}
                  stroke="var(--ink)"
                  strokeWidth={3}
                  strokeLinecap="round"
                  style={{ transform: `translateY(${pose.brows[i]![0]}px) rotate(${pose.brows[i]![1]}deg)` }}
                />
              ))}
              <path d={pose.mouth} fill={pose.filledMouth ? 'var(--ink)' : 'none'} stroke="var(--ink)" strokeWidth={pose.filledMouth ? 1 : 3} strokeLinecap="round" strokeLinejoin="round" />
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

/** Pi figé, pour l'onglet de navigation. */
export function MascotIcon({ size = 22 }: { size?: number }) {
  return (
    <svg viewBox="2 4 116 112" width={size} height={size} aria-hidden>
      <rect x={35} y={72} width={15} height={40} rx={7.5} fill="currentColor" />
      <path d="M78 74 L78 102 Q78 111 90 109" stroke="currentColor" strokeWidth={15} fill="none" strokeLinecap="round" />
      <rect x={6} y={18} width={108} height={64} rx={28} fill="currentColor" />
      <rect x={17} y={27} width={86} height={48} rx={22} fill="var(--surface)" />
      <ellipse cx={48} cy={50} rx={6} ry={7.5} fill="currentColor" />
      <ellipse cx={72} cy={50} rx={6} ry={7.5} fill="currentColor" />
      <path d="M50 63 Q60 71 70 63" fill="none" stroke="currentColor" strokeWidth={4} strokeLinecap="round" />
    </svg>
  )
}
