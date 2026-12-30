/** Temps de travail à l'écran : la mesure tourne ici, et l'étudiant peut la vérifier et la compléter. */
import { useEffect, useMemo, useState } from 'react'
import { noteForgottenWork } from '../data/commands'
import { closeOldDays, isWorkPath, needsRecall, watchWork } from '../data/work-time'
import { addDays, formatLongDate, formatMinutes, type ISODate } from '../domain/dates'
import { workOn } from '../pedagogy/work-time'
import { recallSent } from '../relay/chat-service'
import { NumberField } from './components/fields'
import { Button, List, Segmented } from './components/primitives'
import { FormSheet, Sheet } from './components/Sheet'
import { useWorkspace } from './workspace'

export function useWorkTime(path: string) {
  const { today } = useWorkspace()
  const working = isWorkPath(path)
  useEffect(() => (working ? watchWork() : undefined), [working])
  useEffect(() => {
    void needsRecall().then((first) => (first ? recallSent() : closeOldDays(today))).catch(() => undefined)
  }, [today])
}

const DAYS = 7
const clock = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })

/** Ce que Majorant a compté, moment par moment : l'étudiant voit d'où vient le total, et ajoute ce qui manque. */
export function HoursSheet({ onClose }: { onClose: () => void }) {
  const { ws, today } = useWorkspace()
  const [adding, setAdding] = useState(false)
  const days = useMemo(() => Array.from({ length: DAYS }, (_, i) => addDays(today, -i)).map((date) => ({ date, ...workOn(ws, date) })), [ws, today])
  if (adding) return <ForgottenPanel today={today} onClose={() => setAdding(false)} />
  return (
    <Sheet title="Mes heures" onClose={onClose}>
      <List>
        {days.map(({ date, minutes, blocks, added }) => (
          <li key={date} className="flex items-baseline justify-between gap-4 px-4 py-3">
            <span className="min-w-0">
              <span className="block font-medium">{date === today ? 'Aujourd’hui' : date === addDays(today, -1) ? 'Hier' : formatLongDate(date)}</span>
              {blocks.map((b) => <span key={b.start} className="block text-[15px] text-muted tabular-nums">{clock.formatRange(b.start, b.end)}</span>)}
              {added > 0 && <span className="block text-[15px] text-muted">{formatMinutes(added)} ajoutées</span>}
            </span>
            <span className="shrink-0 font-semibold tabular-nums">{formatMinutes(minutes)}</span>
          </li>
        ))}
      </List>
      <Button className="mt-4 min-h-12 w-full" onClick={() => setAdding(true)}>Ajouter du temps</Button>
    </Sheet>
  )
}

export function ForgottenPanel({ today, onClose }: { today: ISODate; onClose: () => void }) {
  const { ws } = useWorkspace()
  const [date, setDate] = useState(addDays(today, -1))
  const [minutes, setMinutes] = useState<number | null>(60)
  const [subjectId, setSubject] = useState<string | null>(null)
  return (
    <FormSheet title="Travail oublié" onClose={onClose} onSubmit={async () => {
      if (minutes === null || !Number.isInteger(minutes) || minutes < 5 || minutes > 600) throw new Error('Indique une durée entre 5 minutes et 10 heures.')
      await noteForgottenWork({ date, minutes, subjectId })
    }}>
      <Segmented label="Jour" value={date} options={[{ value: addDays(today, -1), label: 'Hier' }, { value: today, label: 'Aujourd’hui' }]} onChange={setDate} />
      <NumberField label="Durée en minutes" value={minutes} onChange={setMinutes} />
      {ws.subjects.length > 0 && <Segmented<string> label="Matière" value={subjectId} options={ws.subjects.slice(0, 4).map((s) => ({ value: s.id, label: s.name }))} onChange={setSubject} />}
    </FormSheet>
  )
}
