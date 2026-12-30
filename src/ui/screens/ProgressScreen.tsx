/** Progression : où tu en es, matière par matière, et ce qu'il faut reprendre. */
import { Star, TriangleAlert } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { formatLongDate, formatMinutes, weekdayOf } from '../../domain/dates'
import { skillLevelLabels, weekdayLabels } from '../../domain/labels'
import { activityWeeks } from '../../pedagogy/activity'
import { masteryHistory, strengths, type HistoryPoint, type Period } from '../../pedagogy/history'
import { longestRun, notedDays, streak, weekRecap } from '../../pedagogy/mascot'
import { skillGaps, subjectMastery } from '../../pedagogy/mastery'
import { doneMinutesBetween } from '../../pedagogy/work-time'
import { ButtonLink, Dot, Empty, List, MasteryBar, Measures, Meta, Page, RowChevron, Section, Segmented, SubNav } from '../components/primitives'
import { ProgressChart, Ring } from '../components/progress-charts'
import { BalanceSection } from '../balance-card'
import { CityLink } from '../city/CityLink'
import { CoverageSection } from '../coverage'
import { useWorkspace } from '../workspace'
import { HoursSheet } from '../work-time'
import { progressLinks } from './SubjectScreens'

const WEEKS = 5
const SHOWN_GAPS = 3
const SHOWN_STRENGTHS = 2

export function ProgressScreen() {
  const { ws, today, chapter, subject } = useWorkspace()
  const recap = useMemo(() => weekRecap(ws, today), [ws, today])
  const minutes = useMemo(() => doneMinutesBetween(ws, recap.from, today), [ws, recap.from, today])
  const subjects = ws.subjects.map((s) => ({ s, value: subjectMastery(s.id, ws.chapters, ws.skills, ws.attempts) })).filter((x) => x.value !== null)
  const gaps = useMemo(() => skillGaps(ws), [ws])
  const strong = useMemo(() => strengths(ws), [ws])
  const [hours, setHours] = useState(false)
  const started = ws.attempts.length > 0 || ws.tasks.some((t) => t.completedAt)

  return (
    <Page title="Progression">
      <SubNav links={progressLinks} />
      <CityLink />
      {subjects.length > 0 && <Overview />}
      {strong.length > 0 && (
        <Section title="Mes forces" aside={strong.length > SHOWN_STRENGTHS && <Link to="/progression/competences" className="-my-2 inline-flex min-h-11 items-center font-medium text-accent">Tout voir</Link>}>
          <List>
            {strong.slice(0, SHOWN_STRENGTHS).map(({ skill, level }) => (
              <li key={skill.id} className="flex items-center gap-3 px-4 py-3">
                <Badge tone="gain"><Star size={19} fill="currentColor" aria-hidden /></Badge>
                <span className="min-w-0 flex-1">
                  <span className="block leading-snug break-words">{skill.label}</span>
                  <Meta subject={subject(chapter(skill.chapterId)?.subjectId ?? null)} items={[skillLevelLabels[level]]} />
                </span>
              </li>
            ))}
          </List>
        </Section>
      )}
      {gaps.length > 0 && (
        <Section title="Mes points à travailler" aside={gaps.length > SHOWN_GAPS && <Link to="/progression/competences" className="-my-2 inline-flex min-h-11 items-center font-medium text-accent">Tout voir</Link>}>
          <List>
            {gaps.slice(0, SHOWN_GAPS).map(({ skill, mastery }) => (
              <li key={skill.id}>
                <Link to={`/seance/${skill.id}`} className="flex items-center gap-3 px-4 py-3">
                  <Badge tone="gold"><TriangleAlert size={19} aria-hidden /></Badge>
                  <span className="min-w-0 flex-1">
                    <span className="block leading-snug break-words">{skill.label}</span>
                    <Meta subject={subject(chapter(skill.chapterId)?.subjectId ?? null)} items={[skillLevelLabels[mastery.level]]} />
                  </span>
                  <RowChevron />
                </Link>
              </li>
            ))}
          </List>
        </Section>
      )}
      {subjects.length > 0 && (
        <Section title="Maîtrise par matière">
          <List>
            {subjects.map(({ s, value }) => (
              <li key={s.id}>
                <Link to={`/matiere/${s.id}`} className="flex min-h-14 items-center gap-3 px-4 py-3">
                  <Dot color={s.color} />
                  <span className="min-w-0 flex-1 font-medium break-words">{s.name}</span>
                  <MasteryBar value={value} />
                </Link>
              </li>
            ))}
          </List>
        </Section>
      )}
      {!started ? (
        <Empty title="Ta progression commence au premier essai" action={<ButtonLink to="/" variant="primary">Voir ma mission</ButtonLink>}>
          Seuls les exercices et les points de cours que tu notes font monter ces chiffres.
        </Empty>
      ) : (
        <>
          <Section title="Sept derniers jours" aside={<button type="button" onClick={() => setHours(true)} className="-my-2 inline-flex min-h-11 items-center font-medium text-accent">Mes heures</button>}>
            <Measures items={[{ label: 'au total', value: formatMinutes(minutes) }, { label: `essai${recap.attempts > 1 ? 's' : ''}`, value: recap.attempts }, { label: `réussi${recap.alone > 1 ? 's' : ''} seul`, value: recap.alone }]} />
          </Section>
          <BalanceSection />
          <ActivityGrid />
        </>
      )}

      <CoverageSection />
      {hours && <HoursSheet onClose={() => setHours(false)} />}
    </Page>
  )
}

function Badge({ tone, children }: { tone: 'gain' | 'gold'; children: ReactNode }) {
  return <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${tone === 'gain' ? 'bg-gain-soft text-gain' : 'bg-gold-soft text-gold'}`}>{children}</span>
}

const periods: { value: Period; label: string; since: string }[] = [
  { value: 'semaine', label: 'Semaine', since: 'en 7 jours' },
  { value: 'mois', label: 'Mois', since: 'en 4 semaines' },
  { value: 'annee', label: 'Année', since: 'depuis la rentrée' },
]
const months = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']
const labelOf = (point: HistoryPoint, period: Period) =>
  period === 'semaine' ? weekdayLabels[weekdayOf(point.date) - 1]!.slice(0, 3)
  : period === 'mois' ? `${Number(point.date.slice(8))}/${Number(point.date.slice(5, 7))}`
  : months[Number(point.date.slice(5, 7)) - 1]!

/** La maîtrise d'aujourd'hui dans l'anneau, son chemin dans la courbe. */
function Overview() {
  const { ws, today } = useWorkspace()
  const [period, setPeriod] = useState<Period>('semaine')
  const { points, value, delta } = useMemo(() => masteryHistory(ws, today, period), [ws, today, period])
  if (value === null) return null
  const change = delta === null ? null : Math.round(delta * 100)
  const plural = change !== null && Math.abs(change) > 1 ? 's' : ''
  return (
    <section aria-label="Vue d’ensemble" className="mb-7">
      <Segmented label="Période" value={period} onChange={setPeriod} options={periods} />
      <div className="mt-6 mb-4 flex justify-center">
        <Ring value={value} size={184} stroke={15} label={`Maîtrise : ${Math.round(value * 100)} %`}>
          <p className="text-[40px] leading-none font-semibold tracking-[-0.03em] tabular-nums">{Math.round(value * 100)} %</p>
          <p className="mt-1.5 text-sm text-muted">de maîtrise</p>
        </Ring>
      </div>
      <p className="mb-3 text-center text-[16px]" aria-live="polite">
        {change === null ? 'Premiers essais de cette période.' : change === 0 ? `Stable ${periods.find((p) => p.value === period)!.since}.` : (
          <><span className={change > 0 ? 'font-semibold text-gain' : 'font-semibold'}>{change > 0 ? '+' : '−'}{Math.abs(change)} point{plural}</span> {periods.find((p) => p.value === period)!.since}</>
        )}
      </p>
      <ProgressChart key={period} points={points} labels={points.map((p) => labelOf(p, period))} title="Maîtrise" />
    </section>
  )
}

const letters = ['L', 'M', 'M', 'J', 'V', 'S', 'D']

function ActivityGrid() {
  const { ws, today } = useWorkspace()
  const weeks = useMemo(() => activityWeeks(ws, today, WEEKS), [ws, today])
  const run = streak(ws, today)
  const best = longestRun(notedDays(ws))
  return (
    <Section title="Régularité" aside={`Record : ${best} jour${best > 1 ? 's' : ''}`}>
      <div className="grid grid-cols-7 gap-1.5" role="img" aria-label={`${weeks.flat().filter((d) => d.count > 0).length} jours notés sur les ${WEEKS} dernières semaines`}>
        {letters.map((letter, i) => <span key={i} className="text-center text-xs text-muted">{letter}</span>)}
        {weeks.flat().map((day) => (
          <span
            key={day.date}
            title={`${formatLongDate(day.date)}${day.future ? '' : ` : ${day.count} noté${day.count > 1 ? 's' : ''}`}`}
            className={`h-7 rounded-[5px] ${day.future ? 'border border-line' : day.count === 0 ? 'bg-sunken' : 'bg-gain'} ${day.date === today ? 'outline-2 outline-offset-2 outline-ink' : ''}`}
            style={day.count > 0 && day.count < 3 ? { opacity: 0.35 + day.count * 0.2 } : undefined}
          />
        ))}
      </div>
      <p className="mt-2.5 px-1 text-sm text-muted">{run > 1 ? `${run} jours d’affilée. ` : ''}Case vide : rien de noté.</p>
    </Section>
  )
}
