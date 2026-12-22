/** Équilibre de la semaine entre le cours et les exercices, et ce que le programme en fait. */
import { useMemo } from 'react'
import { formatMinutes } from '../domain/dates'
import { balanceAdvice, balanceOf } from '../planning/balance'
import { Card, Section } from './components/primitives'
import { useWorkspace } from './workspace'

export function BalanceSection() {
  const { ws, today } = useWorkspace()
  const { course, practice, share, target, state } = useMemo(() => balanceOf(ws, today), [ws, today])
  if (course + practice === 0) return null
  const percent = Math.round((course / (course + practice)) * 100)
  return (
    <Section title="Cours et exercices" aside="7 jours">
      <Card>
        <div className="flex justify-between gap-3 text-[15px]">
          <span><span className="font-semibold tabular-nums">{percent} %</span> <span className="text-muted">cours, {formatMinutes(course)}</span></span>
          <span className="text-right"><span className="font-semibold tabular-nums">{100 - percent} %</span> <span className="text-muted">exercices, {formatMinutes(practice)}</span></span>
        </div>
        <div aria-hidden className="relative my-3 h-2.5 rounded-full bg-sunken">
          <span className="fill absolute inset-y-0 left-0 rounded-full" style={{ width: `${percent}%` }} />
          <span className="absolute -inset-y-1 w-0.5 rounded-full bg-ink" style={{ left: `${Math.round(target * 100)}%` }} />
        </div>
        <p className="text-[15px] leading-snug">{balanceAdvice[state]}</p>
        <p className="mt-1 text-sm text-muted">Repère : {target === 0.5 ? 'moitié de cours, une khôlle approche' : 'un tiers de cours'}.{share === null && ' Les durées sont estimées quand rien n’est chronométré.'}</p>
      </Card>
    </Section>
  )
}
