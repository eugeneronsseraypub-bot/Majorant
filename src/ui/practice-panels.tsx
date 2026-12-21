/** Prochaine activité et panneaux de travail, communs au chapitre, à la séance et au carnet d'erreurs. */
import { stageLabels } from '../domain/labels'
import type { Exercise, Knowledge, NewEntity, Skill } from '../domain/schema'
import type { Recommendation } from '../pedagogy/choice'
import { Button, ButtonLink } from './components/primitives'
import { ExerciseForm, KnowledgeForm, SkillForm } from './forms'
import { ExerciseSheet, RecallSheet, SkillSheet } from './practice-sheets'
import { useWorkspace } from './workspace'

/** Éléments ouverts par identifiant : la feuille affiche toujours la version enregistrée. */
export type PracticePanel =
  | { type: 'recall' | 'practice' | 'skill'; id: string }
  | { type: 'knowledge-form'; item?: Knowledge }
  | { type: 'skill-form'; skill?: Skill }
  | { type: 'exercise-form'; exercise?: Exercise; defaults?: Partial<NewEntity<Exercise>> }

interface PanelProps {
  panel: { type: string } | PracticePanel | null
  /** Chapitre d'un élément créé depuis ce panneau. */
  chapterId: string
  onOpen: (panel: PracticePanel) => void
  onClose: () => void
}

const kinds: readonly string[] = ['recall', 'practice', 'skill', 'knowledge-form', 'skill-form', 'exercise-form'] satisfies PracticePanel['type'][]
const isPractice = (panel: PanelProps['panel']): panel is PracticePanel => panel !== null && kinds.includes(panel.type)

export function PracticePanels({ panel, chapterId, onOpen, onClose }: PanelProps) {
  const { ws } = useWorkspace()
  if (!isPractice(panel)) return null
  switch (panel.type) {
    case 'recall': {
      const item = ws.knowledge.find((k) => k.id === panel.id)
      return item ? <RecallSheet item={item} onClose={onClose} onEdit={() => onOpen({ type: 'knowledge-form', item })} /> : null
    }
    case 'practice': {
      const exercise = ws.exercises.find((e) => e.id === panel.id)
      return exercise ? <ExerciseSheet exercise={exercise} onClose={onClose} onEdit={() => onOpen({ type: 'exercise-form', exercise })} /> : null
    }
    case 'skill': {
      const skill = ws.skills.find((s) => s.id === panel.id)
      return skill ? <SkillSheet skill={skill} onClose={onClose} onEdit={() => onOpen({ type: 'skill-form', skill })} /> : null
    }
    case 'knowledge-form':
      return <KnowledgeForm item={panel.item} chapterId={panel.item?.chapterId ?? chapterId} onClose={onClose} />
    case 'skill-form':
      return <SkillForm skill={panel.skill} chapterId={panel.skill?.chapterId ?? chapterId} onClose={onClose} />
    case 'exercise-form':
      return <ExerciseForm exercise={panel.exercise} defaults={panel.defaults} chapterId={panel.exercise?.chapterId ?? chapterId} onClose={onClose} />
  }
}

/** Ce que l'étudiant fera en appuyant sur le bouton d'une recommandation. */
export function describe(next: Recommendation): { title: string; action: string; panel: PracticePanel } {
  switch (next.type) {
    case 'connaissance':
      return { title: next.item.title, action: 'Restituer', panel: { type: 'recall', id: next.item.id } }
    case 'exercice':
      return { title: next.exercise.title, action: 'Travailler', panel: { type: 'practice', id: next.exercise.id } }
    case 'a_ajouter':
      return {
        title: next.skill?.label ?? stageLabels[next.stage],
        action: 'Ajouter un exercice',
        panel: { type: 'exercise-form', defaults: { stage: next.stage, skillIds: next.skill ? [next.skill.id] : [] } },
      }
  }
}

/** Carte de la prochaine activité, avec sa raison. */
export function NextStep({ label, next, showSession = false, onOpen }: { label: string; next: Recommendation; showSession?: boolean; onOpen: (panel: PracticePanel) => void }) {
  const { title, action, panel } = describe(next)
  const skill = next.type === 'connaissance' ? null : next.skill
  return (
    <section aria-label={label} className="mb-7 rounded-2xl bg-surface p-5">
      <p className="text-sm font-semibold text-accent">{label}</p>
      <h2 className="mt-1 text-xl leading-snug font-bold tracking-tight break-words">{title}</h2>
      {showSession && next.type === 'exercice' && skill && <p className="mt-0.5 text-[15px] break-words">{skill.label}</p>}
      <p className="mt-1 text-[15px] text-muted">{next.reason}</p>
      {next.error && (
        <p className="mt-2 line-clamp-3 rounded-xl bg-bg px-3 py-2 text-[15px] break-words">Erreur en cause : {next.error.description}</p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="primary" className="flex-1" onClick={() => onOpen(panel)}>{action}</Button>
        {showSession && skill && <ButtonLink to={`/seance/${skill.id}`}>Séance guidée</ButtonLink>}
      </div>
    </section>
  )
}
