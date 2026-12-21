import { useState } from 'react'
import { errorCategoryLabels } from '../../domain/labels'
import type { ErrorEntry } from '../../domain/schema'
import { errorBreakdown } from '../../pedagogy/mastery'
import { AddButton, Button, Empty, FoldedSection, Page, Section, SubNav } from '../components/primitives'
import { ErrorList } from '../error-list'
import { ErrorForm } from '../forms'
import { useWorkspace } from '../workspace'
import { subjectLinks } from './SubjectScreens'

export function ErrorsScreen() {
  const { ws, today } = useWorkspace()
  const [adding, setAdding] = useState(false)
  const [category, setCategory] = useState<ErrorEntry['category'] | null>(null)
  const breakdown = errorBreakdown(ws.errors)
  const shown = category ? ws.errors.filter((e) => e.category === category) : ws.errors
  const due = shown.filter((e) => e.nextReviewOn !== null && e.nextReviewOn <= today)
  const scheduled = shown.filter((e) => e.nextReviewOn !== null && e.nextReviewOn > today)
  const resolved = shown.filter((e) => e.nextReviewOn === null)

  return (
    <Page title="Matières" action={<AddButton label="Ajouter une erreur" onClick={() => setAdding(true)} />}>
      <SubNav links={subjectLinks} />
      {ws.errors.length === 0 ? (
        <Empty title="Carnet vide" action={<Button variant="primary" onClick={() => setAdding(true)}>Noter une erreur</Button>}>
          Après chaque DS ou TD, note tes erreurs : elles reviendront jusqu’à être corrigées.
        </Empty>
      ) : (
        <>
          {breakdown.length > 1 && (
            <div role="group" aria-label="Filtrer par cause" className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
              {breakdown.map((b) => (
                <button
                  key={b.category}
                  type="button"
                  aria-pressed={category === b.category}
                  onClick={() => setCategory(category === b.category ? null : b.category)}
                  className={`min-h-10 shrink-0 rounded-full px-4 text-sm font-medium ${category === b.category ? 'bg-accent text-on-accent' : 'bg-surface'}`}
                >
                  {errorCategoryLabels[b.category]} <span className="tabular-nums opacity-70">{b.count}</span>
                </button>
              ))}
            </div>
          )}
          {due.length > 0 && <Section title="À revoir maintenant" aside={due.length}><ErrorList errors={due} /></Section>}
          {scheduled.length > 0 && <Section title="Programmées" aside={scheduled.length}><ErrorList errors={scheduled} /></Section>}
          {resolved.length > 0 && <FoldedSection title={`Corrigées (${resolved.length})`}><ErrorList errors={resolved} /></FoldedSection>}
        </>
      )}
      {adding && <ErrorForm onClose={() => setAdding(false)} />}
    </Page>
  )
}

