import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import type { Subject, SubjectColor } from '../../domain/schema'

const variants = {
  primary: 'bg-accent text-on-accent',
  secondary: 'bg-sunken text-ink',
  ghost: 'text-accent',
  danger: 'bg-danger-soft text-danger',
}

const buttonClass = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-[15px] font-semibold active:opacity-70 disabled:opacity-40'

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
  className = '',
}: {
  label: string
  confirmLabel: string
  onConfirm: () => void
  className?: string
}) {
  const [armed, setArmed] = useState(false)
  return (
    <Button
      variant="danger"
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
      className="grid size-11 shrink-0 place-items-center rounded-full bg-accent text-on-accent active:opacity-70"
    >
      <Plus size={22} aria-hidden />
    </button>
  )
}

export function Page({
  title,
  eyebrow,
  action,
  back,
  wide = false,
  children,
}: {
  title: ReactNode
  eyebrow?: ReactNode
  action?: ReactNode
  back?: { to: string; label: string }
  wide?: boolean
  children: ReactNode
}) {
  return (
    <main
      className={`mx-auto w-full px-4 pt-[calc(var(--safe-top)+1rem)] pb-28 md:px-8 md:pt-8 md:pb-12 ${wide ? 'max-w-6xl' : 'max-w-2xl'}`}
    >
      {back && (
        <Link to={back.to} className="-ml-1.5 mb-1 inline-flex min-h-11 items-center text-[15px] font-medium text-accent">
          <ChevronLeft size={20} aria-hidden />
          {back.label}
        </Link>
      )}
      <header className="mb-5 flex items-end justify-between gap-3">
        <div className="min-w-0">
          {eyebrow && <p className="text-[15px] text-muted">{eyebrow}</p>}
          <h1 className="text-[28px] leading-tight font-bold tracking-tight break-words">{title}</h1>
        </div>
        {action}
      </header>
      {children}
    </main>
  )
}

export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-7">
      <div className="mb-2 flex min-h-7 items-center justify-between gap-3 px-1">
        <h2 className="text-[17px] font-semibold">{title}</h2>
        {aside && <div className="text-sm text-muted">{aside}</div>}
      </div>
      {children}
    </section>
  )
}

/** Section repliée : le contenu secondaire reste accessible sans encombrer. */
export function FoldedSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group mb-7">
      <summary className="mb-2 flex min-h-11 items-center gap-1 px-1 text-[17px] font-semibold text-muted">
        <ChevronRight size={18} aria-hidden className="group-open:rotate-90" />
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
        <span className="block h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
      </span>
      {value === null ? '–' : `${percent} %`}
    </span>
  )
}

const segment = 'flex min-h-10 flex-1 items-center justify-center rounded-[10px] px-2 text-center text-sm font-medium'
const segmentOn = 'bg-surface text-ink shadow-sm'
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
    <div role="group" aria-label={label} className="flex gap-0.5 rounded-xl bg-sunken p-0.5">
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

export function SubNav({ links }: { links: { to: string; label: string }[] }) {
  return (
    <nav aria-label="Rubriques" className="mb-5 flex gap-0.5 rounded-xl bg-sunken p-0.5">
      {links.map((link) => (
        <NavLink key={link.to} to={link.to} end className={({ isActive }) => `${segment} ${isActive ? segmentOn : segmentOff}`}>
          {link.label}
        </NavLink>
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
