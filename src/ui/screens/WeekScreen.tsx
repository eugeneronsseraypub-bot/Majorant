import { BookOpen, CalendarDays, ChevronLeft, ChevronRight, FileText, FlaskConical, MessagesSquare, PencilRuler, Rocket, type LucideIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { addDays, clockToMinutes, formatLongDate, formatMinutes, formatShortDate, minutesOfDay, mondayOf, weekdayOf, weekLetter, type ISODate } from '../../domain/dates'
import { slotKindLabels, weekdayLabels } from '../../domain/labels'
import type { Slot, Subject } from '../../domain/schema'
import type { WorkItem } from '../../planning/engine'
import { forecast, placeInSlots, type DayForecast } from '../../planning/forecast'
import { slotsOn } from '../../planning/timetable'
import { AddButton, Button, colorHex, Empty, FoldedSection, Page, SubNav } from '../components/primitives'
import { Mascot } from '../components/Mascot'
import { Speech } from '../components/Speech'
import { SlotForm } from '../forms'
import { useMascot } from '../jarvis'
import { useMission } from '../mission'
import { useWorkspace } from '../workspace'
import { planningLinks } from './WorkScreens'

export function WeekScreen() {
  const { ws, now, today } = useWorkspace()
  const mission = useMission()
  const week = useMemo(() => new Map(forecast(ws, now).map((d) => [d.date, d])), [ws, now])
  /** « Voir mon planning de demain » ouvre directement le bon jour. */
  const asked = (useLocation().state as { day?: ISODate } | null)?.day
  const [day, setDay] = useState<ISODate>(asked ?? today)
  const [editing, setEditing] = useState<Slot | 'new' | null>(null)
  const monday = mondayOf(day)
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i))
  const letter = weekLetter(day, ws.settings.weekAReference)

  return (
    <Page
      wide
      title="Planning"
      eyebrow={`Du ${formatShortDate(monday)} au ${formatShortDate(days[6]!)}${letter ? `, semaine ${letter}` : ''}`}
      action={
        <div className="flex">
          <button type="button" aria-label="Semaine précédente" onClick={() => setDay(addDays(day, -7))} className="grid size-11 place-items-center text-muted">
            <ChevronLeft size={22} aria-hidden />
          </button>
          <button type="button" aria-label="Semaine suivante" onClick={() => setDay(addDays(day, 7))} className="mr-1 grid size-11 place-items-center text-muted">
            <ChevronRight size={22} aria-hidden />
          </button>
          <AddButton label="Ajouter un créneau" onClick={() => setEditing('new')} />
        </div>
      }
    >
      <SubNav links={planningLinks} />
      <div className="mb-5 flex items-center">
        <div className="grid flex-1 grid-cols-7 gap-1 xl:hidden">
          {days.map((date, i) => {
            const selected = date === day
            const exams = ws.deadlines.filter((d) => d.date === date)
            const urgent = exams.some((d) => d.kind === 'ds' || d.kind === 'colle' || d.kind === 'concours')
            return (
              <button
                key={date}
                type="button"
                aria-pressed={selected}
                aria-label={[formatLongDate(date), ...exams.map((d) => d.title)].join(', ')}
                onClick={() => setDay(date)}
                className={`flex h-16 flex-col items-center justify-center rounded-2xl text-sm ${selected ? 'fill' : date === today ? 'bg-surface font-semibold text-accent' : 'bg-surface/60'}`}
              >
                <span className={selected ? '' : 'text-muted'}>{weekdayLabels[i]![0]}</span>
                <span className="text-[17px] leading-6 font-semibold tabular-nums">{Number(date.slice(8))}</span>
                <span aria-hidden className={`mt-0.5 size-1.5 rounded-full ${exams.length === 0 ? '' : selected ? 'bg-on-fill' : urgent ? 'bg-danger' : 'bg-muted'}`} />
              </button>
            )
          })}
        </div>
        {day !== today && (
          <Button variant="ghost" className="hidden xl:inline-flex" onClick={() => setDay(today)}>
            Cette semaine
          </Button>
        )}
      </div>

      {ws.slots.length === 0 ? (
        <Empty title="Ton emploi du temps est vide" action={<Button variant="primary" onClick={() => setEditing('new')}>Ajouter un créneau</Button>}>
          Ajoute tes cours, puis tes créneaux de travail personnel : ils déterminent ce qui tient dans ta journée.
        </Empty>
      ) : null}
      {(ws.slots.length > 0 || (week.get(day)?.items.length ?? 0) > 0 || ws.deadlines.some((d) => d.date === day)) && (
        <>
          <div key={day} className="rise mt-5 xl:hidden">
            <div className="flex items-baseline justify-between gap-3 px-1">
              <h2 className="text-[17px] font-semibold tracking-[-0.01em]">{formatLongDate(day)}</h2>
              {day !== today && <button type="button" onClick={() => setDay(today)} className="-my-3 min-h-11 text-[15px] font-medium text-accent">Aujourd’hui</button>}
            </div>
            <Load day={week.get(day)} />
            <DaySlots date={day} plan={week.get(day)} onOpen={setEditing} onWork={mission.open} />
          </div>
          <div className="hidden grid-cols-7 gap-3 xl:grid">
            {days.map((date) => (
              <div key={date} className="min-w-0">
                <h2 className={`mb-2 text-sm font-semibold ${date === today ? 'text-accent' : 'text-muted'}`}>
                  {weekdayLabels[weekdayOf(date) - 1]} {Number(date.slice(8))}
                </h2>
                <DaySlots date={date} plan={week.get(date)} onOpen={setEditing} onWork={mission.open} compact />
              </div>
            ))}
          </div>
        </>
      )}
      {mission.sheets}
      {editing && <SlotForm slot={editing === 'new' ? undefined : editing} weekday={weekdayOf(day)} onClose={() => setEditing(null)} />}
    </Page>
  )
}

const slotIcons: Record<Slot['kind'], LucideIcon> = { cours: BookOpen, td: PencilRuler, tp: FlaskConical, colle: MessagesSquare, ds: FileText, etude: Rocket, autre: CalendarDays }

/** Pastille d'un créneau : la forme dit ce que c'est, la couleur dit la matière. */
function SlotIcon({ kind, owner, small }: { kind: Slot['kind']; owner?: Subject; small?: boolean }) {
  const Icon = slotIcons[kind]
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center text-white ${small ? 'size-6 rounded-md' : 'size-10 rounded-xl'}`} style={{ background: owner ? colorHex[owner.color] : kind === 'etude' ? '#c04a22' : '#7d5a4c' }}>
      <Icon size={small ? 14 : 20} />
    </span>
  )
}

/** Travail prévu ce jour-là, face au temps disponible. */
function Load({ day }: { day?: DayForecast }) {
  if (!day) return <div className="mb-3" />
  const over = day.minutes > day.capacityMinutes
  return (
    <p className={`mt-0.5 mb-3 px-1 text-[15px] ${over ? 'text-danger' : 'text-muted'}`}>
      {day.items.length === 0 ? 'Aucun travail à placer.' : over ? `${formatMinutes(day.minutes)} de travail pour ${formatMinutes(day.capacityMinutes)} disponibles.` : `${formatMinutes(day.minutes)} de travail sur ${formatMinutes(day.capacityMinutes)} disponibles.`}
    </p>
  )
}

function Work({ items, onOpen, compact }: { items: WorkItem[]; onOpen: (item: WorkItem) => void; compact?: boolean }) {
  return (
    <ul className="space-y-1">
      {items.map((item) => (
        <li key={item.key}>
          <button type="button" onClick={() => onOpen(item)} className={`flex min-h-11 w-full rounded-xl bg-bg/45 px-3 py-2 text-left ${compact ? 'flex-col gap-0.5 text-sm' : 'items-center justify-between gap-3 text-[15px]'}`}>
            <span className="max-w-full min-w-0 leading-snug break-words hyphens-auto">{item.title}</span>
            <span className="shrink-0 text-sm text-muted tabular-nums">{formatMinutes(item.minutes)}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

function DaySlots({ date, plan, onOpen, onWork, compact }: { date: ISODate; plan?: DayForecast; onOpen: (slot: Slot) => void; onWork?: (item: WorkItem) => void; compact?: boolean }) {
  const { ws, now, today, subject } = useWorkspace()
  const { bySlot, rest } = useMemo(() => (plan ? placeInSlots(ws, plan, now) : { bySlot: new Map<string, WorkItem[]>(), rest: [] }), [ws, plan, now])
  const daySlots = slotsOn(date, ws.slots, ws.settings.weekAReference)
  const deadlines = ws.deadlines.filter((d) => d.date === date)
  const minutes = minutesOfDay(now)
  /** En fin de journée, les cours du matin ne doivent pas repousser la soirée hors de l'écran. */
  const isPast = (slot: Slot) => !compact && date === today && clockToMinutes(slot.end) <= minutes
  const past = daySlots.filter(isPast)
  const nextStudy = date >= today ? daySlots.find((s) => s.kind === 'etude' && !(date === today && clockToMinutes(s.end) <= minutes)) : undefined
  const row = (slot: Slot) => {
    const owner = subject(slot.subjectId)
    const study = slot.kind === 'etude'
    const current = date === today && clockToMinutes(slot.start) <= minutes && minutes < clockToMinutes(slot.end)
    const title = slot.title || owner?.name || slotKindLabels[slot.kind]
    const details = [title !== slotKindLabels[slot.kind] && slotKindLabels[slot.kind], slot.location, slot.week !== 'toutes' && `Sem. ${slot.week}`].filter(Boolean)
    const work = bySlot.get(slot.id) ?? []
    // Le créneau de travail qui vient est celui qui compte : lui seul est plein.
    const lead = slot === nextStudy && (!compact || date === today)
    return (
      <div key={slot.id} className={`rounded-2xl ${lead ? 'fill fill-block' : study ? 'bg-accent-soft' : 'bg-surface'} ${current && !lead ? 'ring-2 ring-accent' : ''}`}>
        <button type="button" onClick={() => onOpen(slot)} className={`flex w-full gap-3 p-3 text-left ${compact ? 'flex-col gap-1.5' : 'items-center'}`}>
          {!compact && <SlotIcon kind={slot.kind} owner={owner} />}
          {compact && <span className="flex items-center gap-1.5 text-sm text-muted tabular-nums"><SlotIcon kind={slot.kind} owner={owner} small />{slot.start}–{slot.end}</span>}
          <span className="min-w-0 flex-1">
            <span className={`block leading-snug font-medium break-words hyphens-auto ${compact ? 'text-sm' : ''}`}>{title}</span>
            {details.length > 0 && <span className="block text-sm text-muted">{details.join(', ')}</span>}
          </span>
          {!compact && <span className="shrink-0 text-right text-sm leading-snug tabular-nums"><span className="font-semibold">{slot.start}</span><br /><span className="text-muted">{slot.end}</span></span>}
        </button>
        {onWork && work.length > 0 && <div className="px-1.5 pb-1.5"><Work items={work} onOpen={onWork} compact={compact} /></div>}
      </div>
    )
  }
  return (
    <div className="space-y-2">
      {deadlines.map((d) => (
        <p key={d.id} className={`rounded-xl bg-danger-soft px-3 py-2 font-medium break-words hyphens-auto text-danger ${compact ? 'text-sm' : 'text-[15px]'}`}>
          {d.title}
          {d.time && ` à ${d.time}`}
        </p>
      ))}
      {daySlots.length === 0 && <p className={`rounded-2xl bg-surface text-[15px] text-muted ${compact ? 'p-3' : 'p-4'}`}>Rien de prévu.</p>}
      {past.length > 0 && <FoldedSection title={`Déjà passé (${past.length})`}><div className="space-y-2">{past.map(row)}</div></FoldedSection>}
      {daySlots.filter((s) => !isPast(s)).map(row)}
      {onWork && rest.length > 0 && (
        <div className="rounded-2xl bg-accent-soft p-1.5">
          <p className="px-1.5 pt-1.5 pb-2 font-medium">{daySlots.some((s) => s.kind === 'etude') ? 'Hors créneau' : 'Travail personnel'}</p>
          <Work items={rest} onOpen={onWork} compact={compact} />
        </div>
      )}
      {!compact && nextStudy && (bySlot.get(nextStudy.id)?.length ?? 0) > 0 && <Hint start={nextStudy.start} title={bySlot.get(nextStudy.id)![0]!.title} />}
      {onWork && !compact && plan && plan.items.length > 0 && <p className="px-1 pt-1 text-sm text-muted">Prévision recalculée chaque jour, à partir de tes tâches, de tes échéances et de tes essais.</p>}
    </div>
  )
}

/** Jarvis rappelle le prochain rendez-vous de travail, sauf s'il est réglé sur le silence. */
function Hint({ start, title }: { start: string; title: string }) {
  const { reaction, accessories, prefs } = useMascot('accueil')
  if (prefs.frequency === 'silencieux') return null
  return (
    <div className="flex items-center gap-3 pt-3">
      <Mascot mood={reaction.mood === 'decu' ? 'neutre' : reaction.mood} size={92} accessories={accessories} animate={prefs.animations} />
      <Speech className="min-w-0 flex-1">À {start}, on commence par « {title} ».</Speech>
    </div>
  )
}
