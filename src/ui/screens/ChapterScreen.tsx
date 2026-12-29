/**
 * Page d'un chapitre. Le bilan répond d'emblée à quatre questions : que dois-je savoir,
 * qu'est-ce que je maîtrise, que dois-je travailler, quel est le prochain exercice ?
 */
import { ChevronDown } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useRelayLink } from '../../data/relay-db'
import { chapterThread } from '../../relay/threads'
import { AskClaude } from '../chat-link'
import type { PendingPdf } from '../../documents/document-service'
import { formatDueDate, formatMinutes } from '../../domain/dates'
import { chapterStatusLabels, contentOrigin, exerciseStageLabels, knowledgeGroupLabels, skillLevelLabels, skillRankLabels } from '../../domain/labels'
import { chapterStatuses, exerciseStages, knowledgeKinds, type Chapter } from '../../domain/schema'
import { errorCycle } from '../../pedagogy/error-cycle'
import { courseRoleLabels } from '../../pedagogy/course-role'
import { chapterMastery, isRecallable, knowledgeStateLabels } from '../../pedagogy/mastery'
import { exerciseState, isPicked } from '../../pedagogy/picked'
import { chapterFocus, cuesOf, isHidden, type ChapterFocus } from '../../pedagogy/priority'
import { chapterProgress, type ChapterProgress, type SkillProgress } from '../../pedagogy/progress'
import { setChapterStatus } from '../../pedagogy/review-service'
import { roadToFinal } from '../../pedagogy/road'
import { chapterNext } from '../../planning/day-list'
import { MathText } from '../components/MathText'
import { ChapterReviewSheet, TaskList } from '../components/items'
import { PdfPicker } from '../components/pdf'
import { Button, Card, Empty, FoldedSection, List, MasteryBar, Meta, Page, RowChevron, Section, Segmented } from '../components/primitives'
import { errorStatus } from '../error-list'
import { ChapterForm, ErrorForm, TaskForm } from '../forms'
import { PhotoCourseSheet } from '../photo-course'
import { NextStep, PracticePanels, type PracticePanel } from '../practice-panels'
import { useWorkspace } from '../workspace'
import { DocumentList, ImportForm, useAnalysisOf } from './DocumentScreens'

const views = [
  { value: 'bilan', label: 'Bilan' },
  { value: 'cours', label: 'Cours' },
  { value: 'exercices', label: 'Exercices' },
  { value: 'suivi', label: 'Suivi' },
] as const
type View = (typeof views)[number]['value']

type Panel = PracticePanel | { type: 'edit' | 'review' | 'task' | 'error' | 'photos' } | { type: 'import'; files: PendingPdf[] }

const Add = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <Button variant="ghost" className="-mr-3" aria-label={label} onClick={onClick}>Ajouter</Button>
)

export function ChapterScreen() {
  const { id = '' } = useParams()
  const { ws, today, subject, chapter } = useWorkspace()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [panel, setPanel] = useState<Panel | null>(null)
  const openAnalysis = useAnalysisOf()
  const current = chapter(id)
  if (!current) return <Navigate to="/matieres" replace />

  // Dans l'adresse : revenir d'un PDF ramène à la même rubrique.
  const view = views.find((v) => v.value === params.get('vue'))?.value ?? 'bilan'
  const show = (next: View) => setParams(next === 'bilan' ? {} : { vue: next }, { replace: true })
  const progress = chapterProgress(ws, id, today)
  const close = () => setPanel(null)
  const links = { subjectId: current.subjectId, chapterId: id }

  return (
    <Page
      back={{ to: `/matiere/${current.subjectId}`, label: subject(current.subjectId)?.name ?? 'Matière' }}
      title={current.title}
      eyebrow={<MasteryBar value={chapterMastery(current, ws.skills, ws.attempts)} />}
      action={<Button onClick={() => setPanel({ type: 'edit' })}>Modifier</Button>}
    >
      <div className="mb-5">
        <Segmented label="Rubriques du chapitre" value={view} options={[...views]} onChange={show} />
        <AskClaude thread={chapterThread(id)} about={current.title} className="mt-2.5" />
      </div>
      {view === 'bilan' && <Overview chapter={current} progress={progress} onOpen={setPanel} onShow={show} />}
      {view === 'cours' && <CourseView chapter={current} progress={progress} onOpen={setPanel} />}
      {view === 'exercices' && <PracticeView chapterId={id} progress={progress} onOpen={setPanel} />}
      {view === 'suivi' && <TrackingView chapter={current} onOpen={setPanel} />}

      <PracticePanels panel={panel} chapterId={id} onOpen={setPanel} onClose={close} />
      {panel?.type === 'edit' && <ChapterForm chapter={current} subjectId={current.subjectId} onClose={close} onDeleted={() => navigate(`/matiere/${current.subjectId}`, { replace: true })} />}
      {panel?.type === 'photos' && <PhotoCourseSheet links={{ subjectId: current.subjectId, chapterIds: [id], origin: null }} onSaved={openAnalysis} onClose={close} />}
      {panel?.type === 'review' && <ChapterReviewSheet chapter={current} onClose={close} />}
      {panel?.type === 'task' && <TaskForm defaults={links} onClose={close} />}
      {panel?.type === 'error' && <ErrorForm defaults={links} onClose={close} />}
      {panel?.type === 'import' && <ImportForm files={panel.files} links={{ subjectId: current.subjectId, chapterIds: [id], origin: null }} onClose={close} />}
    </Page>
  )
}

interface ViewProps {
  progress: ChapterProgress
  onOpen: (panel: Panel) => void
}

const PREVIEW = 4

function Overview({ chapter, progress, onOpen, onShow }: ViewProps & { chapter: Chapter; onShow: (view: View) => void }) {
  const { ws, now, today } = useWorkspace()
  const [expanded, setExpanded] = useState(false)
  const connected = Boolean(useRelayLink())
  const navigate = useNavigate()
  const { mastered, toWork } = progress
  const { next, listed } = useMemo(() => chapterNext(ws, chapter.id, now), [ws, chapter.id, now])
  const done = mastered.skills.length + mastered.knowledge.length
  const todo = toWork.skills.length + toWork.knowledge.length
  const focus = useMemo(() => chapterFocus(ws, chapter.id), [ws, chapter.id])
  const road = useMemo(() => roadToFinal(ws, chapter.id, today), [ws, chapter.id, today])
  const reviewDue = chapter.nextReviewOn !== null && chapter.nextReviewOn <= today
  /** Chapitre trié : tout ce qui n'est pas l'essentiel se déplie à la demande. */
  const Part = focus ? FoldedSection : Section

  if (progress.knowledge.length === 0 && progress.skills.length === 0 && !next) {
    return (
      <>
        {reviewDue && <ReviewCard chapter={chapter} onOpen={onOpen} />}
        <Empty
          title="Que faut-il savoir dans ce chapitre ?"
          action={
            <>
              {connected && <Button variant="primary" onClick={() => navigate('/analyse', { state: { chapterId: chapter.id } })}>Faire analyser mon cours</Button>}
              <Button variant={connected ? 'secondary' : 'primary'} onClick={() => onOpen({ type: 'knowledge-form' })}>Ajouter une connaissance</Button>
              <Button onClick={() => onOpen({ type: 'skill-form' })}>Ajouter une compétence</Button>
            </>
          }
        >
          Relève dans ton cours les définitions, théorèmes, démonstrations et méthodes, puis ce que tu dois savoir faire.
        </Empty>
      </>
    )
  }

  const work = [
    ...toWork.skills.map((s) => (
      <Row key={s.skill.id} title={s.skill.label} items={[skillLevelLabels[s.mastery.level], s.mastery.missing]} alert={s.mastery.failedStage !== null} onClick={() => onOpen({ type: 'skill', id: s.skill.id })} />
    )),
    ...toWork.knowledge.map((k) => (
      <Row key={k.item.id} title={k.item.title} items={[knowledgeStateLabels[k.state], k.role === 'kholle' ? courseRoleLabels.kholle : 'Cours']} alert={k.state === 'a_revoir'} onClick={() => onOpen({ type: 'recall', id: k.item.id })} />
    )),
  ]

  return (
    <>
      <dl className="mb-3 grid grid-cols-3 divide-x divide-line rounded-2xl bg-surface py-3 text-center">
        {(focus && road
          ? ([['Essentiel solide', `${focus.solid}/${focus.essentials.length}`], [road.exercises > 1 ? 'Exercices encore' : 'Exercice encore', road.exercises], ['Temps estimé', formatMinutes(road.minutes)]] as const)
          : focus
          ? ([['Essentiels', focus.essentials.length], ['Solides', focus.solid], ['Restants', focus.essentials.length - focus.solid]] as const)
          : ([['À savoir', done + todo], ['Maîtrisé', done], ['À travailler', todo]] as const)
        ).map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse">
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="text-2xl font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {next ? (
        <NextStep label="Prochain exercice" next={next} showSession listed={listed} onOpen={onOpen} />
      ) : (
        <Card className="mb-7">
          <p className="font-medium">Rien de plus à faire aujourd’hui sur ce chapitre.</p>
        </Card>
      )}
      {reviewDue && <ReviewCard chapter={chapter} onOpen={onOpen} />}

      {focus && <SortedWork focus={focus} skills={progress.skills} onOpen={onOpen} />}
      <Cues chapterId={chapter.id} />
      {!focus && todo > 0 && (
        <Section title="Ce que je dois travailler">
          <List>{expanded ? work : work.slice(0, PREVIEW)}</List>
          {work.length > PREVIEW && (
            <Button variant="ghost" className="w-full" onClick={() => setExpanded(!expanded)}>{expanded ? 'Réduire' : `Voir les ${work.length}`}</Button>
          )}
        </Section>
      )}

      <Part title="Ce que je maîtrise">
        {done > 0 ? (
          <List>
            {mastered.skills.map((s) => (
              <Row key={s.skill.id} title={s.skill.label} items={[skillLevelLabels[s.mastery.level], s.mastery.missing]} onClick={() => onOpen({ type: 'skill', id: s.skill.id })} />
            ))}
            {mastered.knowledge.map((k) => (
              <Row key={k.item.id} title={k.item.title} items={[k.state !== 'sue' && k.used ? 'Utilisé en exercice' : knowledgeStateLabels[k.state], 'Cours']} onClick={() => onOpen({ type: 'recall', id: k.item.id })} />
            ))}
          </List>
        ) : (
          <p className="px-1 text-[15px] text-muted">Rien de prouvé pour l’instant.</p>
        )}
      </Part>

      <Part title="Ce que je dois savoir">
        <List>
          {knowledgeKinds.map((kind) => {
            const group = progress.knowledge.filter((k) => k.item.kind === kind)
            if (group.length === 0) return null
            const known = group.filter((k) => k.state === 'sue').length
            return <Row key={kind} title={knowledgeGroupLabels[kind]} items={[kind === 'erreur_classique' ? `${group.length} à éviter` : group.every((k) => k.role === 'comprendre') ? `${group.length} à comprendre, sans réciter` : `Sues : ${known} sur ${group.length}`]} onClick={() => onShow('cours')} />
          })}
          {progress.skills.length > 0 && (
            <Row title="Compétences" items={[`Solides : ${mastered.skills.length} sur ${progress.skills.length}`]} onClick={() => onShow('exercices')} />
          )}
        </List>
      </Part>
    </>
  )
}

/** Réflexes à se redire de tête : la méthode d'abord, le premier geste d'un appui. */
function Cues({ chapterId }: { chapterId: string }) {
  const { ws } = useWorkspace()
  const { shown, total } = cuesOf(ws, chapterId)
  if (shown.length === 0) return null
  return (
    <FoldedSection title={`Les réflexes (${shown.length < total ? `${shown.length} sur ${total}` : total})`}>
      <List>
        {shown.map((skill) => (
          <li key={skill.id}>
            <details className="group/cue">
              <summary className="flex min-h-14 items-center gap-3 px-4 py-3 leading-snug">
                <span className="min-w-0 flex-1 break-words">{skill.label}</span>
                <ChevronDown size={18} aria-hidden className="shrink-0 text-muted group-open/cue:rotate-180" />
              </summary>
              <MathText text={skill.cue!} className="px-4 pb-3.5 leading-snug" />
            </details>
          </li>
        ))}
      </List>
    </FoldedSection>
  )
}

/** Chapitre trié : ce qui tombe d'abord, le reste replié. */
function SortedWork({ focus: { essentials, solid, waiting, final }, skills, onOpen }: { focus: ChapterFocus; skills: SkillProgress[]; onOpen: (panel: Panel) => void }) {
  const others = skills.filter(({ skill }) => !essentials.includes(skill))
  const row = ({ skill, mastery }: SkillProgress) => (
    <Row key={skill.id} title={skill.label} items={[!essentials.includes(skill) && skillRankLabels[skill.rank ?? 'utile'], skillLevelLabels[mastery.level], skill.serves]} alert={mastery.failedStage !== null} onClick={() => onOpen({ type: 'skill', id: skill.id })} />
  )
  return (
    <>
      <Section title="L’essentiel d’abord" aside={`Solides : ${solid} sur ${essentials.length}`}>
        <List>
          {skills.filter(({ skill }) => essentials.includes(skill)).map(row)}
          {final && <Row title={final.exercise.title} items={[{ cachee: 'S’ouvre quand l’essentiel est solide', ouverte: 'À faire maintenant, seul et au chrono', faite: 'Faite' }[final.state]]} onClick={() => onOpen({ type: 'practice', id: final.exercise.id })} />}
        </List>
      </Section>
      {others.length > 0 && <FoldedSection title={`${waiting.length > 0 ? 'Ensuite' : 'Utile et bonus'} (${others.length})`}><List>{others.map(row)}</List></FoldedSection>}
    </>
  )
}

function Row({ title, items, alert, onClick }: { title: string; items: (string | 0 | null | false | undefined)[]; alert?: boolean; onClick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left">
        <span className="min-w-0 flex-1">
          <span className="block leading-snug break-words">{title}</span>
          <Meta danger={alert} items={items} />
        </span>
        <RowChevron />
      </button>
    </li>
  )
}

function ReviewCard({ chapter, onOpen }: { chapter: Chapter; onOpen: (panel: Panel) => void }) {
  const { ws, today } = useWorkspace()
  const count = ws.reviews.filter((r) => r.targetId === chapter.id).length
  return (
    <Card className="mb-7 flex items-center justify-between gap-3">
      <div>
        <p className="font-medium">
          {chapter.nextReviewOn === null ? 'Aucune révision programmée' : chapter.nextReviewOn <= today ? 'À réviser maintenant' : `Révision : ${formatDueDate(chapter.nextReviewOn, today).toLowerCase()}`}
        </p>
        <p className="text-sm text-muted">
          {count > 0 ? `Révisé ${count} fois` : chapter.nextReviewOn ? 'Pas encore révisé' : chapter.status === 'connu' ? 'Tu le connais : un exercice difficile y revient de temps en temps.' : 'Les révisions commencent quand le chapitre est terminé.'}
        </p>
      </div>
      <Button onClick={() => onOpen({ type: 'review' })}>Réviser</Button>
    </Card>
  )
}

function CourseView({ chapter, progress, onOpen }: ViewProps & { chapter: Chapter }) {
  const { ws } = useWorkspace()
  const documents = ws.documents.filter((d) => d.chapterIds.includes(chapter.id))
  const connected = Boolean(useRelayLink())
  const navigate = useNavigate()
  return (
    <>
      <div className="mb-5 space-y-2">
        {connected && <Button className="w-full" onClick={() => navigate('/analyse', { state: { chapterId: chapter.id } })}>Faire analyser un cours ou un TD</Button>}
        <Button className="w-full" onClick={() => onOpen({ type: 'knowledge-form' })}>Ajouter une connaissance</Button>
      </div>
      {progress.knowledge.length === 0 && (
        <div className="mb-7">
          <Empty title="Aucune connaissance relevée">Parcours ton cours et note ce qu’il faut savoir restituer. Majorant n’ajoute rien à la place de ton professeur.</Empty>
        </div>
      )}
      {knowledgeKinds.map((kind) => {
        const group = progress.knowledge.filter((k) => k.item.kind === kind)
        if (group.length === 0) return null
        return (
          <Section key={kind} title={knowledgeGroupLabels[kind]} aside={kind !== 'erreur_classique' && !group.every((k) => k.role === 'comprendre') && `Sues : ${group.filter((k) => k.state === 'sue').length} sur ${group.length}`}>
            <List>
              {group.map(({ item, state, role, used }) => (
                <Row
                  key={item.id}
                  title={item.title}
                  items={[isRecallable(item) && (role === 'comprendre' && state === 'non_verifiee' ? courseRoleLabels.comprendre : used && state !== 'sue' ? 'Utilisé en exercice' : knowledgeStateLabels[state]), role === 'kholle' && courseRoleLabels.kholle, item.origin !== 'personnel' && contentOrigin(item), item.page && `p. ${item.page}`]}
                  alert={state === 'a_revoir'}
                  onClick={() => onOpen({ type: 'recall', id: item.id })}
                />
              ))}
            </List>
          </Section>
        )
      })}
      <Section
        title="Documents"
        aside={
          <span className="-mr-3 flex">
            <Button variant="ghost" onClick={() => onOpen({ type: 'photos' })}>Photos</Button>
            <PdfPicker label="Ajouter des PDF au chapitre" className="inline-flex min-h-11 items-center px-4 text-[15px] font-semibold text-accent" onPick={(files) => onOpen({ type: 'import', files })}>
              PDF
            </PdfPicker>
          </span>
        }
      >
        {documents.length > 0 ? <DocumentList documents={documents} /> : <p className="px-1 text-[15px] text-muted">Aucun document.</p>}
      </Section>
      {chapter.notes && <Section title="Notes"><Card><p className="text-[15px] whitespace-pre-wrap break-words">{chapter.notes}</p></Card></Section>}
    </>
  )
}

function PracticeView({ chapterId, progress, onOpen }: ViewProps & { chapterId: string }) {
  const { ws } = useWorkspace()
  const exercises = ws.exercises.filter((e) => e.chapterId === chapterId && !isHidden(e, ws))
  return (
    <>
      <Section title="Compétences" aside={<Add label="Ajouter une compétence" onClick={() => onOpen({ type: 'skill-form' })} />}>
        {progress.skills.length === 0 ? (
          <Empty title="Aucune compétence">Liste ce que tu dois savoir faire. Le niveau viendra de tes exercices.</Empty>
        ) : (
          <List>
            {progress.skills.map(({ skill, mastery }) => (
              <Row key={skill.id} title={skill.label} items={[skill.rank && skillRankLabels[skill.rank], skillLevelLabels[mastery.level], mastery.missing]} alert={mastery.failedStage !== null} onClick={() => onOpen({ type: 'skill', id: skill.id })} />
            ))}
          </List>
        )}
      </Section>
      <Section title="Exercices" aside={<Add label="Ajouter un exercice" onClick={() => onOpen({ type: 'exercise-form' })} />}>
        {exercises.length === 0 ? (
          <Empty title="Aucun exercice">Enregistre ceux de tes TD avec leur niveau et les compétences qu’ils travaillent.</Empty>
        ) : (
          <List>
            {exerciseStages.flatMap((stage) =>
              exercises
                .filter((e) => e.stage === stage)
                .map((e) => (
                  <Row key={e.id} title={e.title} items={[isPicked(e, ws) && 'Dans ta liste', exerciseStageLabels[stage], exerciseState(e, ws), e.origin === 'genere' && contentOrigin(e)]} onClick={() => onOpen({ type: 'practice', id: e.id })} />
                )),
            )}
          </List>
        )}
      </Section>
    </>
  )
}

function TrackingView({ chapter, onOpen }: { chapter: Chapter; onOpen: (panel: Panel) => void }) {
  const { ws, today } = useWorkspace()
  const tasks = ws.tasks.filter((t) => t.chapterId === chapter.id && t.status !== 'termine')
  const errors = ws.errors.filter((e) => e.chapterId === chapter.id)
  return (
    <>
      <div className="mb-3">
        <Segmented
          label="Avancement"
          value={chapter.status}
          options={chapterStatuses.map((value) => ({ value, label: chapterStatusLabels[value] }))}
          onChange={(status) => void setChapterStatus(chapter, status, today)}
        />
      </div>
      <ReviewCard chapter={chapter} onOpen={onOpen} />
      <Section title="Tâches en cours" aside={<Add label="Ajouter une tâche" onClick={() => onOpen({ type: 'task' })} />}>
        {tasks.length > 0 ? <TaskList tasks={tasks} /> : <p className="px-1 text-[15px] text-muted">Aucune tâche.</p>}
      </Section>
      <Section title="Erreurs" aside={<Add label="Ajouter une erreur" onClick={() => onOpen({ type: 'error' })} />}>
        {errors.length > 0 ? (
          <List>
            {errors.map((e) => (
              <li key={e.id} className="px-4 py-3">
                <p className="text-[15px] break-words">{e.description}</p>
                <Meta items={[e.source, errorStatus(errorCycle(ws, e, today), today)]} />
              </li>
            ))}
          </List>
        ) : (
          <p className="px-1 text-[15px] text-muted">Aucune erreur notée.</p>
        )}
      </Section>
    </>
  )
}
