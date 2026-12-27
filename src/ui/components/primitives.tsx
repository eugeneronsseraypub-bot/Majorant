import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import type { Subject, SubjectColor } from '../../domain/schema'

const variants = {
  primary: 'fill shadow-[0_6px_20px_-6px_rgb(226_94_48/0.6)]',
  secondary: 'bg-sunken text-ink',
  ghost: 'text-accent',
  danger: 'bg-danger-soft text-danger',
}

const buttonClass = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-4 text-[15px] font-semibold transition-[scale,opacity] duration-100 active:scale-[0.98] active:opacity-80 disabled:opacity-40'
/** Action principale d'un écran : pleine largeur, facile à atteindre du pouce. */
export const bigButton = 'min-h-14 w-full text-[17px]'

export function Button({
  variant = 'secondary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof variants }) {
  return (
    <button
      type="button"
      {...props}
      className={`${buttonClass} ${variants[variant]} ${className}`}
    />
  )
}

/** Lien présenté comme un bouton : il change d'écran. */
export function ButtonLink({ to, variant = 'secondary', className = '', children }: { to: string; variant?: keyof typeof variants; className?: string; children: ReactNode }) {
  return <Link to={to} className={`${buttonClass} ${variants[variant]} ${className}`}>{children}</Link>
}

/** Suppression en deux temps, sans boîte de dialogue supplémentaire. */
export function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
  quiet = false,
  className = '',
}: {
  label: string
  confirmLabel: string
  onConfirm: () => void
  /** Discret tant qu'on n'a pas appuyé une première fois. */
  quiet?: boolean
  className?: string
}) {
  const [armed, setArmed] = useState(false)
  return (
    <Button
      variant={quiet && !armed ? 'ghost' : 'danger'}
      className={className}
      onClick={() => {
        // Désarmé aussitôt : un second appui ne doit jamais relancer l'action.
        setArmed(!armed)
        if (armed) onConfirm()
      }}
      onBlur={() => setArmed(false)}
    >
      {armed ? confirmLabel : label}
    </Button>
  )
}

export function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="grid size-11 shrink-0 place-items-center rounded-full bg-sunken text-accent active:opacity-70"
    >
      <Plus size={22} aria-hidden />
    </button>
  )
}

export function Page({
  title,
  eyebrow,
  lead,
  action,
  back,
  wide = false,
  scene,
  children,
}: {
  title: ReactNode
  eyebrow?: ReactNode
  /** À gauche du titre : Jarvis, le plus souvent. */
  lead?: ReactNode
  action?: ReactNode
  back?: { to: string; label: string }
  wide?: boolean
  /** Décor derrière le haut de l'écran. */
  scene?: ReactNode
  children: ReactNode
}) {
  const main = (
    <main
      className={`mx-auto w-full px-4 pt-[calc(var(--safe-top)+1rem)] pb-28 md:px-8 md:pt-8 md:pb-12 ${wide ? 'max-w-6xl' : 'max-w-2xl'}`}
    >
      {back && (
        <Link to={back.to} className="-ml-1.5 mb-1 inline-flex min-h-11 items-center text-[15px] font-medium text-accent">
          <ChevronLeft size={20} aria-hidden />
          {back.label}
        </Link>
      )}
      <header className="mb-5 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {lead}
          <div className="min-w-0">
            <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.02em] break-words">{title}</h1>
            {eyebrow && <div className="mt-0.5 text-[15px] text-muted">{eyebrow}</div>}
          </div>
        </div>
        {action}
      </header>
      {children}
    </main>
  )
  if (!scene) return main
  return (
    <div className="relative isolate">
      <div className="scene-band absolute inset-x-0 top-0 -z-10 h-[440px] overflow-hidden">{scene}</div>
      {main}
    </div>
  )
}

export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-7">
      <div className="mb-2 flex min-h-7 items-center justify-between gap-3 px-1">
        <h2 className="text-[17px] font-semibold tracking-[-0.01em]">{title}</h2>
        {aside && <div className="text-sm text-muted">{aside}</div>}
      </div>
      {children}
    </section>
  )
}

/** Section repliée : le contenu secondaire reste accessible sans encombrer. */
export function FoldedSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group mb-3">
      <summary className="flex min-h-11 items-center gap-1 px-1 text-[16px] font-medium text-muted group-open:mb-2">
        <ChevronRight size={18} aria-hidden className="transition-transform duration-150 group-open:rotate-90" />
        {title}
      </summary>
      {children}
    </details>
  )
}

export function List({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-surface">{children}</ul>
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl bg-surface p-4 ${className}`}>{children}</div>
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-2xl bg-surface px-5 py-8 text-center">
      <p className="text-[17px] font-semibold">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-sm text-[15px] text-pretty text-muted">{children}</p>}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  )
}

export const colorHex: Record<SubjectColor, string> = {
  bleu: '#4c7bd9',
  vert: '#3e9a6e',
  ocre: '#c58a2b',
  rouge: '#c9584a',
  violet: '#8a68c8',
  turquoise: '#2f9da8',
  rose: '#c7609a',
  gris: '#7d857f',
}

export function Dot({ color }: { color: SubjectColor }) {
  return <span aria-hidden className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: colorHex[color] }} />
}

/** Ligne d'information : matière puis précisions, séparées par des espaces réguliers. */
export function Meta({ subject, items, danger }: { subject?: Subject; items: (string | 0 | null | false | undefined)[]; danger?: boolean }) {
  return (
    <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted">
      {subject && (
        <span className="inline-flex items-center gap-1.5">
          <Dot color={subject.color} />
          {subject.name}
        </span>
      )}
      {items.filter(Boolean).map((item, i) => (
        <span key={i} className={danger && i === 0 ? 'font-medium text-danger' : ''}>
          {item}
        </span>
      ))}
    </span>
  )
}

export function MasteryBar({ value }: { value: number | null }) {
  const percent = value === null ? 0 : Math.round(value * 100)
  return (
    <span className="flex items-center gap-2 text-sm text-muted tabular-nums">
      <span
        role="img"
        aria-label={value === null ? 'Maîtrise non évaluée' : `Maîtrise ${percent} %`}
        className="h-1.5 w-16 overflow-hidden rounded-full bg-sunken"
      >
        <span className="block h-full rounded-full bg-gain" style={{ width: `${percent}%` }} />
      </span>
      {value === null ? '–' : `${percent} %`}
    </span>
  )
}

const segment = 'flex min-h-11 flex-1 items-center justify-center rounded-full px-2 text-center text-sm font-medium'
const segmentOn = 'fill'
/** Rubriques d'un écran : plus discrètes qu'un choix. */
const linkOn = 'bg-surface text-ink shadow-sm'
const segmentOff = 'text-muted'

export function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T | null
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-0.5 rounded-full bg-sunken p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={`${segment} ${option.value === value ? segmentOn : segmentOff}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** `active` : à préciser quand plusieurs adresses mènent à la même rubrique. `dot` : quelque chose de nouveau s'y trouve. */
export function SubNav({ links, className = 'mb-5' }: { links: { to: string; label: string; active?: boolean; dot?: string | false }[]; className?: string }) {
  const { pathname } = useLocation()
  return (
    <nav aria-label="Rubriques" className={`flex gap-0.5 rounded-full bg-sunken p-0.5 ${className}`}>
      {links.map((link) => (
        <Link key={link.to} to={link.to} aria-current={(link.active ?? pathname === link.to) ? 'page' : undefined} className={`${segment} ${(link.active ?? pathname === link.to) ? linkOn : segmentOff}`}>
          {link.label}
          {link.dot && <span role="img" aria-label={link.dot} className="ml-1.5 size-2 rounded-full bg-accent" />}
        </Link>
      ))}
    </nav>
  )
}

export function RowChevron() {
  return <ChevronRight size={18} aria-hidden className="shrink-0 text-muted" />
}

export function Notice({ tone = 'neutral', children }: { tone?: 'neutral' | 'danger'; children: ReactNode }) {
  const tones = { neutral: 'bg-accent-soft text-ink', danger: 'bg-danger-soft text-danger' }
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={`rounded-xl px-4 py-3 text-[15px] ${tones[tone]}`}>
      {children}
    </div>
  )
}

/** Quelques chiffres sur une ligne, sans cadre : la valeur d'abord, puis ce qu'elle compte. */
export function Measures({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid auto-cols-fr grid-flow-col divide-x divide-line">
      {items.map(({ label, value }) => (
        <div key={label} className="flex flex-col-reverse justify-end px-3 first:pl-1 last:pr-1">
          <dt className="mt-1 text-sm leading-tight text-muted">{label}</dt>
          <dd className="text-[26px] leading-none font-semibold tracking-[-0.02em] tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Jauge horizontale d'un objectif chiffré. */
export function Gauge({ done, goal, label, gold = false }: { done: number; goal: number; label: string; gold?: boolean }) {
  const value = Math.min(done, goal)
  return (
    <div className={`${gold ? 'h-3' : 'h-2'} overflow-hidden rounded-full bg-sunken`} role="progressbar" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={value} aria-label={label}>
      <div className={`h-full rounded-full ${gold ? 'bg-[linear-gradient(90deg,#ffd37a,#ff9d2e)]' : 'bg-gain'}`} style={{ width: `${goal > 0 ? (value / goal) * 100 : 0}%` }} />
    </div>
  )
}
