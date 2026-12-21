import { MessageCircle, Settings } from 'lucide-react'
import { MascotLine } from '../jarvis'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { addPcsiSubjects, setTaskDone } from '../../data/commands'
import { loadDemo } from '../../data/demo'
import { useRelayLink } from '../../data/relay-db'
import { daysWithoutBackup } from '../../backup/reminder'
import { tasks as taskRepository } from '../../data/repositories'
import { daysBetween, formatLongDate, formatMinutes, minutesOfDay, toISODate } from '../../domain/dates'
import { slotKindLabels } from '../../domain/labels'
import type { Chapter, Deadline, NewEntity, Slot, Task } from '../../domain/schema'
import { buildDayPlan, type WorkItem } from '../../planning/engine'
import { currentAndNext, slotsOn } from '../../planning/timetable'
import { threadOf, threadPath } from '../../relay/threads'
import { ChapterReviewSheet, CheckCircle, TaskList } from '../components/items'
import { AddButton, Button, ButtonLink, Dot, Empty, FoldedSection, List, Meta, Notice, Page, RowChevron, Section } from '../components/primitives'
import { CoverageSection } from '../coverage'
import { TaskForm } from '../forms'
import { RelayNotice } from '../relay-panels'
import { ReminderInvite } from '../reminder-panel'
import { useWorkspace } from '../workspace'

type Panel = { type: 'task'; task?: Task; defaults?: Partial<NewEntity<Task>> } | { type: 'review'; chapter: Chapter }

export function TodayScreen() {
  const { ws, now, today, subject, chapter } = useWorkspace()
  const navigate = useNavigate()
  const [panel, setPanel] = useState<Panel | null>(null)
  const connected = Boolean(useRelayLink())
  const unsavedDays = daysWithoutBackup(ws, today)

  const plan = useMemo(() => buildDayPlan(ws, now), [ws, now])
  const isEmpty = ws.subjects.length === 0 && ws.tasks.length === 0 && ws.deadlines.length === 0
  const first = plan.today[0] ?? plan.later[0]
  const rest = plan.today.slice(1)
  const later = plan.today.length > 0 ? plan.later : plan.later.slice(1)
  const overloaded = plan.plannedMinutes > plan.capacityMinutes
  const { current, next } = currentAndNext(slotsOn(today, ws.slots, ws.settings.weekAReference), minutesOfDay(now))
  const upcoming = ws.deadlines.filter((d) => d.date >= today).slice(0, 3)
  const doneToday = ws.tasks.filter((t) => t.completedAt && toISODate(new Date(t.completedAt)) === today)

  const open = (item: WorkItem) => {
    if (item.source === 'task') {
      const task = ws.tasks.find((t) => t.id === item.refId)
      if (task) setPanel({ type: 'task', task })
    } else if (item.source === 'chapter-review') {
      const target = chapter(item.refId)
      if (target) setPanel({ type: 'review', chapter: target })
    } else if (item.source === 'error-review') {
      navigate('/matieres/erreurs')
    } else if (item.source === 'recall') {
      navigate('/recitation')
    } else if (item.source === 'practice') {
      navigate(item.skillId ? `/seance/${item.skillId}` : `/chapitre/${item.refId}`, { state: { from: 'accueil' } })
    } else {
      const deadline = ws.deadlines.find((d) => d.id === item.refId)
      if (deadline) setPanel({ type: 'task', defaults: preparationTask(deadline, item) })
    }
  }
  const complete = (item: WorkItem) => {
    const task = ws.tasks.find((t) => t.id === item.refId)
    if (task) void setTaskDone(task, true)
  }

  return (
    <Page
      eyebrow={formatLongDate(today)}
      title="Aujourd’hui"
      action={
        <div className="flex gap-2">
          {connected && (
            <Link to="/assistant" aria-label="Demander à Claude" className="grid size-11 place-items-center rounded-full bg-sunken md:hidden">
              <MessageCircle size={20} aria-hidden />
            </Link>
          )}
          <Link to="/reglages" aria-label="Réglages" className="grid size-11 place-items-center rounded-full bg-sunken md:hidden">
            <Settings size={20} aria-hidden />
          </Link>
          <AddButton label="Ajouter une tâche" onClick={() => setPanel({ type: 'task' })} />
        </div>
      }
    >
      {(current ?? next) && (
        <p className="-mt-2 mb-4 text-[15px] text-muted">
          {current ? <SlotSentence prefix="En ce moment" slot={current} until /> : next && <SlotSentence prefix="Prochain créneau" slot={next} />}
        </p>
      )}

      <MascotLine place="accueil" />
      <div className="mb-4 space-y-3 empty:hidden">
        <RelayNotice />
        <ReminderInvite />
      </div>

      {isEmpty ? (
        <Empty
          title="Commence par tes matières"
          action={
            <>
              <Button variant="primary" onClick={() => void addPcsiSubjects()}>
                Ajouter les matières de PCSI
              </Button>
              <Button onClick={() => void loadDemo(today)}>Voir avec des données de démonstration</Button>
            </>
          }
        >
          Ajoute ensuite tes échéances et tes tâches : Majorant te dira chaque jour par quoi commencer.
        </Empty>
      ) : first ? (
        <section aria-label="En priorité" className="mb-7 rounded-2xl bg-surface p-5">
          <p className="text-sm font-semibold text-accent">{plan.today.length > 0 ? 'En priorité' : 'Si tu veux avancer'}</p>
          <h2 className="mt-1 text-[22px] leading-snug font-bold tracking-tight break-words">{first.title}</h2>
          <Meta danger={first.mandatory && first.reason.startsWith('En retard')} subject={undefined} items={[first.reason, formatMinutes(first.minutes), subject(first.subjectId)?.name]} />
          <p className="mt-2 text-[15px]">{first.method}</p>
          <div className="mt-4 flex gap-2">
            <HeroActions item={first} onOpen={() => open(first)} onComplete={() => complete(first)} />
            {connected && <ChatLink item={first} className="rounded-xl bg-sunken" />}
          </div>
        </section>
      ) : connected && ws.skills.length === 0 ? (
        <Empty
          title="Ton programme attend tes cours"
          action={
            <>
              <ButtonLink to="/analyse" variant="primary">Faire analyser un cours</ButtonLink>
              <Button onClick={() => setPanel({ type: 'task' })}>Ajouter une tâche</Button>
            </>
          }
        >
          Majorant ne connaît encore aucune compétence à travailler. Un cours et son TD suffisent pour commencer.
        </Empty>
      ) : (
        <Empty title="Rien à faire pour l’instant" action={<Button variant="primary" onClick={() => setPanel({ type: 'task' })}>Ajouter une tâche</Button>}>
          Aucune tâche, révision ou échéance proche.
        </Empty>
      )}

      {rest.length > 0 && (
        <Section title="Ensuite" aside={!overloaded && `${formatMinutes(plan.plannedMinutes)} prévues sur ${formatMinutes(plan.capacityMinutes)}`}>
          {overloaded && (
            <p className="mb-2 px-1 text-[15px] text-danger">
              {plan.capacityMinutes > 0
                ? `Journée surchargée : ${formatMinutes(plan.plannedMinutes)} à faire pour ${formatMinutes(plan.capacityMinutes)} disponibles.`
                : `Il reste ${formatMinutes(plan.plannedMinutes)} à faire, au-delà du temps prévu aujourd’hui.`}
            </p>
          )}
          <WorkList items={rest} connected={connected} onOpen={open} onComplete={complete} />
        </Section>
      )}

      {upcoming.length > 0 && (
        <Section title="Prochaines échéances" aside={<Link to="/travail/echeances" className="-my-2 inline-flex min-h-11 items-center font-medium text-accent">Tout voir</Link>}>
          <List>
            {upcoming.map((d) => (
              <li key={d.id} className="flex items-center gap-3 px-4 py-3">
                <Countdown days={daysBetween(today, d.date)} />
                <div className="min-w-0">
                  <p className="leading-snug break-words">{d.title}</p>
                  <Meta subject={subject(d.subjectId)} items={[formatLongDate(d.date) + (d.time ? `, ${d.time}` : '')]} />
                </div>
              </li>
            ))}
          </List>
        </Section>
      )}

      <CoverageSection />
      {later.length > 0 && (
        <FoldedSection title={`Peut attendre (${later.length})`}>
          <WorkList items={later} connected={connected} onOpen={open} onComplete={complete} />
        </FoldedSection>
      )}
      {doneToday.length > 0 && (
        <FoldedSection title={`Terminé aujourd’hui (${doneToday.length})`}>
          <TaskList tasks={doneToday} />
        </FoldedSection>
      )}
      {unsavedDays !== null && (
        <Notice>
          <p>Ton travail n’existe que sur cet appareil, sans copie depuis {unsavedDays} jours.</p>
          <Link to="/reglages" className="-mb-1 inline-flex min-h-11 items-center font-semibold text-accent">Sauvegarder</Link>
        </Notice>
      )}

      {panel?.type === 'task' && <TaskForm task={panel.task} defaults={panel.defaults} onClose={() => setPanel(null)} />}
      {panel?.type === 'review' && <ChapterReviewSheet chapter={panel.chapter} onClose={() => setPanel(null)} />}
    </Page>
  )
}

function preparationTask(deadline: Deadline, item: WorkItem): Partial<NewEntity<Task>> {
  return {
    title: item.title,
    kind: deadline.kind === 'concours' ? 'revision' : deadline.kind,
    deadlineId: deadline.id,
    subjectId: deadline.subjectId,
    estimatedMinutes: item.minutes,
  }
}

function HeroActions({ item, onOpen, onComplete }: { item: WorkItem; onOpen: () => void; onComplete: () => void }) {
  if (item.source === 'chapter-review') return <Button variant="primary" className="flex-1" onClick={onOpen}>Réviser</Button>
  if (item.source === 'error-review') return <Button variant="primary" className="flex-1" onClick={onOpen}>Ouvrir le carnet</Button>
  if (item.source === 'recall') return <Button variant="primary" className="flex-1" onClick={onOpen}>Commencer à réciter</Button>
  if (item.source === 'practice') return <Button variant="primary" className="flex-1" onClick={onOpen}>{item.skillId ? 'Commencer la séance' : 'Ouvrir le chapitre'}</Button>
  if (item.source === 'deadline-prep') return <Button variant="primary" className="flex-1" onClick={onOpen}>Prévoir une tâche</Button>
  return item.inProgress ? (
    <>
      <Button variant="primary" className="flex-1" onClick={onComplete}>Terminer</Button>
      <Button onClick={onOpen}>Détails</Button>
    </>
  ) : (
    <>
      <Button variant="primary" className="flex-1" onClick={() => void taskRepository.update(item.refId, { status: 'en_cours' })}>Commencer</Button>
      <Button onClick={onComplete}>C’est fait</Button>
    </>
  )
}

/** Ouvre la conversation propre à cette chose à faire. */
function ChatLink({ item, className = '' }: { item: WorkItem; className?: string }) {
  return (
    <Link to={threadPath(threadOf(item))} aria-label={`Demander à Claude : ${item.title}`} className={`grid size-11 shrink-0 place-items-center ${className}`}>
      <MessageCircle size={20} aria-hidden />
    </Link>
  )
}

function WorkList({ items, connected, onOpen, onComplete }: { items: WorkItem[]; connected: boolean; onOpen: (item: WorkItem) => void; onComplete: (item: WorkItem) => void }) {
  const { subject } = useWorkspace()
  return (
    <List>
      {items.map((item) => (
        <li key={item.key} className={`flex items-center pl-1.5 ${connected ? 'pr-1.5' : 'pr-4'}`}>
          {item.source === 'task' ? (
            <CheckCircle checked={false} label={`Terminer : ${item.title}`} onToggle={() => onComplete(item)} />
          ) : (
            <span className="grid size-11 shrink-0 place-items-center">
              <Dot color={subject(item.subjectId)?.color ?? 'gris'} />
            </span>
          )}
          <button type="button" onClick={() => onOpen(item)} className="flex min-w-0 flex-1 items-center gap-2 py-3 pl-1 text-left">
            <span className="min-w-0 flex-1">
              <span className="block text-base leading-snug break-words">{item.title}</span>
              <Meta danger={item.reason.startsWith('En retard')} items={[item.reason, formatMinutes(item.minutes)]} />
            </span>
            {item.source !== 'task' && !connected && <RowChevron />}
          </button>
          {connected && <ChatLink item={item} className="text-muted" />}
        </li>
      ))}
    </List>
  )
}

export function Countdown({ days }: { days: number }) {
  return (
    <span
      className={`grid h-11 w-12 shrink-0 place-items-center rounded-lg text-[15px] font-semibold tabular-nums ${days <= 2 ? 'bg-danger-soft text-danger' : 'bg-sunken'}`}
      aria-label={days === 0 ? 'Aujourd’hui' : `Dans ${days} jour${days > 1 ? 's' : ''}`}
    >
      {days === 0 ? 'Auj.' : `J−${days}`}
    </span>
  )
}

function SlotSentence({ prefix, slot, until }: { prefix: string; slot: Slot; until?: boolean }) {
  const { subject } = useWorkspace()
  const name = slot.title || [slotKindLabels[slot.kind], subject(slot.subjectId)?.name].filter(Boolean).join(' de ')
  return (
    <>
      {prefix} : <span className="font-medium text-ink">{slot.subjectId && !slot.title ? `${subject(slot.subjectId)?.name ?? ''} (${slotKindLabels[slot.kind]})` : name}</span>
      {until ? `, jusqu’à ${slot.end}` : ` à ${slot.start}`}
      {slot.location && `, ${slot.location}`}
    </>
  )
}
