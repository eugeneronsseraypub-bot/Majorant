/** Morceaux d'écran de la liste du jour : choix de la matière, ce qui est fait, exercices à ajouter. */
import { Check, Plus } from 'lucide-react'
import { pickExercise, unpickExercise } from '../data/commands'
import { formatMinutes } from '../domain/dates'
import { attemptResultLabels, autonomyLabels } from '../domain/labels'
import type { Exercise, Subject } from '../domain/schema'
import type { DoneToday } from '../planning/day-list'
import { isPicked } from '../pedagogy/picked'
import { TaskList } from './components/items'
import { Dot, FoldedSection, List, Meta, RowChevron } from './components/primitives'
import { useWorkspace } from './workspace'

/** Une matière, ou toutes. Défile sur le côté quand il y en a beaucoup. */
export function SubjectChips({ label, subjects, value, onChange }: { label: string; subjects: Subject[]; value: string | null; onChange: (id: string | null) => void }) {
  return (
    <div role="group" aria-label={label} className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
      {[{ id: null, name: 'Tout', color: null }, ...subjects].map(({ id, name, color }) => (
        <button key={id ?? 'tout'} type="button" aria-pressed={value === id} onClick={() => onChange(id)} className={`flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 text-[15px] font-medium ${value === id ? 'fill' : 'bg-surface'}`}>
          {color && value !== id && <Dot color={color} />}
          {name}
        </button>
      ))}
    </div>
  )
}

/** Mettre un exercice dans sa liste, ou l'en retirer, sans quitter la page. */
export function PickButton({ exercise }: { exercise: Exercise }) {
  const { ws } = useWorkspace()
  const picked = isPicked(exercise, ws)
  return (
    <button
      type="button"
      aria-label={`${picked ? 'Retirer de ma liste' : 'Ajouter à ma liste'} : ${exercise.title}`}
      aria-pressed={picked}
      onClick={() => void (picked ? unpickExercise(exercise) : pickExercise(exercise))}
      className="grid size-11 shrink-0 place-items-center"
    >
      <span className={`grid size-8 place-items-center rounded-full ${picked ? 'fill' : 'bg-sunken text-accent'}`}>{picked ? <Check size={18} strokeWidth={3} aria-hidden /> : <Plus size={18} aria-hidden />}</span>
    </button>
  )
}

/** Ce qui est fait aujourd'hui, exercices compris : rien ne disparaît de la liste sans trace. */
export function DoneSection({ done: { tasks, exercises, recited }, onOpen }: { done: DoneToday; onOpen: (exercise: Exercise) => void }) {
  const { ws } = useWorkspace()
  const count = tasks.length + exercises.length + recited
  if (count === 0) return null
  return (
    <FoldedSection title={`Fait aujourd’hui (${count})`}>
      <div className="mb-4 space-y-2">
        {exercises.length > 0 && (
          <List>
            {exercises.map((a) => {
              const exercise = ws.exercises.find((e) => e.id === a.targetId)
              const text = (
                <span className="min-w-0 flex-1">
                  <span className="block leading-snug break-words">{a.label}</span>
                  <Meta danger={a.result === 'echec'} items={[attemptResultLabels[a.result], autonomyLabels[a.autonomy], a.minutes && formatMinutes(a.minutes)]} />
                </span>
              )
              return (
                <li key={a.id}>
                  {exercise ? <button type="button" className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left" onClick={() => onOpen(exercise)}>{text}<RowChevron /></button> : <div className="px-4 py-3">{text}</div>}
                </li>
              )
            })}
          </List>
        )}
        {tasks.length > 0 && <TaskList tasks={tasks} />}
        {recited > 0 && <p className="px-1 text-[15px] text-muted">{recited} point{recited > 1 ? 's' : ''} de cours récité{recited > 1 ? 's' : ''}.</p>}
      </div>
    </FoldedSection>
  )
}
