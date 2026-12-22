import { useState } from 'react'
import { addDays, daysBetween, formatLongDate, formatShortDate, toISODate } from '../../domain/dates'
import { deadlineKindLabels } from '../../domain/labels'
import type { Deadline, Task } from '../../domain/schema'
import { kholleProgress } from '../../pedagogy/course-role'
import { Countdown, TaskList } from '../components/items'
import { AddButton, Button, Empty, FoldedSection, List, Meta, Page, Section, SubNav } from '../components/primitives'
import { DeadlineForm, TaskForm } from '../forms'
import { useWorkspace } from '../workspace'

export const planningLinks = [
  { to: '/semaine', label: 'Semaine' },
  { to: '/travail', label: 'Tâches' },
  { to: '/travail/echeances', label: 'Échéances' },
]

export function TasksScreen() {
  const { ws, today } = useWorkspace()
  const [adding, setAdding] = useState(false)
  const open = ws.tasks
    .filter((t) => t.status !== 'termine')
    .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.createdAt.localeCompare(b.createdAt))
  const done = ws.tasks
    .filter((t) => t.status === 'termine')
    .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
  const nextWeek = addDays(today, 7)
  const groups: { title: string; tasks: Task[] }[] = [
    { title: 'En retard', tasks: open.filter((t) => t.dueDate !== null && t.dueDate < today) },
    { title: 'Aujourd’hui', tasks: open.filter((t) => t.dueDate === today) },
    { title: 'Dans les 7 jours', tasks: open.filter((t) => t.dueDate !== null && t.dueDate > today && t.dueDate <= nextWeek) },
    { title: 'Plus tard', tasks: open.filter((t) => t.dueDate !== null && t.dueDate > nextWeek) },
    { title: 'Sans date limite', tasks: open.filter((t) => t.dueDate === null) },
  ].filter((group) => group.tasks.length > 0)

  return (
    <Page title="Planning" action={<AddButton label="Ajouter une tâche" onClick={() => setAdding(true)} />}>
      <SubNav links={planningLinks} />
      {groups.map((group) => (
        <Section key={group.title} title={group.title} aside={group.tasks.length}>
          <TaskList tasks={group.tasks} />
        </Section>
      ))}
      {groups.length === 0 && (
        <Empty title="Aucune tâche en cours" action={<Button variant="primary" onClick={() => setAdding(true)}>Ajouter une tâche</Button>}>
          Note ici chaque TD, DM ou cours à reprendre, avec une date limite si possible.
        </Empty>
      )}
      {done.length > 0 && (
        <div className="mt-7">
          <FoldedSection title={`Terminées (${done.length})`}>
            <TaskList tasks={done.slice(0, 50)} detail={(t) => (t.completedAt ? `Le ${formatShortDate(toISODate(new Date(t.completedAt)))}` : '')} />
          </FoldedSection>
        </div>
      )}
      {adding && <TaskForm onClose={() => setAdding(false)} />}
    </Page>
  )
}

export function DeadlinesScreen() {
  const { ws, today } = useWorkspace()
  const [editing, setEditing] = useState<Deadline | 'new' | null>(null)
  const upcoming = ws.deadlines.filter((d) => d.date >= today)
  const past = ws.deadlines.filter((d) => d.date < today).reverse()
  return (
    <Page title="Planning" action={<AddButton label="Ajouter une échéance" onClick={() => setEditing('new')} />}>
      <SubNav links={planningLinks} />
      {upcoming.length > 0 ? (
        <DeadlineList deadlines={upcoming} onOpen={setEditing} />
      ) : (
        <Empty title="Aucune échéance à venir" action={<Button variant="primary" onClick={() => setEditing('new')}>Ajouter une échéance</Button>}>
          DS, khôlles, DM : Majorant répartit le travail en fonction de ces dates.
        </Empty>
      )}
      {past.length > 0 && (
        <div className="mt-7">
          <FoldedSection title={`Passées (${past.length})`}>
            <DeadlineList deadlines={past} onOpen={setEditing} />
          </FoldedSection>
        </div>
      )}
      {editing && <DeadlineForm deadline={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </Page>
  )
}

function DeadlineList({ deadlines, onOpen }: { deadlines: Deadline[]; onOpen: (deadline: Deadline) => void }) {
  const { ws, today, subject } = useWorkspace()
  return (
    <List>
      {deadlines.map((d) => {
        const linked = ws.tasks.filter((t) => t.deadlineId === d.id)
        const done = linked.filter((t) => t.status === 'termine').length
        const days = daysBetween(today, d.date)
        const kholle = d.kind === 'colle' && days >= 0 ? kholleProgress(ws, d) : null
        return (
          <li key={d.id}>
            <button type="button" onClick={() => onOpen(d)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
              {days >= 0 && <Countdown days={days} />}
              <span className="min-w-0 flex-1">
                <span className="block leading-snug break-words">{d.title}</span>
                <Meta
                  subject={subject(d.subjectId)}
                  items={[
                    formatLongDate(d.date) + (d.time ? `, ${d.time}` : ''),
                    !d.subjectId && deadlineKindLabels[d.kind],
                    kholle && kholle.total > 0 && `${kholle.chosen ? 'Questions sues' : 'Énoncés sus'} : ${kholle.known} sur ${kholle.total}`,
                    linked.length > 0 ? `${done}/${linked.length} ${linked.length > 1 ? 'tâches faites' : 'tâche faite'}` : days >= 0 && !kholle?.total && 'Aucune tâche prévue',
                  ]}
                />
              </span>
            </button>
          </li>
        )
      })}
    </List>
  )
}
