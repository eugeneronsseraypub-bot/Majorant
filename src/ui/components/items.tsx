/** Éléments métier réutilisés par plusieurs écrans. */
import { Check } from 'lucide-react'
import { useState } from 'react'
import { setTaskDone } from '../../data/commands'
import { formatDueDate, formatMinutes } from '../../domain/dates'
import { reviewOutcomeLabels } from '../../domain/labels'
import { reviewOutcomes, type Chapter, type ReviewOutcome, type Task } from '../../domain/schema'
import { reviewChapter } from '../../pedagogy/review-service'
import { nextReview } from '../../pedagogy/spaced-repetition'
import { TaskForm } from '../forms'
import { useWorkspace } from '../workspace'
import { Button, List, Meta } from './primitives'
import { Sheet } from './Sheet'

export function CheckCircle({ checked, label, onToggle }: { checked: boolean; label: string; onToggle: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} aria-label={label} onClick={onToggle} className="grid size-11 shrink-0 place-items-center">
      <span className={`grid size-6 place-items-center rounded-full border-2 ${checked ? 'fill border-transparent' : 'border-muted/60'}`}>
        {checked && <Check size={15} strokeWidth={3} aria-hidden />}
      </span>
    </button>
  )
}

export function TaskList({ tasks, detail }: { tasks: Task[]; detail?: (task: Task) => string }) {
  const { today, subject } = useWorkspace()
  const [editing, setEditing] = useState<Task | null>(null)
  return (
    <>
      <List>
        {tasks.map((task) => {
          const done = task.status === 'termine'
          const late = !done && task.dueDate !== null && task.dueDate < today
          return (
            <li key={task.id} className="flex items-center pl-1.5">
              <CheckCircle checked={done} label={`${done ? 'Rouvrir' : 'Terminer'} : ${task.title}`} onToggle={() => void setTaskDone(task, !done)} />
              <button type="button" onClick={() => setEditing(task)} className="min-w-0 flex-1 py-3 pr-4 pl-1 text-left">
                <span className={`block text-base leading-snug break-words ${done ? 'text-muted line-through' : ''}`}>{task.title}</span>
                <Meta
                  danger={late}
                  subject={subject(task.subjectId)}
                  items={[
                    detail ? detail(task) : task.dueDate && !done && formatDueDate(task.dueDate, today),
                    formatMinutes(task.estimatedMinutes),
                    task.status === 'en_cours' && 'Commencée',
                  ]}
                />
              </button>
            </li>
          )
        })}
      </List>
      {editing && <TaskForm task={editing} onClose={() => setEditing(null)} />}
    </>
  )
}

/** Choix du résultat d'une révision, avec la date qui en découle. */
export function OutcomeButtons({ stage, onChoose }: { stage: number; onChoose: (outcome: ReviewOutcome) => void }) {
  const { today } = useWorkspace()
  return (
    <div className="grid grid-cols-3 gap-2">
      {reviewOutcomes.map((outcome) => (
        <Button key={outcome} variant={outcome === 'acquis' ? 'primary' : 'secondary'} className="flex-col gap-0 px-1 py-2" onClick={() => onChoose(outcome)}>
          {reviewOutcomeLabels[outcome]}
          <span className="text-xs font-normal opacity-80">{formatDueDate(nextReview(stage, outcome, today).nextReviewOn, today)}</span>
        </Button>
      ))}
    </div>
  )
}

export function ChapterReviewSheet({ chapter, onClose }: { chapter: Chapter; onClose: () => void }) {
  const { ws, today } = useWorkspace()
  const skills = ws.skills.filter((s) => s.chapterId === chapter.id)
  return (
    <Sheet title="Révision" onClose={onClose}>
      <h3 className="text-xl font-bold">{chapter.title}</h3>
      <p className="mt-1 mb-4 text-[15px] text-muted">
        Restitue le cours sans support, puis vérifie. {skills.length > 0 && 'Tu dois savoir :'}
      </p>
      {skills.length > 0 && (
        <ul className="mb-5 list-disc space-y-1.5 pl-5 text-[15px]">
          {skills.map((s) => (
            <li key={s.id}>{s.label}</li>
          ))}
        </ul>
      )}
      <p className="mb-2 text-sm font-medium text-muted">Comment ça s’est passé ? La prochaine révision en dépend.</p>
      <OutcomeButtons
        stage={chapter.reviewStage}
        onChoose={(outcome) => {
          void reviewChapter(chapter, outcome, today)
          onClose()
        }}
      />
    </Sheet>
  )
}

export function Countdown({ days }: { days: number }) {
  return (
    <span
      className={`grid h-11 w-12 shrink-0 place-items-center rounded-xl text-[15px] font-semibold tabular-nums ${days <= 2 ? 'bg-danger-soft text-danger' : 'bg-sunken'}`}
      aria-label={days === 0 ? 'Aujourd’hui' : `Dans ${days} jour${days > 1 ? 's' : ''}`}
    >
      {days === 0 ? 'Auj.' : `J−${days}`}
    </span>
  )
}
