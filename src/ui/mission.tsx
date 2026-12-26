/** Lancer, ouvrir ou terminer une activité du programme, depuis n'importe quel écran. */
import { MessageCircle } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { setTaskDone } from '../data/commands'
import { loadFocus, startFocus } from '../data/focus-store'
import { tasks as taskRepository } from '../data/repositories'
import { formatMinutes } from '../domain/dates'
import type { Chapter, Deadline, Exercise, NewEntity, Task } from '../domain/schema'
import type { WorkItem } from '../planning/engine'
import { threadOf, threadPath } from '../relay/threads'
import { ChapterReviewSheet, CheckCircle } from './components/items'
import { Dot, List, Meta } from './components/primitives'
import { TaskForm } from './forms'
import { ExerciseSheet } from './practice-sheets'
import { useWorkspace } from './workspace'

type Panel = { type: 'task'; task?: Task; defaults?: Partial<NewEntity<Task>> } | { type: 'review'; chapter: Chapter } | { type: 'exercise'; id: string }

function preparationTask(deadline: Deadline, item: WorkItem): Partial<NewEntity<Task>> {
  return {
    title: item.title,
    kind: deadline.kind === 'concours' ? 'revision' : deadline.kind,
    deadlineId: deadline.id,
    subjectId: deadline.subjectId,
    estimatedMinutes: item.minutes,
  }
}

export function startLabel(item: WorkItem): string {
  switch (item.source) {
    case 'chapter-review': return 'Réviser'
    case 'error-review': return 'Ouvrir le carnet'
    case 'recall': return 'Commencer à réciter'
    case 'practice': return item.exerciseId ? 'Commencer l’exercice' : item.skillId ? 'Commencer la séance' : 'Ouvrir le chapitre'
    case 'deadline-prep': return 'Prévoir une tâche'
    case 'task': return item.inProgress ? 'Reprendre' : 'Commencer'
  }
}

export function useMission() {
  const { ws, chapter } = useWorkspace()
  const navigate = useNavigate()
  const [panel, setPanel] = useState<Panel | null>(null)

  /** Détails d'une activité, ou l'écran où elle se travaille. */
  const open = (item: WorkItem) => {
    if (item.source === 'task') {
      const task = ws.tasks.find((t) => t.id === item.refId)
      if (task) setPanel({ type: 'task', task })
    } else if (item.source === 'chapter-review') {
      const target = chapter(item.refId)
      if (target) setPanel({ type: 'review', chapter: target })
    } else if (item.source === 'error-review') {
      navigate('/progression/erreurs')
    } else if (item.source === 'recall') {
      navigate('/recitation')
    } else if (item.source === 'practice' && item.exerciseId) {
      setPanel({ type: 'exercise', id: item.exerciseId })
    } else if (item.source === 'practice') {
      navigate(item.skillId ? `/seance/${item.skillId}` : `/chapitre/${item.refId}`, { state: { from: 'accueil' } })
    } else {
      const deadline = ws.deadlines.find((d) => d.id === item.refId)
      if (deadline) setPanel({ type: 'task', defaults: preparationTask(deadline, item) })
    }
  }
  /** Une tâche ou un exercice précis se lance avec son minuteur ; le reste s'ouvre là où il se travaille. */
  const start = (item: WorkItem) => {
    const exercise = ws.exercises.find((e) => e.id === item.exerciseId)
    if (exercise) {
      startFocus({ key: `exercise:${exercise.id}`, title: exercise.title, method: item.method, minutes: exercise.targetMinutes, back: '/' })
      navigate('/focus')
      return
    }
    if (item.source !== 'task') return open(item)
    startFocus({ key: `task:${item.refId}`, title: item.title, method: item.method, minutes: item.minutes, back: '/' })
    if (!item.inProgress) void taskRepository.update(item.refId, { status: 'en_cours' })
    navigate('/focus')
  }
  /** Départ en cinq minutes, sans rien à choisir ; un départ déjà lancé reprend où il en est. */
  const launch = (item: WorkItem) => (loadFocus()?.launch ? navigate('/focus') : navigate('/depart', { state: { key: item.key } }))
  const complete = (item: WorkItem) => {
    const task = ws.tasks.find((t) => t.id === item.refId)
    if (task) void setTaskDone(task, true)
  }
  const exercise = panel?.type === 'exercise' ? ws.exercises.find((e) => e.id === panel.id) : undefined
  const sheets = (
    <>
      {exercise && <ExerciseSheet exercise={exercise} onClose={() => setPanel(null)} />}
      {panel?.type === 'task' && <TaskForm task={panel.task} defaults={panel.defaults} onClose={() => setPanel(null)} />}
      {panel?.type === 'review' && <ChapterReviewSheet chapter={panel.chapter} onClose={() => setPanel(null)} />}
    </>
  )
  return { open, start, launch, complete, addTask: () => setPanel({ type: 'task' }), openExercise: ({ id }: Exercise) => setPanel({ type: 'exercise', id }), sheets }
}

/** Ouvre la conversation propre à cette chose à faire. */
export function ChatLink({ item, className = '' }: { item: WorkItem; className?: string }) {
  return (
    <Link to={threadPath(threadOf(item))} aria-label={`Demander à Claude : ${item.title}`} className={`grid size-11 shrink-0 place-items-center ${className}`}>
      <MessageCircle size={20} aria-hidden />
    </Link>
  )
}

export function WorkList({ items, connected, onOpen, onComplete }: { items: WorkItem[]; connected: boolean; onOpen: (item: WorkItem) => void; onComplete: (item: WorkItem) => void }) {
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
              <Meta danger={item.reason.startsWith('En retard')} items={[item.reason]} />
            </span>
            <span className="shrink-0 text-sm text-muted tabular-nums">{formatMinutes(item.minutes)}</span>
          </button>
          {connected && <ChatLink item={item} className="text-muted" />}
        </li>
      ))}
    </List>
  )
}
