/** Envoyer sa réponse à un exercice : Claude la corrige et remplit la fiche. */
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { autonomyLabels, exerciseStageLabels } from '../domain/labels'
import { autonomyLevels, type Attempt, type Exercise } from '../domain/schema'
import { continuationNote, missingParts, nameParts, rightParts } from '../pedagogy/answer-parts'
import { exerciseSubject, sendQuestion } from '../relay/chat-service'
import { announce, attend } from '../relay/presence'
import { openReport } from '../relay/report-service'
import { describeThread, exerciseThread, threadPath } from '../relay/threads'
import { entryFrom } from './chat-link'
import { NumberField, TextArea } from './components/fields'
import { MathText } from './components/MathText'
import { Figures } from './components/page-image'
import { Notice } from './components/primitives'
import { FormSheet } from './components/Sheet'
import { DictationBar, DictationError, joinText, MicButton, useDictation } from './dictation'
import { PhotoButton, PhotoThumbs, usePhotos } from './photo-input'
import { Choice } from './report-fields'
import { useWorkspace } from './workspace'

/** Un brouillon par exercice, tant que l'application reste ouverte : fermer la feuille par erreur ne perd rien. */
const drafts = new Map<string, { text: string; photos: string[] }>()

export function AnswerSheet({ exercise, minutes = null, retry = false, helped = null, onSent, onClose }: {
  exercise: Exercise
  /** Durée mesurée par le minuteur, à confirmer. */
  minutes?: number | null
  /** Nouvel essai après une correction : il a déjà été aidé. */
  retry?: boolean
  /** Aide ouverte pendant l'exercice : un exemple, ou le corrigé. */
  helped?: Attempt['autonomy'] | null
  onSent?: (path: string) => void
  onClose: () => void
}) {
  const { ws, today, chapter } = useWorkspace()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const saved = drafts.get(exercise.id)
  const [text, setText] = useState(saved?.text ?? '')
  const pictures = usePhotos(saved?.photos)
  const [autonomy, setAutonomy] = useState<Attempt['autonomy'] | null>(helped ?? (retry ? 'indice' : null))
  const [duration, setDuration] = useState(minutes)
  const dictation = useDictation((said) => setText((current) => joinText(current, said)))
  useEffect(() => attend(), [])
  const before = useLiveQuery(() => openReport(exercise.id), [exercise.id])?.report
  const [right, missing] = before ? [rightParts(before), missingParts(before)] : [[], []]

  const close = () => {
    drafts.set(exercise.id, { text, photos: pictures.photos })
    onClose()
  }
  const send = async () => {
    if (dictation.state !== 'repos') throw new Error('Termine d’abord ta dictée.')
    if (!text.trim() && pictures.photos.length === 0) throw new Error('Photographie ta copie, dicte ou écris ta réponse.')
    if (!autonomy) throw new Error('Indique si tu as travaillé seul.')
    const id = exerciseThread(exercise, chapter(exercise.chapterId)?.status === 'connu')
    const topic = describeThread(ws, id, today)
    const skills = ws.skills.filter((s) => exercise.skillIds.includes(s.id)).map((s) => s.label)
    const before = await openReport(exercise.id)
    const subject = exerciseSubject(exercise, [...(before ? [continuationNote(before.report)] : []), `Niveau : ${exerciseStageLabels[exercise.stage]}`, ...(skills.length > 0 ? [`Compétences : ${skills.join(' ; ')}`] : []), `Il dit l’avoir fait : ${autonomyLabels[autonomy].toLowerCase()}`])
    // L'envoi continue seul : son état s'affiche sous la réponse, dans la discussion.
    void sendQuestion({ text, photos: pictures.photos, subject, thread: { id, title: topic?.title ?? exercise.title, context: topic?.context ?? '' }, answer: { exerciseId: exercise.id, autonomy, minutes: duration } })
    drafts.delete(exercise.id)
    const path = threadPath(id)
    if (onSent) onSent(path)
    else navigate(path, { state: entryFrom(pathname + search) })
  }
  return (
    <FormSheet title="Ma réponse" onClose={onClose} onSubmit={send} submitLabel="Envoyer" closeLabel="Fermer" onDismiss={close}>
      <h3 className="text-xl font-bold break-words">{exercise.title}</h3>
      {right.length > 0 && missing.length > 0 && <Notice>Déjà juste : {nameParts(right)}. Envoie seulement {nameParts(missing)}, le reste est gardé.</Notice>}
      <FoldedStatement exercise={exercise} />
      <PhotoThumbs photos={pictures.photos} onRemove={pictures.remove} />
      {pictures.error && <Notice tone="danger">{pictures.error}</Notice>}
      <DictationError dictation={dictation} />
      <DictationBar dictation={dictation} />
      {(dictation.state === 'repos' || dictation.state === 'echec') && (
        <div className="flex gap-2">
          {!pictures.full && <PhotoButton busy={pictures.busy} onFiles={(files) => { announce(); void pictures.add(files) }} label="Ma copie" />}
          <MicButton dictation={dictation} label="Dicter" />
        </div>
      )}
      <TextArea label="Ta réponse, ou ce qui t’a bloqué" rows={4} value={text} onChange={(value) => { announce(); setText(value) }} />
      <Choice label="Tu l’as fait comment ?" values={[...autonomyLevels].reverse()} labels={autonomyLabels} value={autonomy} onChange={setAutonomy} />
      <NumberField label="Durée réelle (min), si tu la connais" value={duration} onChange={setDuration} />
      <p className="text-sm text-muted">Ta copie passe par ton relais, puis par Claude : n’y montre pas ton nom.</p>
    </FormSheet>
  )
}

/** Énoncé replié : l'étudiant vient de le travailler, la suite doit rester à portée. */
export function FoldedStatement({ exercise }: { exercise: Exercise }) {
  if (!exercise.statement && !exercise.figures?.length) return null
  return (
    <details>
      <summary className="flex min-h-11 items-center text-[15px] font-medium text-accent">Revoir l’énoncé</summary>
      <div className="space-y-3">
        {exercise.statement && <MathText text={exercise.statement} className="rounded-xl bg-bg px-3 py-2.5 text-[15px]" />}
        <Figures item={exercise} />
      </div>
    </details>
  )
}
