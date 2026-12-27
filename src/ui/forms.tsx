/** Formulaires de création et de modification, un par entité. */
import { Plus } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  addKnowledge,
  deleteChapter,
  deleteDeadline,
  deleteDocument,
  deleteError,
  deleteExercise,
  deleteKnowledge,
  deleteSkill,
  deleteSlot,
  deleteSubject,
  deleteTask,
} from '../data/commands'
import { chapters, deadlines, documents, exercises, knowledge, skills, slots, subjects, tasks } from '../data/repositories'
import { importDocuments, type ImportSummary, type PendingPdf } from '../documents/document-service'
import { repeatExtraction } from '../documents/extraction-service'
import { usePagesToCheck, usePageCounts } from '../documents/use-library'
import { saveError } from '../pedagogy/practice-service'
import { isRecallable } from '../pedagogy/mastery'
import { addDays, formatMinutes } from '../domain/dates'
import {
  deadlineKindLabels,
  documentKindLabels,
  errorCategoryLabels,
  exerciseStageLabels,
  knowledgeKindLabels,
  originLabels,
  pageStatusLabels,
  priorityLabels,
  skillRankLabels,
  slotKindLabels,
  slotWeekLabels,
  subjectColorLabels,
  taskKindLabels,
  weekdayLabels,
} from '../domain/labels'
import {
  priorities,
  subjectColors,
  type Chapter,
  type Deadline,
  type DocumentMeta,
  type ErrorEntry,
  type Exercise,
  type Knowledge,
  type NewEntity,
  type Skill,
  type SkillRank,
  type Slot,
  type Subject,
  type Task,
} from '../domain/schema'
import { CheckList, DateField, DocumentLinkFields, Field, FieldRow, NumberField, SelectField, SubjectChapterFields, SubjectField, TextArea, TextField, TimeField, useDraft } from './components/fields'
import { checkImport, PdfPicker, PendingPdfList, ReusedSheet } from './components/pdf'
import { Button, colorHex, Segmented } from './components/primitives'
import { FormSheet } from './components/Sheet'
import { useWorkspace } from './workspace'

const durations = [10, 15, 20, 30, 45, 60, 90, 120, 180, 240]

export function TaskForm({ task, defaults, onClose }: { task?: Task; defaults?: Partial<NewEntity<Task>>; onClose: () => void }) {
  const { ws } = useWorkspace()
  const { draft, set, patch } = useDraft<NewEntity<Task>>({
    title: '',
    kind: 'td',
    status: 'a_faire',
    priority: 'normale',
    estimatedMinutes: 45,
    dueDate: null,
    plannedFor: null,
    completedAt: null,
    subjectId: null,
    chapterId: null,
    deadlineId: null,
    notes: '',
    ...defaults,
    ...task,
  })
  const minutes = [...new Set([...durations, draft.estimatedMinutes])].sort((a, b) => a - b)
  const save = () => {
    const input = { ...draft, title: draft.title.trim() }
    return task ? tasks.update(task.id, input) : tasks.create(input)
  }
  return (
    <FormSheet
      title={task ? 'Modifier la tâche' : 'Nouvelle tâche'}
      onClose={onClose}
      onSubmit={save}
      onDelete={task && (() => deleteTask(task.id))}
    >
      <TextField label="Quoi faire" value={draft.title} onChange={set('title')} required placeholder="Exercices 3 à 6 du TD 4" />
      <SubjectChapterFields subjectId={draft.subjectId} chapterId={draft.chapterId} onChange={patch} />
      <FieldRow>
        <DateField label="Date limite" value={draft.dueDate} onChange={set('dueDate')} />
        <Field label="Durée estimée">
          <select className="input" value={draft.estimatedMinutes} onChange={(e) => set('estimatedMinutes')(Number(e.target.value))}>
            {minutes.map((m) => (
              <option key={m} value={m}>
                {formatMinutes(m)}
              </option>
            ))}
          </select>
        </Field>
      </FieldRow>
      <details className="group" open={task !== undefined}>
        <summary className="flex min-h-11 items-center gap-1.5 text-[15px] font-medium text-accent group-open:hidden">
          <Plus size={18} aria-hidden />
          Plus d’options
        </summary>
        <div className="space-y-4">
          <FieldRow>
            <SelectField label="Type" value={draft.kind} labels={taskKindLabels} onChange={set('kind')} />
            <DateField label="À faire le" value={draft.plannedFor} onChange={set('plannedFor')} />
          </FieldRow>
          <div>
            <p className="mb-1 text-sm font-medium text-muted">Priorité</p>
            <Segmented
              label="Priorité"
              value={draft.priority}
              options={priorities.map((value) => ({ value, label: priorityLabels[value] }))}
              onChange={set('priority')}
            />
          </div>
          <Field label="Échéance liée">
            <select className="input" value={draft.deadlineId ?? ''} onChange={(e) => set('deadlineId')(e.target.value || null)}>
              <option value="">Aucune</option>
              {ws.deadlines.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
          </Field>
          <TextArea label="Notes" value={draft.notes} onChange={set('notes')} />
        </div>
      </details>
    </FormSheet>
  )
}

export function DeadlineForm({ deadline, defaults, onClose }: { deadline?: Deadline; defaults?: Partial<NewEntity<Deadline>>; onClose: () => void }) {
  const { ws, today } = useWorkspace()
  const { draft, set, patch } = useDraft<NewEntity<Deadline>>({
    title: '',
    kind: 'ds',
    date: addDays(today, 7),
    time: null,
    subjectId: null,
    chapterIds: [],
    knowledgeIds: [],
    notes: '',
    ...defaults,
    ...deadline,
  })
  const available = ws.chapters.filter((c) => c.subjectId === draft.subjectId)
  // Questions de cours : dans l'ordre des chapitres, seulement pour une khôlle.
  const questions = draft.kind === 'colle' ? ws.knowledge.filter((k) => draft.chapterIds.includes(k.chapterId) && isRecallable(k)) : []
  const chosen = (draft.knowledgeIds ?? []).filter((id) => questions.some((k) => k.id === id))
  const save = () => {
    const input = { ...draft, title: draft.title.trim(), knowledgeIds: chosen }
    return deadline ? deadlines.update(deadline.id, input) : deadlines.create(input)
  }
  return (
    <FormSheet
      title={deadline ? 'Modifier l’échéance' : 'Nouvelle échéance'}
      onClose={onClose}
      onSubmit={save}
      onDelete={deadline && (() => deleteDeadline(deadline.id))}
    >
      <TextField label="Titre" value={draft.title} onChange={set('title')} required placeholder="DS de mathématiques n°4" />
      <FieldRow>
        <SelectField label="Type" value={draft.kind} labels={deadlineKindLabels} onChange={set('kind')} />
        <SubjectField value={draft.subjectId} onChange={(subjectId) => patch({ subjectId, chapterIds: [], knowledgeIds: [] })} />
      </FieldRow>
      <FieldRow>
        <DateField label="Date" value={draft.date} onChange={(date) => set('date')(date ?? '')} required />
        <TimeField label="Heure" value={draft.time} onChange={set('time')} />
      </FieldRow>
      {available.length > 0 && (
        <CheckList legend="Chapitres au programme" options={available.map((c) => ({ id: c.id, label: c.title }))} value={draft.chapterIds} onChange={set('chapterIds')} />
      )}
      {questions.length > 0 && (
        <div>
          <CheckList legend={`Questions de cours à savoir par cœur (${chosen.length})`} options={questions.map((k) => ({ id: k.id, label: k.title }))} value={chosen} onChange={set('knowledgeIds')} />
          <p className="mt-1.5 text-sm text-muted">Coche celles du programme donné par ton professeur. Sans choix, Majorant te fait réciter les définitions, théorèmes et démonstrations de ces chapitres.</p>
        </div>
      )}
      <TextArea label="Notes" value={draft.notes} onChange={set('notes')} />
    </FormSheet>
  )
}

export function SlotForm({ slot, weekday, onClose }: { slot?: Slot; weekday?: number; onClose: () => void }) {
  const { ws } = useWorkspace()
  const { draft, set } = useDraft<NewEntity<Slot>>({
    title: '',
    kind: 'cours',
    weekday: weekday ?? 1,
    start: '08:00',
    end: '10:00',
    week: 'toutes',
    subjectId: null,
    location: '',
    ...slot,
  })
  const save = async () => {
    if (draft.end <= draft.start) throw new Error('L’heure de fin doit suivre l’heure de début.')
    const input = { ...draft, title: draft.title.trim(), location: draft.location.trim() }
    await (slot ? slots.update(slot.id, input) : slots.create(input))
  }
  return (
    <FormSheet
      title={slot ? 'Modifier le créneau' : 'Nouveau créneau'}
      onClose={onClose}
      onSubmit={save}
      onDelete={slot && (() => deleteSlot(slot.id))}
    >
      <FieldRow>
        <SelectField label="Type" value={draft.kind} labels={slotKindLabels} onChange={set('kind')} />
        <SubjectField value={draft.subjectId} onChange={set('subjectId')} />
      </FieldRow>
      <Field label="Jour">
        <select className="input" value={draft.weekday} onChange={(e) => set('weekday')(Number(e.target.value))}>
          {weekdayLabels.map((label, i) => (
            <option key={label} value={i + 1}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <FieldRow>
        <TimeField label="Début" value={draft.start} onChange={(v) => set('start')(v ?? '')} required />
        <TimeField label="Fin" value={draft.end} onChange={(v) => set('end')(v ?? '')} required />
      </FieldRow>
      <FieldRow>
        <TextField label="Salle" value={draft.location} onChange={set('location')} />
        <TextField label="Intitulé (facultatif)" value={draft.title} onChange={set('title')} />
      </FieldRow>
      {(ws.settings.weekAReference !== null || draft.week !== 'toutes') && (
        <SelectField label="Fréquence" value={draft.week} labels={slotWeekLabels} onChange={set('week')} />
      )}
      {draft.kind === 'etude' && (
        <p className="text-sm text-muted">Les créneaux de travail personnel déterminent le temps disponible du plan de la journée.</p>
      )}
    </FormSheet>
  )
}

export function SubjectForm({ subject, onClose, onDeleted }: { subject?: Subject; onClose: () => void; onDeleted?: () => void }) {
  const { ws } = useWorkspace()
  const { draft, set } = useDraft<NewEntity<Subject>>({
    name: '',
    color: subjectColors[ws.subjects.length % subjectColors.length]!,
    weight: 3,
    order: Math.max(0, ...ws.subjects.map((s) => s.order)) + 1,
    ...subject,
  })
  const save = () => {
    const input = { ...draft, name: draft.name.trim() }
    return subject ? subjects.update(subject.id, input) : subjects.create(input)
  }
  const count = subject ? ws.chapters.filter((c) => c.subjectId === subject.id).length : 0
  return (
    <FormSheet
      title={subject ? 'Modifier la matière' : 'Nouvelle matière'}
      onClose={onClose}
      onSubmit={save}
      onDelete={
        subject &&
        (async () => {
          await deleteSubject(subject.id)
          onDeleted?.()
        })
      }
      deleteWarning={count > 0 ? `Supprimer aussi ${count} chapitre${count > 1 ? 's' : ''} ?` : undefined}
    >
      <TextField label="Nom" value={draft.name} onChange={set('name')} required />
      <fieldset>
        <legend className="mb-1 text-sm font-medium text-muted">Couleur</legend>
        <div className="flex justify-between">
          {subjectColors.map((color) => (
            <label key={color} className="grid size-10 place-items-center rounded-full has-checked:bg-sunken" title={subjectColorLabels[color]}>
              <input type="radio" name="color" className="peer sr-only" checked={draft.color === color} onChange={() => set('color')(color)} aria-label={subjectColorLabels[color]} />
              <span className="size-6 rounded-full peer-checked:ring-2 peer-checked:ring-ink peer-checked:ring-offset-2 peer-checked:ring-offset-surface peer-focus-visible:outline-2" style={{ background: colorHex[color] }} />
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <p className="mb-1 text-sm font-medium text-muted">Importance dans la planification</p>
        <Segmented label="Importance" value={draft.weight} options={[1, 2, 3, 4, 5].map((value) => ({ value, label: String(value) }))} onChange={set('weight')} />
      </div>
    </FormSheet>
  )
}

export function ChapterForm({ chapter, subjectId, onClose, onDeleted }: { chapter?: Chapter; subjectId: string; onClose: () => void; onDeleted?: () => void }) {
  const { ws } = useWorkspace()
  const siblings = ws.chapters.filter((c) => c.subjectId === subjectId)
  const { draft, set } = useDraft<NewEntity<Chapter>>({
    subjectId,
    title: '',
    order: Math.max(0, ...siblings.map((c) => c.order)) + 1,
    status: 'a_venir',
    notes: '',
    reviewStage: 0,
    nextReviewOn: null,
    ...chapter,
  })
  const [files, setFiles] = useState<PendingPdf[]>([])
  const [reused, setReused] = useState<ImportSummary['reused']>([])
  /** Créé au premier envoi : si un PDF échoue, réessayer ne doit pas créer un second chapitre. */
  const createdId = useRef<string | null>(null)
  const save = async () => {
    const input = { ...draft, title: draft.title.trim() }
    if (chapter) return chapters.update(chapter.id, { title: input.title, notes: input.notes, nextReviewOn: input.nextReviewOn })
    if (createdId.current) await chapters.update(createdId.current, { title: input.title, notes: input.notes })
    else createdId.current = (await chapters.create(input)).id
    if (files.length === 0) return
    const summary = await importDocuments(files, { subjectId, chapterIds: [createdId.current], origin: null }, setFiles)
    try {
      const complete = checkImport(summary)
      setReused(summary.reused)
      return complete
    } catch (cause) {
      throw new Error(`Le chapitre est créé, mais : ${(cause as Error).message}`, { cause })
    }
  }
  const count = chapter ? [ws.skills, ws.knowledge, ws.exercises].reduce((sum, list) => sum + list.filter((r) => r.chapterId === chapter.id).length, 0) : 0
  if (reused.length > 0 && files.length === 0) return <ReusedSheet reused={reused} onClose={onClose} />
  return (
    <FormSheet
      title={chapter ? 'Modifier le chapitre' : 'Nouveau chapitre'}
      onClose={onClose}
      onSubmit={save}
      onDelete={
        chapter &&
        (async () => {
          await deleteChapter(chapter.id)
          onDeleted?.()
        })
      }
      deleteWarning={count > 0 ? `Supprimer aussi ses ${count} élément${count > 1 ? 's' : ''} et résultats ?` : undefined}
    >
      <TextField label="Titre" value={draft.title} onChange={set('title')} required placeholder="Espaces vectoriels" />
      {!chapter && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-muted">PDF : cours, TD, corrigés, compléments</p>
          {files.length > 0 && <PendingPdfList items={files} onChange={setFiles} />}
          <PdfPicker
            label="Ajouter des PDF"
            className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-sunken px-4 text-[15px] font-semibold"
            onPick={(items) => setFiles([...files, ...items])}
          >
            <Plus size={18} aria-hidden />
            Ajouter des PDF
          </PdfPicker>
        </div>
      )}
      <TextArea label="Notes" value={draft.notes} onChange={set('notes')} rows={4} />
      {chapter && <DateField label="Prochaine révision" value={draft.nextReviewOn} onChange={set('nextReviewOn')} hint="Laisse vide pour ne plus programmer de révision." />}
    </FormSheet>
  )
}

export function SkillForm({ skill, chapterId, onClose }: { skill?: Skill; chapterId: string; onClose: () => void }) {
  const { ws } = useWorkspace()
  const { draft, set } = useDraft<{ label: string; knowledgeIds: string[]; rank: SkillRank | '' }>({ label: skill?.label ?? '', knowledgeIds: skill?.knowledgeIds ?? [], rank: skill?.rank ?? '' })
  const course = ws.knowledge.filter((k) => k.chapterId === chapterId && isRecallable(k)).map((k) => ({ id: k.id, label: k.title }))
  const save = () => {
    const input = { label: draft.label.trim(), knowledgeIds: draft.knowledgeIds, rank: draft.rank || undefined }
    return skill ? skills.update(skill.id, input) : skills.create({ chapterId, ...input, level: 0, assessedAt: null })
  }
  return (
    <FormSheet
      title={skill ? 'Modifier la compétence' : 'Nouvelle compétence'}
      onClose={onClose}
      onSubmit={save}
      onDelete={skill && (() => deleteSkill(skill.id))}
    >
      <TextField label="Je sais…" value={draft.label} onChange={set('label')} required placeholder="Montrer qu’une famille est libre" />
      <div>
        <SelectField label="Rang dans le chapitre" value={draft.rank} labels={{ '': 'Pas trié', ...skillRankLabels }} onChange={set('rank')} />
        <p className="mt-1 text-sm text-muted">Dès qu’une compétence a un rang, l’essentiel passe d’abord et le reste attend.</p>
      </div>
      {course.length > 0 && (
        <div>
          <CheckList legend="Cours nécessaire (facultatif)" options={course} value={draft.knowledgeIds} onChange={set('knowledgeIds')} />
          <p className="mt-1 text-sm text-muted">Vérifié en début de séance, et repris après une erreur de cours ou de méthode.</p>
        </div>
      )}
    </FormSheet>
  )
}

type Source = Pick<Knowledge, 'origin' | 'documentId' | 'page' | 'figures'>

/** Origine d'un contenu et renvoi vers la page du PDF. */
function SourceFields({ value, chapterId, onChange }: { value: Source; chapterId: string; onChange: (patch: Partial<Source>) => void }) {
  const { ws, chapter } = useWorkspace()
  const subjectId = chapter(chapterId)?.subjectId
  // Les documents du chapitre d'abord, puis ceux de la matière : un même PDF sert à plusieurs chapitres.
  const linked = ws.documents.filter((d) => d.chapterIds.includes(chapterId))
  const available = [...linked, ...ws.documents.filter((d) => !linked.includes(d) && (d.subjectId === subjectId || d.id === value.documentId))]
  return (
    <>
      <SelectField label="Origine" value={value.origin} labels={originLabels} onChange={(origin) => onChange({ origin })} />
      {available.length > 0 && (
        <FieldRow>
          <Field label="Document">
            <select className="input" value={value.documentId ?? ''} onChange={(e) => onChange({ documentId: e.target.value || null, page: null, figures: undefined })}>
              <option value="">Aucun</option>
              {available.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </Field>
          {value.documentId && <NumberField label="Page" value={value.page} onChange={(page) => onChange({ page })} />}
        </FieldRow>
      )}
    </>
  )
}

export function KnowledgeForm({ item, chapterId, onClose }: { item?: Knowledge; chapterId: string; onClose: () => void }) {
  const { draft, set, patch } = useDraft<NewEntity<Knowledge>>({
    chapterId,
    kind: 'definition',
    title: '',
    content: '',
    origin: 'personnel',
    documentId: null,
    page: null,
    ...item,
  })
  const titles = draft.title.split('\n').map((line) => line.trim()).filter(Boolean)
  const save = async () => {
    if (titles.length === 0) throw new Error('Écris au moins un intitulé.')
    if (item) await knowledge.update(item.id, { ...draft, title: titles.join(' ') })
    else await addKnowledge(titles, { ...draft, content: titles.length === 1 ? draft.content : '' })
  }
  return (
    <FormSheet
      title={item ? 'Modifier' : 'À savoir'}
      onClose={onClose}
      onSubmit={save}
      onDelete={item && (() => deleteKnowledge(item.id))}
      deleteWarning="Supprimer aussi ses résultats ?"
    >
      <SelectField label="Type" value={draft.kind} labels={knowledgeKindLabels} onChange={set('kind')} />
      <TextArea
        label="Intitulé"
        value={draft.title}
        onChange={set('title')}
        required
        rows={2}
        hint={item ? undefined : 'Une ligne par élément pour en ajouter plusieurs.'}
      />
      {titles.length < 2 && <TextArea label="Contenu exact (facultatif)" value={draft.content} onChange={set('content')} rows={5} />}
      <SourceFields value={draft} chapterId={chapterId} onChange={patch} />
    </FormSheet>
  )
}

export function ExerciseForm({ exercise, chapterId, defaults, onClose }: { exercise?: Exercise; chapterId: string; defaults?: Partial<NewEntity<Exercise>>; onClose: () => void }) {
  const { ws, chapter } = useWorkspace()
  const { draft, set, patch } = useDraft<NewEntity<Exercise>>({
    chapterId,
    title: '',
    stage: 'application',
    skillIds: [],
    statement: '',
    solution: '',
    targetMinutes: null,
    origin: 'personnel',
    documentId: null,
    page: null,
    ...defaults,
    ...exercise,
  })
  const subjectId = chapter(chapterId)?.subjectId
  // Un exercice transversal peut mobiliser les autres chapitres de la matière.
  const available = ws.skills.filter(
    (s) => s.chapterId === chapterId || draft.skillIds.includes(s.id) || (draft.stage === 'transversal' && chapter(s.chapterId)?.subjectId === subjectId),
  )
  const save = () => {
    const input = { ...draft, title: draft.title.trim() }
    return exercise ? exercises.update(exercise.id, input) : exercises.create(input)
  }
  return (
    <FormSheet
      title={exercise ? 'Modifier l’exercice' : 'Nouvel exercice'}
      onClose={onClose}
      onSubmit={save}
      onDelete={exercise && (() => deleteExercise(exercise.id))}
      deleteWarning="Supprimer ? Les résultats sont conservés."
    >
      <TextField label="Exercice" value={draft.title} onChange={set('title')} required placeholder="TD 4, exercice 3" />
      <FieldRow>
        <SelectField label="Niveau" value={draft.stage} labels={exerciseStageLabels} onChange={set('stage')} />
        <NumberField label="Durée visée (min)" value={draft.targetMinutes} onChange={set('targetMinutes')} />
      </FieldRow>
      {available.length > 0 ? (
        <CheckList legend="Compétences travaillées" options={available} value={draft.skillIds} onChange={set('skillIds')} />
      ) : (
        <p className="text-sm text-muted">Ajoute d’abord les compétences du chapitre : sans elles, cet exercice ne prouvera rien.</p>
      )}
      <SourceFields value={draft} chapterId={chapterId} onChange={patch} />
      <TextArea label="Énoncé (facultatif)" value={draft.statement} onChange={set('statement')} />
      <TextArea label="Corrigé (facultatif)" value={draft.solution} onChange={set('solution')} />
    </FormSheet>
  )
}

export function ErrorForm({ entry, defaults, onClose }: { entry?: ErrorEntry; defaults?: Partial<NewEntity<ErrorEntry>>; onClose: () => void }) {
  const { ws, today } = useWorkspace()
  const { draft, set, patch } = useDraft<NewEntity<ErrorEntry>>({
    subjectId: null,
    chapterId: null,
    category: 'methode',
    skillIds: [],
    stage: null,
    source: '',
    description: '',
    correction: '',
    reviewStage: 0,
    nextReviewOn: addDays(today, 1),
    ...defaults,
    ...entry,
  })
  const available = ws.skills.filter((s) => s.chapterId === draft.chapterId || draft.skillIds.includes(s.id))
  return (
    <FormSheet
      title={entry ? 'Modifier l’erreur' : 'Nouvelle erreur'}
      onClose={onClose}
      onSubmit={() => saveError(draft, entry)}
      onDelete={entry && (() => deleteError(entry.id))}
    >
      <TextArea label="Ce que j’ai fait de faux" value={draft.description} onChange={set('description')} required />
      <TextArea label="Ce qu’il fallait faire" value={draft.correction} onChange={set('correction')} />
      <FieldRow>
        <SelectField label="Cause" value={draft.category} labels={errorCategoryLabels} onChange={set('category')} />
        <TextField label="Origine" value={draft.source} onChange={set('source')} placeholder="DS n°3" />
      </FieldRow>
      <SubjectChapterFields subjectId={draft.subjectId} chapterId={draft.chapterId} onChange={(links) => patch(links.chapterId === draft.chapterId ? links : { ...links, skillIds: [] })} />
      {available.length > 0 ? (
        <>
          <CheckList legend="Compétences en cause" options={available} value={draft.skillIds} onChange={set('skillIds')} />
          {draft.skillIds.length > 0 && (
            <SelectField
              label="Niveau de l’exercice raté"
              value={draft.stage ?? ''}
              labels={{ '': 'Non précisé', ...exerciseStageLabels }}
              onChange={(stage) => set('stage')(stage === '' ? null : stage)}
            />
          )}
          <p className="text-sm text-muted">Avec une compétence, l’erreur n’est corrigée que par des exercices réussis. Sans elle, elle revient seulement en révision.</p>
        </>
      ) : (
        draft.chapterId && <p className="text-sm text-muted">Ce chapitre n’a pas encore de compétence : l’erreur reviendra en révision, sans exercice pour prouver qu’elle est corrigée.</p>
      )}
    </FormSheet>
  )
}

export function DocumentForm({ document, onClose }: { document: DocumentMeta; onClose: () => void }) {
  const { draft, set, patch } = useDraft({
    name: document.name,
    kind: document.kind,
    subjectId: document.subjectId,
    chapterIds: document.chapterIds,
    origin: document.origin,
  })
  return (
    <FormSheet
      title="Modifier le document"
      onClose={onClose}
      onSubmit={() => documents.update(document.id, { ...draft, name: draft.name.trim() })}
      onDelete={() => deleteDocument(document.id)}
      deleteWarning="Supprimer le PDF de cet appareil ?"
    >
      <TextField label="Nom" value={draft.name} onChange={set('name')} required />
      <SelectField label="Type" value={draft.kind} labels={documentKindLabels} onChange={set('kind')} />
      <DocumentLinkFields value={draft} onChange={patch} />
      <ReadingPanel document={document} />
    </FormSheet>
  )
}

/** Ce que Majorant a pu lire dans le PDF, et les pages à contrôler soi-même. */
function ReadingPanel({ document }: { document: DocumentMeta }) {
  const counts = usePageCounts()?.get(document.id)
  const toCheck = usePagesToCheck(document.id)
  const [busy, setBusy] = useState(false)
  const read = counts ? Object.values(counts).reduce((sum, count) => sum + count, 0) : 0
  const plural = document.pageCount > 1 ? 's' : ''
  const repeat = async () => {
    setBusy(true)
    await repeatExtraction(document.id).catch(() => undefined)
    setBusy(false)
  }
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-muted">Texte du PDF</p>
      <p className="text-[15px]" role="status">
        {busy
          ? 'Lecture en cours…'
          : read < document.pageCount
            ? `${read} page${read > 1 ? 's' : ''} lue${read > 1 ? 's' : ''} sur ${document.pageCount}.`
            : `${counts?.texte ?? 0} page${plural} sur ${document.pageCount} avec du texte, utilisable${plural} par la recherche.`}
      </p>
      {toCheck && toCheck.length > 0 && (
        <ul className="flex flex-wrap gap-x-5">
          {toCheck.slice(0, 40).map(({ page, status }) => (
            <li key={page}>
              <Link to={`/document/${document.id}?page=${page}`} className="inline-flex min-h-11 items-center text-[15px] text-accent">
                p. {page} : {pageStatusLabels[status].toLowerCase()}
              </Link>
            </li>
          ))}
          {toCheck.length > 40 && <li className="inline-flex min-h-11 items-center text-[15px] text-muted">et {toCheck.length - 40} autres</li>}
        </ul>
      )}
      <Button className="w-full" disabled={busy} onClick={() => void repeat()}>Relire le texte</Button>
    </div>
  )
}
