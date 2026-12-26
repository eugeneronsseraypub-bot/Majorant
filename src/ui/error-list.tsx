/** Erreurs du carnet, avec leur avancement et la prochaine action qui les corrige. */
import { Check } from 'lucide-react'
import { useState } from 'react'
import { formatDueDate } from '../domain/dates'
import { errorCategoryLabels } from '../domain/labels'
import type { ErrorEntry } from '../domain/schema'
import { errorCycle, type ErrorCycle } from '../pedagogy/error-cycle'
import { reviewError } from '../pedagogy/review-service'
import { OutcomeButtons } from './components/items'
import { MathText } from './components/MathText'
import { Button, Meta } from './components/primitives'
import { ErrorForm } from './forms'
import { describe, PracticePanels, type PracticePanel } from './practice-panels'
import { useWorkspace } from './workspace'

export function ErrorList({ errors }: { errors: ErrorEntry[] }) {
  const { ws, today } = useWorkspace()
  const [editing, setEditing] = useState<ErrorEntry | null>(null)
  const [practice, setPractice] = useState<{ panel: PracticePanel; chapterId: string } | null>(null)
  return (
    <>
      <ul className="space-y-2">
        {errors.map((error) => (
          <Entry
            key={error.id}
            cycle={errorCycle(ws, error, today)}
            onEdit={() => setEditing(error)}
            onOpen={(panel) => {
              const skill = ws.skills.find((s) => error.skillIds.includes(s.id))
              setPractice({ panel, chapterId: skill?.chapterId ?? error.chapterId ?? '' })
            }}
          />
        ))}
      </ul>
      {editing && <ErrorForm entry={editing} onClose={() => setEditing(null)} />}
      <PracticePanels
        panel={practice?.panel ?? null}
        chapterId={practice?.chapterId ?? ''}
        onOpen={(panel) => practice && setPractice({ ...practice, panel })}
        onClose={() => setPractice(null)}
      />
    </>
  )
}

/** Où en est l'erreur, en une phrase. */
export function errorStatus({ error, phase, due }: ErrorCycle, today: string): string {
  if (error.nextReviewOn === null) return phase === 'corrigee' && error.skillIds.length > 0 ? 'Corrigée, prouvée par deux exercices' : 'Revue, non prouvée par un exercice'
  const when = formatDueDate(error.nextReviewOn, today).toLowerCase()
  if (phase === 'verification') return due ? 'À vérifier maintenant' : `À vérifier : ${when}`
  if (phase === 'cours') return 'Cours à réciter'
  if (phase === 'exercice') return 'À refaire sur un exercice'
  return due ? 'À revoir' : `À revoir : ${when}`
}

const actionLabels = { cours: 'Réciter le cours', exercice: 'S’exercer', verification: 'Vérifier' } as const

/** La correction reste masquée : il faut d'abord essayer de la retrouver. */
function Entry({ cycle, onEdit, onOpen }: { cycle: ErrorCycle; onEdit: () => void; onOpen: (panel: PracticePanel) => void }) {
  const { today, subject, chapter } = useWorkspace()
  const [revealed, setRevealed] = useState(false)
  const { error, phase, due, next, occurrence } = cycle
  const open = error.nextReviewOn !== null
  const linked = error.skillIds.length > 0
  const activity = next && (due || phase !== 'verification') ? describe(next) : null
  const missing = next?.type === 'a_ajouter'
  return (
    <li className="rounded-2xl bg-surface p-4">
      <MathText text={error.description} />
      <Meta
        subject={subject(error.subjectId)}
        items={[chapter(error.chapterId)?.title, errorCategoryLabels[error.category], error.source, error.origin && 'Rempli par Claude', (!linked || !open) && !(due && !linked) && errorStatus(cycle, today)]}
      />
      {occurrence > 1 && <p className="mt-1 text-sm font-medium text-danger">{occurrence}e erreur de ce type sur cette compétence</p>}
      {linked && open && (
        <>
          <Track steps={[['Comprendre', error.correction !== '' && phase !== 'cours'], ['Refaire', phase === 'verification'], ['Vérifier', false]]} />
          <p className="mt-2 text-[15px]">
            <span className="font-semibold">{errorStatus(cycle, today)}.</span>
            {activity && next && <span className="text-muted">{next.type === 'exercice' ? ` ${next.exercise.title}. ` : next.type === 'connaissance' ? ` ${next.item.title}. ` : ' '}{next.reason}</span>}
          </p>
        </>
      )}
      {revealed && (
        <MathText text={error.correction || 'Aucune correction notée. Complète-la dès que tu l’as comprise.'} className="mt-3 rounded-xl bg-accent-soft px-3 py-2.5 text-[15px]" />
      )}
      <div className="mt-3 space-y-2">
        {activity && (
          <Button variant={missing ? 'secondary' : 'primary'} className="w-full" onClick={() => onOpen(activity.panel)}>
            {missing ? activity.action : actionLabels[phase as keyof typeof actionLabels]}
          </Button>
        )}
        {/* Faute d'exercice adapté, la révision garde l'erreur en mémoire sans la dire corrigée. */}
        {revealed && due && (!linked || missing) && (
          <OutcomeButtons
            stage={error.reviewStage}
            onChoose={(outcome) => {
              setRevealed(false)
              void reviewError(error, outcome, today)
            }}
          />
        )}
        <div className="flex gap-2">
          <Button className="flex-1" onClick={() => setRevealed(!revealed)}>{revealed ? 'Masquer la correction' : 'Voir la correction'}</Button>
          <Button variant="ghost" onClick={onEdit}>Modifier</Button>
        </div>
      </div>
    </li>
  )
}

function Track({ steps }: { steps: [string, boolean][] }) {
  return (
    <ol aria-label="Avancement de la correction" className="mt-3 grid grid-cols-3 gap-2">
      {steps.map(([label, done]) => (
        <li key={label} className={`border-t-3 pt-1.5 text-sm ${done ? 'border-accent font-medium' : 'border-line text-muted'}`}>
          <span className="inline-flex items-center gap-1">
            {label}
            {done && <Check size={14} strokeWidth={3} aria-label="fait" className="text-accent" />}
          </span>
        </li>
      ))}
    </ol>
  )
}
