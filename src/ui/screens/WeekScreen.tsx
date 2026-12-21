import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { addDays, clockToMinutes, formatLongDate, formatShortDate, minutesOfDay, mondayOf, weekdayOf, weekLetter, type ISODate } from '../../domain/dates'
import { slotKindLabels, weekdayLabels } from '../../domain/labels'
import type { Slot, Subject } from '../../domain/schema'
import { slotsOn } from '../../planning/timetable'
import { AddButton, Button, colorHex, Empty, Page } from '../components/primitives'
import { SlotForm } from '../forms'
import { useWorkspace } from '../workspace'

export function WeekScreen() {
  const { ws, today } = useWorkspace()
  const [day, setDay] = useState<ISODate>(today)
  const [editing, setEditing] = useState<Slot | 'new' | null>(null)
  const monday = mondayOf(day)
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i))
  const letter = weekLetter(day, ws.settings.weekAReference)

  return (
    <Page
      wide
      title="Semaine"
      eyebrow={`Du ${formatShortDate(monday)} au ${formatShortDate(days[6]!)}${letter ? `, semaine ${letter}` : ''}`}
      action={<AddButton label="Ajouter un créneau" onClick={() => setEditing('new')} />}
    >
      <div className="mb-5 flex items-center gap-1">
        <button type="button" aria-label="Semaine précédente" onClick={() => setDay(addDays(day, -7))} className="grid h-14 w-9 shrink-0 place-items-center text-muted">
          <ChevronLeft size={20} aria-hidden />
        </button>
        <div className="grid flex-1 grid-cols-7 gap-1 xl:hidden">
          {days.map((date, i) => {
            const selected = date === day
            return (
              <button
                key={date}
                type="button"
                aria-pressed={selected}
                aria-label={formatLongDate(date)}
                onClick={() => setDay(date)}
                className={`flex h-14 flex-col items-center justify-center rounded-xl text-sm ${selected ? 'bg-accent text-on-accent' : date === today ? 'font-semibold text-accent' : ''}`}
              >
                <span className={selected ? '' : 'text-muted'}>{weekdayLabels[i]![0]}</span>
                <span className="text-[17px] font-semibold tabular-nums">{Number(date.slice(8))}</span>
              </button>
            )
          })}
        </div>
        {day !== today && (
          <Button variant="ghost" className="hidden xl:inline-flex" onClick={() => setDay(today)}>
            Cette semaine
          </Button>
        )}
        <button type="button" aria-label="Semaine suivante" onClick={() => setDay(addDays(day, 7))} className="grid h-14 w-9 shrink-0 place-items-center text-muted">
          <ChevronRight size={20} aria-hidden />
        </button>
      </div>

      {ws.slots.length === 0 ? (
        <Empty title="Ton emploi du temps est vide" action={<Button variant="primary" onClick={() => setEditing('new')}>Ajouter un créneau</Button>}>
          Ajoute tes cours, puis tes créneaux de travail personnel : ils déterminent ce qui tient dans ta journée.
        </Empty>
      ) : (
        <>
          <div className="xl:hidden">
            <h2 className="mb-2 px-1 text-[17px] font-semibold">{formatLongDate(day)}</h2>
            <DaySlots date={day} onOpen={setEditing} />
          </div>
          <div className="hidden grid-cols-7 gap-3 xl:grid">
            {days.map((date) => (
              <div key={date} className="min-w-0">
                <h2 className={`mb-2 text-sm font-semibold ${date === today ? 'text-accent' : 'text-muted'}`}>
                  {weekdayLabels[weekdayOf(date) - 1]} {Number(date.slice(8))}
                </h2>
                <DaySlots date={date} onOpen={setEditing} compact />
              </div>
            ))}
          </div>
        </>
      )}
      {editing && <SlotForm slot={editing === 'new' ? undefined : editing} weekday={weekdayOf(day)} onClose={() => setEditing(null)} />}
    </Page>
  )
}

const dot = (owner?: Subject) => (
  <span aria-hidden className="block size-2.5 shrink-0 rounded-full" style={{ background: owner ? colorHex[owner.color] : 'var(--muted)' }} />
)

function DaySlots({ date, onOpen, compact }: { date: ISODate; onOpen: (slot: Slot) => void; compact?: boolean }) {
  const { ws, now, today, subject } = useWorkspace()
  const daySlots = slotsOn(date, ws.slots, ws.settings.weekAReference)
  const deadlines = ws.deadlines.filter((d) => d.date === date)
  const minutes = minutesOfDay(now)
  return (
    <div className="space-y-2">
      {deadlines.map((d) => (
        <p key={d.id} className={`rounded-xl bg-danger-soft px-3 py-2 font-medium break-words hyphens-auto text-danger ${compact ? 'text-sm' : 'text-[15px]'}`}>
          {d.title}
          {d.time && ` à ${d.time}`}
        </p>
      ))}
      {daySlots.length === 0 && <p className={`rounded-2xl bg-surface text-[15px] text-muted ${compact ? 'p-3' : 'p-4'}`}>Rien de prévu.</p>}
      {daySlots.map((slot) => {
        const owner = subject(slot.subjectId)
        const study = slot.kind === 'etude'
        const current = date === today && clockToMinutes(slot.start) <= minutes && minutes < clockToMinutes(slot.end)
        const title = slot.title || owner?.name || slotKindLabels[slot.kind]
        const details = [title !== slotKindLabels[slot.kind] && slotKindLabels[slot.kind], slot.location, slot.week !== 'toutes' && `Sem. ${slot.week}`].filter(Boolean)
        return (
          <button
            key={slot.id}
            type="button"
            onClick={() => onOpen(slot)}
            className={`flex w-full gap-3 rounded-2xl p-3 text-left ${compact ? 'flex-col gap-1' : ''} ${study ? 'bg-accent-soft' : 'bg-surface'} ${current ? 'ring-2 ring-accent' : ''}`}
          >
            <span className={`shrink-0 text-sm text-muted tabular-nums ${compact ? 'flex items-center gap-1.5' : 'w-12'}`}>
              {compact && dot(owner)}
              {compact ? `${slot.start}–${slot.end}` : <>{slot.start}<br />{slot.end}</>}
            </span>
            <span className="flex min-w-0 gap-2">
              {!compact && <span className="mt-[7px] h-2.5">{dot(owner)}</span>}
              <span className="min-w-0">
                <span className={`block font-medium break-words hyphens-auto ${compact ? 'text-sm' : ''}`}>{title}</span>
                {details.length > 0 && <span className="block text-sm text-muted">{details.join(', ')}</span>}
              </span>
            </span>
          </button>
        )
      })}
    </div>
  )
}
