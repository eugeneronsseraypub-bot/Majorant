/** Toute la liste : ce que l'accueil ne montre pas, au même endroit. */
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { chooseSubject } from '../../data/commands'
import { bindPunctuation, daysBetween, formatLongDate, formatMinutes } from '../../domain/dates'
import { useMascotPrefs } from '../../data/jarvis-store'
import { useRelayLink } from '../../data/relay-db'
import { masteryHistory } from '../../pedagogy/history'
import { doneToday, subjectChoices } from '../../planning/day-list'
import { effortOn, type Effort } from '../../planning/drive'
import { buildDayPlan, focusOf, type DayPlan } from '../../planning/engine'
import { isUnplaced, pathwayOf } from '../../planning/pathway'
import { AddButton, ButtonLink, Empty, FoldedSection, Gauge, Notice, Page, Section } from '../components/primitives'
import { Sparkline } from '../components/progress-charts'
import { DoneSection, SubjectChips } from '../day-list'
import { useMission, WorkList } from '../mission'
import { ReminderInvite } from '../reminder-panel'
import { useWorkspace } from '../workspace'

export function ListScreen() {
  const { ws, now, today } = useWorkspace()
  const connected = Boolean(useRelayLink())
  const { demand } = useMascotPrefs()
  const mission = useMission()
  const plan = useMemo(() => buildDayPlan(ws, now), [ws, now])
  const choices = useMemo(() => subjectChoices(ws, plan, today), [ws, plan, today])
  const done = useMemo(() => doneToday(ws, today), [ws, today])
  const effort = useMemo(() => effortOn(ws, today, demand), [ws, today, demand])
  /** Matières dont les chapitres sont prêts, mais dont Jarvis ignore le point de départ. */
  const unplaced = useMemo(() => ws.subjects.filter((s) => isUnplaced(pathwayOf(ws, s, today), ws)), [ws, today])
  return (
    <Page back={{ to: '/', label: 'Aujourd’hui' }} title="Toute ma liste" eyebrow={formatLongDate(today)} action={<AddButton label="Ajouter une tâche" onClick={mission.addTask} />}>
      {choices.length > 1 && (
        <div className="mb-5">
          <SubjectChips label="Matière à travailler en premier" subjects={choices} value={focusOf(ws, today)} onChange={(id) => void chooseSubject(id, today)} />
        </div>
      )}
      <Section title="À faire aujourd’hui" aside={plan.today.length > 0 && `${plan.today.length}, ${formatMinutes(plan.plannedMinutes)}`}>
        {plan.today.length > 0
          ? <WorkList items={plan.today} connected={connected} onOpen={mission.open} onComplete={mission.complete} />
          : <Empty title="Rien d’autre aujourd’hui">{plan.later.length > 0 ? 'La suite peut attendre, ou prendre de l’avance.' : 'Aucune tâche, révision ou échéance proche.'}</Empty>}
        {ws.exercises.length > 0 && <ButtonLink to="/exercices" className="mt-2 w-full">Choisir un exercice</ButtonLink>}
        {plan.later.length > 0 && (
          <div className="mt-2 -mb-4">
            <FoldedSection title={`Peut attendre (${plan.later.length})`}>
              <WorkList items={plan.later} connected={connected} onOpen={mission.open} onComplete={mission.complete} />
            </FoldedSection>
          </div>
        )}
      </Section>
      <DoneSection done={done} onOpen={mission.openExercise} />
      <ProgressCard />
      <Glance plan={plan} effort={effort} untimed={plan.doneMinutes === 0 ? done.exercises.length : 0} />
      <div className="mb-7 empty:hidden"><ReminderInvite /></div>
      {unplaced.map((s) => (
        <div key={s.id} className="mb-3">
          <Notice>
            <Link to={`/matiere/${s.id}`} className="flex min-h-6 items-center justify-between gap-3">
              <span className="min-w-0 break-words">{bindPunctuation(`${s.name} : dis-moi où tu en es, sinon je n’y propose rien.`)}</span><span className="shrink-0 px-2 font-semibold text-accent">Régler</span>
            </Link>
          </Notice>
        </div>
      ))}
      {mission.sheets}
    </Page>
  )
}

const signed = (delta: number) => `${delta > 0 ? '+' : '−'}${Math.abs(delta)} point${Math.abs(delta) > 1 ? 's' : ''}`

/** Maîtrise prouvée par les essais, et ce qu'elle a gagné en une semaine. */
function ProgressCard() {
  const { ws, today } = useWorkspace()
  const { points, value, delta } = useMemo(() => masteryHistory(ws, today, 'semaine'), [ws, today])
  const change = delta === null ? 0 : Math.round(delta * 100)
  const percent = value === null ? null : Math.round(value * 100)
  return (
    <Link to="/progression" className="mb-2.5 block rounded-2xl bg-surface p-4">
      <span className="flex items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-[15px] font-medium">Ma progression</span>
          <span className="mt-1 flex flex-wrap items-baseline gap-x-2.5">
            <span className="text-[28px] leading-none font-semibold tracking-[-0.02em] tabular-nums">{percent === null ? '–' : `${percent} %`}</span>
            <span className={`text-sm ${change > 0 ? 'font-semibold text-gain' : 'text-muted'}`}>
              {percent === null ? 'Commence par un premier essai' : change === 0 ? 'de maîtrise' : `${signed(change)} en 7 jours`}
            </span>
          </span>
        </span>
        <Sparkline points={points} className="w-28 shrink-0" />
      </span>
      {percent !== null && <span className="mt-3 block"><Gauge done={percent} goal={100} label={`Maîtrise : ${percent} %`} /></span>}
    </Link>
  )
}

/** Deux repères seulement : la prochaine épreuve et la journée. */
function Glance({ plan, effort, untimed }: { plan: DayPlan; effort: Effort; /** Exercices faits aujourd'hui sans aucune durée notée. */ untimed: number }) {
  const { ws, today } = useWorkspace()
  const [exam, following] = ws.deadlines.filter((d) => d.date >= today)
  const days = exam ? daysBetween(today, exam.date) : 0
  // Exigeant, il compte jusqu'à l'objectif ; sinon, jusqu'au bout du programme.
  const total = Math.max(effort.goal, plan.doneMinutes + plan.plannedMinutes)
  const tile = 'flex min-h-28 flex-col justify-between rounded-2xl bg-surface p-4'
  return (
    <div className="mb-7">
      <div className="grid grid-cols-2 gap-2.5">
        <Link to="/travail/echeances" className={tile}>
          {exam ? (
            <>
              <span className={`text-[24px] leading-none font-semibold tracking-[-0.02em] tabular-nums ${days <= 2 ? 'text-danger' : ''}`}>{days === 0 ? 'Aujourd’hui' : `J−${days}`}</span>
              <span className="mt-3">
                <span className="block text-[15px] leading-snug font-medium break-words">{exam.title}</span>
                <span className="text-sm text-muted">{following ? `puis ${following.title}` : formatLongDate(exam.date)}</span>
              </span>
            </>
          ) : (
            <>
              <span className="text-[15px] font-medium">Aucune échéance</span>
              <span className="text-sm text-muted">Ajoute tes DS et tes khôlles</span>
            </>
          )}
        </Link>
        <Link to="/bilan" className={tile}>
          <span>
            <span className="block text-[24px] leading-none font-semibold tracking-[-0.02em] tabular-nums">{plan.doneMinutes > 0 ? formatMinutes(plan.doneMinutes) : untimed || 'Rien'}</span>
            <span className="mt-1 block text-sm text-muted">{plan.doneMinutes > 0 ? 'notées aujourd’hui' : untimed > 0 ? `exercice${untimed > 1 ? 's faits' : ' fait'}, sans durée notée` : 'de noté aujourd’hui'}</span>
          </span>
          <span className="mt-3 block">
            {total > 0 && <Gauge done={plan.doneMinutes} goal={total} label="Avancement de la journée" />}
            <span className="mt-1.5 block text-sm text-muted">{effort.held ? 'Objectif tenu' : effort.goal > 0 ? `Objectif : ${formatMinutes(effort.goal)}` : plan.plannedMinutes > 0 ? `Reste ${formatMinutes(plan.plannedMinutes)}` : 'Voir le bilan'}</span>
          </span>
        </Link>
      </div>
      {plan.plannedMinutes > plan.capacityMinutes && (
        <p className="mt-2.5 px-1 text-[15px] text-danger">
          {plan.capacityMinutes > 0 ? `Journée surchargée : ${formatMinutes(plan.capacityMinutes)} disponibles.` : 'Au-delà du temps prévu aujourd’hui.'}
        </p>
      )}
    </div>
  )
}
