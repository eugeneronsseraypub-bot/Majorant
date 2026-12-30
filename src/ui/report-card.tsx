/** Fiche remplie par Claude, sous sa correction. L'étudiant garde le dernier mot : il la corrige ou la retire. */
import { Check, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import type { ChatMessage } from '../data/relay-db'
import { attemptResultLabels, autonomyLabels, errorCategoryLabels, writingLabels } from '../domain/labels'
import type { ReportPart } from '../domain/relay'
import { autonomyLevels, type Attempt, type Exercise } from '../domain/schema'
import { formatMinutes } from '../domain/dates'
import { nameParts, partsOf, rightParts } from '../pedagogy/answer-parts'
import { discardExercise, type ExerciseReport } from '../pedagogy/practice-service'
import { isFiling } from '../relay/chat-service'
import { correctReport, saveReport } from '../relay/report-service'
import { AnswerSheet } from './answer-sheet'
import { useDraft } from './components/fields'
import { MathText } from './components/MathText'
import { VariantButton } from './correction'
import { Button, ConfirmButton, Meta } from './components/primitives'
import { FormSheet } from './components/Sheet'
import { ExerciseSheet } from './practice-sheets'
import { ReportFields } from './report-fields'
import { useWorkspace } from './workspace'

/** Où en est chaque question. L'icône et le mot portent l'information, pas la couleur seule. */
function Parts({ parts, kept }: { parts: ReportPart[]; kept: string[] }) {
  if (parts.length === 0) return null
  const states = { juste: 'juste', a_reprendre: 'à reprendre', absente: 'pas encore envoyée' }
  return (
    <>
      <ul aria-label="Questions" className="mt-3 flex flex-wrap gap-2 text-sm font-medium">
        {parts.map((p) => (
          <li key={p.name} className={`flex min-h-8 items-center gap-1.5 rounded-full px-3 ${p.state === 'juste' ? 'bg-gain-soft text-gain' : 'bg-surface'}`}>
            {p.state === 'juste' ? <Check size={15} aria-hidden /> : <RotateCcw size={14} aria-hidden className="text-muted" />}
            {p.name} <span className={p.state === 'juste' ? 'sr-only' : 'font-normal text-muted'}>{states[p.state]}</span>
          </li>
        ))}
      </ul>
      {kept.length > 0 && <p className="mt-2 text-sm text-muted">Gardé de ton envoi d’avant : {nameParts(parts.filter((p) => kept.includes(p.name)))}.</p>}
    </>
  )
}

export function ReportCard({ question }: { question: ChatMessage }) {
  const { ws, now, today } = useWorkspace()
  const [open, setOpen] = useState<'corriger' | 'renvoyer' | 'noter' | null>(null)
  const close = () => setOpen(null)
  const { report, answer } = question
  const { pathname, search } = useLocation()
  // Explication d'un corrigé : il n'y a pas de fiche à remplir.
  if (question.variantFor) return null
  if (isFiling(question, now)) return <p role="status" className="mt-3 rounded-2xl bg-sunken p-3.5 text-[15px]">Claude remplit ta fiche…</p>
  const exercise = ws.exercises.find((e) => e.id === (report ?? answer)?.exerciseId)
  if (!exercise || (!report && !answer)) return null
  if (!report) {
    return (
      <div className="mt-3 rounded-2xl bg-sunken p-3.5">
        <p className="text-[15px]">Claude n’a pas rempli la fiche.</p>
        <Button className="mt-2 w-full bg-surface" onClick={() => setOpen('renvoyer')}>Renvoyer ma réponse</Button>
        <Button variant="ghost" className="w-full" onClick={() => setOpen('noter')}>Remplir moi-même</Button>
        {open === 'renvoyer' && <AnswerSheet exercise={exercise} minutes={answer!.minutes} onClose={close} />}
        {open === 'noter' && <ExerciseSheet exercise={exercise} minutes={answer!.minutes} onClose={close} />}
      </div>
    )
  }
  const attempt = ws.attempts.find((a) => a.id === report.attemptId)
  const removed = report.attemptId !== undefined && !attempt
  if (attempt && ws.attempts.some((a) => a.id === report.next)) {
    return <p className="mt-3 rounded-2xl bg-sunken p-3.5 text-[15px] text-muted">Fiche complétée par ton envoi suivant, plus bas.</p>
  }
  return (
    <section aria-label="Fiche de l’exercice" className="mt-3 rounded-2xl bg-sunken p-3.5">
      <p className="text-sm font-semibold text-accent">{removed ? 'Fiche retirée' : 'Fiche remplie par Claude'}</p>
      <p className="mt-0.5 leading-snug font-semibold break-words">{exercise.title}</p>
      {!removed && (
        <>
          <Meta items={[attemptResultLabels[report.result], attempt && autonomyLabels[attempt.autonomy], attempt?.minutes && formatMinutes(attempt.minutes), report.writing && `Rédaction ${writingLabels[report.writing].toLowerCase()}`]} />
          <Parts parts={partsOf(report)} kept={report.kept ?? []} />
          {report.result !== 'reussi' && exercise.solution && !exercise.final && (
            <details className="mt-1 text-[15px]">
              <summary className="flex min-h-11 items-center font-medium text-accent">Voir le corrigé de l’exercice</summary>
              <MathText text={exercise.solution} className="rounded-xl bg-surface px-3 py-2.5" />
              <VariantButton exercise={exercise} back={pathname + search} className="mt-2 bg-surface" />
            </details>
          )}
          {report.cause && (
            <dl className="mt-3 space-y-3 text-[15px] leading-snug">
              <div>
                <dt className="text-sm font-medium text-muted">Ce qui n’a pas marché ({errorCategoryLabels[report.cause].toLowerCase()})</dt>
                <dd className="mt-0.5"><MathText text={report.mistake} /></dd>
              </div>
              {report.correction && (
                <details>
                  {/* Masqué : il peut d'abord chercher seul, avec l'indice donné au-dessus. */}
                  <summary className="flex min-h-11 items-center font-medium text-accent">Voir ce qu’il fallait faire</summary>
                  <MathText text={report.correction} />
                </details>
              )}
            </dl>
          )}
        </>
      )}
      {!report.attemptId ? (
        <div className="mt-3">
          <p className="mb-2 text-[15px] font-medium">Tu l’as fait comment ?</p>
          <div className="grid grid-cols-3 gap-2">
            {[...autonomyLevels].reverse().map((level) => <Button key={level} className="bg-surface px-1 text-[15px]" onClick={() => void saveReport(question.id, level)}>{autonomyLabels[level]}</Button>)}
          </div>
          <p className="mt-2 text-sm text-muted">La fiche est enregistrée dès que tu réponds.</p>
        </div>
      ) : (
        <>
          {(removed || report.result !== 'reussi') && <Button variant="primary" className="mt-3 w-full" onClick={() => setOpen('renvoyer')}>{!removed && rightParts(report).length > 0 ? 'Envoyer la suite' : 'Envoyer une nouvelle version'}</Button>}
          {attempt && (
            <div className="mt-1 flex gap-2">
              <Button variant="ghost" className="grow whitespace-nowrap px-1" onClick={() => setOpen('corriger')}>Corriger la fiche</Button>
              <ConfirmButton quiet className="grow whitespace-nowrap px-1" label="Retirer" confirmLabel="Retirer l’essai ?" onConfirm={() => void discardExercise(attempt, today)} />
            </div>
          )}
        </>
      )}
      {open === 'renvoyer' && <AnswerSheet exercise={exercise} retry onClose={close} />}
      {open === 'corriger' && attempt && <CorrectSheet messageId={question.id} report={report} attempt={attempt} exercise={exercise} onClose={close} />}
    </section>
  )
}

function CorrectSheet({ messageId, report, attempt, exercise, onClose }: { messageId: string; report: NonNullable<ChatMessage['report']>; attempt: Attempt; exercise: Exercise; onClose: () => void }) {
  const { ws } = useWorkspace()
  const error = ws.errors.find((e) => e.id === attempt.errorId)
  const { draft, set } = useDraft<ExerciseReport>({
    result: attempt.result, autonomy: attempt.autonomy, writing: attempt.writing, minutes: attempt.minutes, cause: attempt.cause,
    mistake: error?.description ?? report.mistake, correction: error?.correction ?? report.correction, errorSkillIds: error?.skillIds ?? exercise.skillIds,
  })
  return (
    <FormSheet title="Corriger la fiche" onClose={onClose} onSubmit={() => correctReport(messageId, attempt, draft)}>
      <h3 className="text-xl font-bold break-words">{exercise.title}</h3>
      <ReportFields draft={draft} set={set} skills={ws.skills.filter((s) => exercise.skillIds.includes(s.id))} />
    </FormSheet>
  )
}
