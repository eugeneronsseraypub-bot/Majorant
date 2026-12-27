/** Prochaine activité et panneaux de travail, communs au chapitre, à la séance et au carnet d'erreurs. */
import { Play } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { pickExercise } from '../data/commands'
import { startFocus } from '../data/focus-store'
import { useRelayLink } from '../data/relay-db'
import { stageLabels } from '../domain/labels'
import type { Exercise, Knowledge, NewEntity, Skill } from '../domain/schema'
import type { Recommendation } from '../pedagogy/choice'
import { FINAL_METHOD, practiceMethod } from '../pedagogy/method'
import { servesOf } from '../pedagogy/priority'
import { threadPath } from '../relay/threads'
import { entryFrom } from './chat-link'
import { bigButton, Button, ButtonLink } from './components/primitives'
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
export function NextStep({ label, next, showSession = false, listed, onOpen }: { label: string; next: Recommendation; showSession?: boolean; /** Vrai : c'est aussi ce que dit la liste du jour. Faux : on peut l'y mettre. */ listed?: boolean; onOpen: (panel: PracticePanel) => void }) {
  const { ws } = useWorkspace()
  const connected = Boolean(useRelayLink())
  const { title, action, panel } = describe(next)
  const skill = next.type === 'connaissance' ? null : next.skill
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const start = (exercise: Exercise) => {
    startFocus({ key: `exercise:${exercise.id}`, title: exercise.title, method: exercise.final ? FINAL_METHOD : practiceMethod(exercise.stage), minutes: exercise.targetMinutes, back: pathname + search })
    navigate('/focus')
  }
  const serves = next.type === 'exercice' && skill?.rank ? servesOf(next.exercise, ws.skills) : undefined
  /** Raté deux fois : Claude cherche ce qui n'est pas compris, explique autrement, puis donne un autre énoncé. */
  const explain = connected && next.type === 'a_ajouter' && next.spent && skill
    ? () => navigate(threadPath(`competence:${skill.id}`), { state: { ...entryFrom(pathname + search), draft: 'J’ai raté deux fois les exercices sur cette méthode. Aide-moi à trouver ce que je n’ai pas compris, explique-le autrement, puis mets un autre énoncé dans ma liste.' } })
    : null
  return (
    <section aria-label={label} className="paper mb-7 rounded-2xl p-5">
      <p className="text-[15px] font-semibold text-accent">{label}</p>
      <h2 className="mt-1 text-[22px] leading-[1.2] font-semibold tracking-[-0.02em] break-words">{title}</h2>
      {showSession && next.type === 'exercice' && skill && <p className="mt-0.5 text-[15px] break-words">{skill.label}</p>}
      <p className="mt-1 text-[15px] text-muted">{next.reason}{serves && !next.reason.startsWith(serves) && ` ${serves}.`}{listed && ' Dans ta liste du jour.'}</p>
      {next.error && (
        <p className="mt-2 line-clamp-3 rounded-xl bg-sunken px-3 py-2 text-[15px] break-words">Erreur en cause : {next.error.description}</p>
      )}
      {next.type === 'exercice' ? (
        <>
          <Button variant="primary" className={`mt-4 ${bigButton}`} onClick={() => start(next.exercise)}>Commencer<Play size={17} fill="currentColor" aria-hidden /></Button>
          <div className="mt-2 flex gap-2">
            <Button className="flex-1" onClick={() => onOpen(panel)}>Noter le résultat</Button>
            {showSession && skill && <ButtonLink to={`/seance/${skill.id}`} className="flex-1">Séance guidée</ButtonLink>}
          </div>
          {listed === false && <Button variant="ghost" className="mt-1 w-full" onClick={() => void pickExercise(next.exercise)}>Ajouter à ma liste du jour</Button>}
        </>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          {explain && <Button variant="primary" className="w-full" onClick={explain}>Comprendre avec Claude</Button>}
          <Button variant={explain ? 'secondary' : 'primary'} className="flex-1" onClick={() => onOpen(panel)}>{action}</Button>
          {showSession && skill && <ButtonLink to={`/seance/${skill.id}`}>Séance guidée</ButtonLink>}
        </div>
      )}
    </section>
  )
}
