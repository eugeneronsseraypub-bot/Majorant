/** Feuilles de travail : restituer une connaissance, faire un exercice, consulter une compétence. */
import { ChevronRight, FileText } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { pickExercise, unpickExercise } from '../data/commands'
import { startFocus } from '../data/focus-store'
import { useRelayLink } from '../data/relay-db'
import { formatMinutes, formatShortDate } from '../domain/dates'
import { attemptResultLabels, autonomyLabels, contentOrigin, errorCategoryCriteria, errorCategoryLabels, knowledgeKindLabels, skillLevelLabels, stageLabels, writingLabels } from '../domain/labels'
import { attemptResults, autonomyLevels, errorCategories, writingLevels, type Attempt, type Exercise, type Knowledge, type Skill } from '../domain/schema'
import { isRecallable, isSlow, knowledgeState, knowledgeStateLabels, skillMastery } from '../pedagogy/mastery'
import { VERIFY_AFTER_DAYS } from '../pedagogy/error-cycle'
import { practiceMethod } from '../pedagogy/method'
import { isPicked, pickedReason } from '../pedagogy/picked'
import { needsAnalysis, recordExercise, recordRecall, removeAttempt, type ExerciseReport } from '../pedagogy/practice-service'
import { assessSkill } from '../pedagogy/review-service'
import { listedToday } from '../planning/day-list'
import { buildDayPlan } from '../planning/engine'
import { exerciseSubject } from '../relay/chat-service'
import { exerciseThread, threadPath } from '../relay/threads'
import { CheckList, NumberField, SelectField, TextArea, useDraft } from './components/fields'
import { MathText } from './components/MathText'
import { Figures } from './components/page-image'
import { Button, ButtonLink, ConfirmButton, Meta, Notice, Segmented } from './components/primitives'
import { FormSheet, Sheet } from './components/Sheet'
import { useWorkspace } from './workspace'

/** Origine et lien vers la page du PDF. Un contenu généré est toujours signalé. */
export function SourceLine({ item }: { item: Pick<Knowledge, 'origin' | 'documentId' | 'page' | 'transcribed'> }) {
  const { ws } = useWorkspace()
  const document = ws.documents.find((d) => d.id === item.documentId)
  return (
    <>
      {item.origin === 'genere' && (
        <Notice>
          {!item.transcribed ? 'Contenu généré : compare-le à ton cours avant de t’y fier.' : document ? 'Relevé par Claude dans ce document : compare avec la page.' : 'Relevé par Claude dans une photo de ton cours : compare avec l’original.'}
        </Notice>
      )}
      {document && (
        <Link
          to={`/document/${document.id}${item.page ? `?page=${item.page}` : ''}`}
          className="flex min-h-11 items-center gap-2 rounded-xl bg-sunken px-4 py-2 text-[15px] font-semibold"
        >
          <FileText size={18} aria-hidden className="shrink-0" />
          <span className="[overflow-wrap:anywhere]">{document.name}{item.page ? `, page ${item.page}` : ''}</span>
        </Link>
      )}
    </>
  )
}

const recallLabels: Record<Attempt['result'], string> = { echec: 'Pas su', partiel: 'Incomplet', reussi: 'Exact' }

export function RecallSheet({ item, onEdit, onClose }: { item: Knowledge; onEdit: () => void; onClose: () => void }) {
  return (
    <Sheet title={knowledgeKindLabels[item.kind]} onClose={onClose}>
      <RecallBody item={item} onDone={onClose} />
      <Button variant="ghost" className="mt-4 w-full" onClick={onEdit}>Modifier</Button>
    </Sheet>
  )
}

/** Restituer d'abord, comparer ensuite, puis se noter. */
export function RecallBody({ item, onDone }: { item: Knowledge; onDone?: () => void }) {
  const { ws, today } = useWorkspace()
  const recallable = isRecallable(item)
  const [revealed, setRevealed] = useState(!recallable)
  const history = ws.attempts.filter((a) => a.targetId === item.id)
  return (
      <div className="space-y-4">
        <div>
          <h3 className="text-xl font-bold break-words">{item.title}</h3>
          <Meta
            items={[
              knowledgeKindLabels[item.kind],
              recallable && knowledgeStateLabels[knowledgeState(item.id, ws.attempts)],
              contentOrigin(item),
              history.length > 0 && `Dernier essai : ${formatShortDate(history.at(-1)!.date)}`,
            ]}
          />
        </div>
        {!revealed ? (
          <>
            <p className="text-[15px] text-muted">
              {item.kind === 'demonstration' ? 'Écris la démonstration complète' : item.kind === 'methode' ? 'Écris les étapes de la méthode' : 'Écris l’énoncé exact, hypothèses comprises'}, sans support. Compare ensuite.
            </p>
            <Button variant="primary" className="w-full" onClick={() => setRevealed(true)}>Comparer</Button>
          </>
        ) : (
          <>
            {item.content ? (
              <MathText text={item.content} className="rounded-xl bg-accent-soft px-3 py-2.5 text-[15px]" />
            ) : (
              <p className="text-[15px] text-muted">Aucun contenu enregistré : compare avec ton cours.</p>
            )}
            <Figures item={item} />
            <SourceLine item={item} />
            {recallable && (
              <div>
                <p className="mb-2 text-sm font-medium text-muted">Une hypothèse oubliée compte comme incomplet.</p>
                <div className="grid grid-cols-3 gap-2">
                  {attemptResults.map((result) => (
                    <Button
                      key={result}
                      variant={result === 'reussi' ? 'primary' : 'secondary'}
                      className="px-1"
                      onClick={() => {
                        void recordRecall(item, result, today)
                        onDone?.()
                      }}
                    >
                      {recallLabels[result]}
                    </Button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
  )
}

function Choice<T extends string>({ label, values, labels, value, onChange }: { label: string; values: readonly T[]; labels: Record<T, string>; value: T | null; onChange: (value: T) => void }) {
  return (
    <div>
      <p className="mb-1 text-sm font-medium text-muted">{label}</p>
      <Segmented label={label} value={value} options={values.map((v) => ({ value: v, label: labels[v] }))} onChange={onChange} />
    </div>
  )
}

export function ExerciseSheet({ exercise, minutes = null, onEdit, onSaved, onClose }: {
  exercise: Exercise
  /** Durée mesurée par le minuteur, à confirmer. */
  minutes?: number | null
  onEdit?: () => void
  onSaved?: () => void
  onClose: () => void
}) {
  const { ws, today, chapter } = useWorkspace()
  const [showSolution, setShowSolution] = useState(false)
  const connected = Boolean(useRelayLink())
  const navigate = useNavigate()
  // Aucun résultat présélectionné : il faut se prononcer.
  const { draft, set } = useDraft<ExerciseReport>({ result: null, autonomy: null, writing: null, minutes, cause: null, mistake: '', correction: '', errorSkillIds: exercise.skillIds })
  const skills = ws.skills.filter((s) => exercise.skillIds.includes(s.id))
  const history = ws.attempts.filter((a) => a.targetId === exercise.id)
  const save = async () => {
    const owner = chapter(exercise.chapterId)
    if (!owner) throw new Error('Le chapitre de cet exercice n’existe plus.')
    await recordExercise(exercise, owner, draft, today)
    onSaved?.()
  }
  return (
    <FormSheet title="Exercice" onClose={onClose} onSubmit={save} closeLabel={draft.result ? 'Annuler' : 'Fermer'}>
      <div>
        <h3 className="text-xl font-bold break-words">{exercise.title}</h3>
        <Meta items={[stageLabels[exercise.stage], exercise.targetMinutes && `${formatMinutes(exercise.targetMinutes)} visées`, contentOrigin(exercise)]} />
      </div>
      {/* Ouvert depuis le minuteur, l'exercice est déjà commencé. */}
      {!onSaved && <ExerciseActions exercise={exercise} onClose={onClose} />}
      {skills.length > 0 ? (
        <ul className="text-[15px]">
          {skills.map((s) => (
            <li key={s.id}>{onSaved ? s.label : <Link to={`/seance/${s.id}`} onClick={onClose} className="flex min-h-11 items-center gap-1.5 text-accent"><span className="min-w-0 break-words">{s.label}</span><ChevronRight size={16} aria-hidden className="shrink-0" /></Link>}</li>
          ))}
        </ul>
      ) : (
        <Notice>Cet exercice n’est relié à aucune compétence : son résultat ne prouvera rien.</Notice>
      )}
      {exercise.statement && <MathText text={exercise.statement} className="rounded-xl bg-bg px-3 py-2.5 text-[15px]" />}
      <Figures item={exercise} />
      <SourceLine item={exercise} />
      {connected && <Button className="w-full" onClick={() => {
        // La discussion peut être l'écran du dessous : la feuille se referme d'elle-même.
        onClose()
        navigate(threadPath(exerciseThread(exercise, chapter(exercise.chapterId)?.status === 'connu')), { state: { subject: exerciseSubject(exercise) } })
      }}>Montrer ma réponse à Claude</Button>}
      {exercise.solution &&
        (showSolution ? (
          <MathText text={exercise.solution} className="rounded-xl bg-accent-soft px-3 py-2.5 text-[15px]" />
        ) : (
          <Button className="w-full" onClick={() => setShowSolution(true)}>Voir le corrigé</Button>
        ))}

      <Choice label="Résultat" values={attemptResults} labels={attemptResultLabels} value={draft.result} onChange={set('result')} />
      <Choice label="Autonomie" values={autonomyLevels} labels={autonomyLabels} value={draft.autonomy} onChange={set('autonomy')} />
      <Choice label="Rédaction, si elle a été relue" values={writingLevels} labels={writingLabels} value={draft.writing} onChange={(v) => set('writing')(v === draft.writing ? null : v)} />
      <NumberField label="Durée réelle (min)" value={draft.minutes} onChange={set('minutes')} />
      {needsAnalysis(draft) && (
        <fieldset className="space-y-4 border-t border-line pt-4">
          <legend className="sr-only">Analyse de l’erreur</legend>
          <div>
            <SelectField
              label="Cause principale"
              value={draft.cause ?? ''}
              labels={{ '': 'À choisir', ...errorCategoryLabels }}
              onChange={(cause) => set('cause')(cause === '' ? null : cause)}
            />
            {draft.cause ? <p className="mt-1 text-sm text-muted">{errorCategoryCriteria[draft.cause]}</p> : <CauseHelp onChoose={set('cause')} />}
          </div>
          {skills.length > 1 && <CheckList legend="Compétences en cause" options={skills} value={draft.errorSkillIds ?? []} onChange={set('errorSkillIds')} />}
          <TextArea label="Ce qui n’a pas marché" value={draft.mistake} onChange={set('mistake')} />
          <TextArea label="Ce qu’il fallait faire" value={draft.correction} onChange={set('correction')} hint={
              skills.length > 0
                ? `Noté dans le carnet. L’erreur sera corrigée après deux exercices différents réussis seul, à ${VERIFY_AFTER_DAYS} jours d’écart.`
                : 'Noté dans le carnet d’erreurs, à revoir demain.'
            }
          />
        </fieldset>
      )}
      {history.length > 0 && <AttemptHistory attempts={history} />}
      {onEdit && <Button variant="ghost" className="w-full" onClick={onEdit}>Modifier l’exercice</Button>}
    </FormSheet>
  )
}

/** Le commencer tout de suite, ou le garder pour plus tard dans la seule liste à faire. */
function ExerciseActions({ exercise, onClose }: { exercise: Exercise; onClose: () => void }) {
  const { ws, now } = useWorkspace()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const picked = isPicked(exercise, ws)
  const planned = useMemo(() => listedToday(buildDayPlan(ws, now)).has(exercise.id), [ws, now, exercise.id])
  const start = () => {
    startFocus({ key: `exercise:${exercise.id}`, title: exercise.title, method: practiceMethod(exercise.stage), minutes: exercise.targetMinutes, back: pathname + search })
    onClose()
    navigate('/focus')
  }
  return (
    <div>
      <div className="flex gap-2">
        <Button variant="primary" className="flex-1" onClick={start}>Commencer</Button>
        <Button className="flex-1 px-3" onClick={() => void (picked ? unpickExercise(exercise) : pickExercise(exercise))}>
          {picked ? 'Retirer de ma liste' : planned ? 'Faire en premier' : 'Ajouter à ma liste'}
        </Button>
      </div>
      {(picked || planned) && <p className="mt-1.5 text-sm text-muted" role="status">{picked ? `Dans ta liste. ${pickedReason(exercise)}.` : 'Déjà prévu dans ta liste d’aujourd’hui.'}</p>}
    </div>
  )
}

/** Choisir la cause par son critère plutôt que par son nom. */
function CauseHelp({ onChoose }: { onChoose: (cause: Attempt['cause']) => void }) {
  return (
    <details>
      <summary className="flex min-h-11 items-center text-[15px] font-medium text-accent">Comment trancher ?</summary>
      <ul className="divide-y divide-line rounded-xl bg-bg px-3">
        {errorCategories.map((category) => (
          <li key={category}>
            <button type="button" onClick={() => onChoose(category)} className="min-h-11 w-full py-2.5 text-left text-[15px] leading-snug">
              {errorCategoryCriteria[category]}
              <span className="block text-sm text-muted">{errorCategoryLabels[category]}</span>
            </button>
          </li>
        ))}
      </ul>
    </details>
  )
}

export function SkillSheet({ skill, onEdit, onClose }: { skill: Skill; onEdit: () => void; onClose: () => void }) {
  const { ws } = useWorkspace()
  const inSession = useLocation().pathname === `/seance/${skill.id}`
  const mastery = skillMastery(skill.id, ws.attempts)
  const causes = [...new Set(mastery.attempts.flatMap((a) => (a.cause ? [errorCategoryLabels[a.cause]] : [])))]
  const facts: [string, string][] = [
    ['Autonomie', mastery.autonomy === null ? 'Inconnue' : `${Math.round(mastery.autonomy * 100)} % des essais récents seul`],
    ['Rapidité', mastery.pace === null ? 'Non mesurée' : `${isSlow(mastery.pace) ? 'Trop lent' : 'Dans les temps'}, ${mastery.pace.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} fois la durée visée`],
    ['Rédaction', mastery.writing ? writingLabels[mastery.writing] : 'Jamais relue'],
    ['Erreurs', causes.length > 0 ? causes.join(', ') : 'Aucune relevée'],
  ]
  return (
    <Sheet title="Compétence" onClose={onClose}>
      <div className="space-y-5">
        <div>
          <h3 className="text-xl font-bold break-words">{skill.label}</h3>
          <p className="mt-1 text-[15px]">
            <span className="font-semibold">{skillLevelLabels[mastery.level]}</span>
            {mastery.missing && <span className="text-muted"> {mastery.missing}</span>}
          </p>
        </div>
        {!inSession && <ButtonLink to={`/seance/${skill.id}`} variant="primary" className="w-full">Séance guidée</ButtonLink>}
        <dl className="divide-y divide-line rounded-xl bg-bg px-3">
          {facts.map(([name, value]) => (
            <div key={name} className="flex min-h-11 items-center justify-between gap-4 py-2 text-[15px]">
              <dt className="text-muted">{name}</dt>
              <dd className="text-right">{value}</dd>
            </div>
          ))}
        </dl>
        {mastery.attempts.length > 0 && <AttemptHistory attempts={mastery.attempts} />}
        <div>
          <p className="mb-1 text-sm font-medium text-muted">Ton ressenti</p>
          <Segmented
            label="Ton ressenti"
            value={skill.level}
            options={skillLevelLabels.slice(1).map((label, i) => ({ value: i + 1, label }))}
            onChange={(level) => void assessSkill(skill.id, level === skill.level ? 0 : level)}
          />
          <p className="mt-1.5 text-sm text-muted">À titre indicatif : seuls tes exercices font monter le niveau.</p>
        </div>
        <Button variant="ghost" className="w-full" onClick={onEdit}>Modifier la compétence</Button>
      </div>
    </Sheet>
  )
}

/** Derniers essais, du plus récent au plus ancien. Une erreur de saisie peut être retirée. */
function AttemptHistory({ attempts }: { attempts: Attempt[] }) {
  const { today } = useWorkspace()
  return (
    <details className="group">
      <summary className="flex min-h-11 items-center text-[15px] font-medium text-accent">
        {attempts.length > 1 ? `Voir les ${attempts.length} essais` : 'Voir l’essai'}
      </summary>
      <ul className="divide-y divide-line rounded-xl bg-bg px-3">
        {[...attempts].reverse().map((a) => (
          <li key={a.id} className="flex items-center gap-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-[15px] leading-snug break-words">{a.label}</p>
              <Meta
                items={[
                  formatShortDate(a.date),
                  attemptResultLabels[a.result],
                  autonomyLabels[a.autonomy],
                  a.minutes && formatMinutes(a.minutes),
                  a.cause && errorCategoryLabels[a.cause],
                ]}
              />
            </div>
            <ConfirmButton label="Retirer" confirmLabel="Confirmer" className="shrink-0 px-3" onConfirm={() => void removeAttempt(a, today)} />
          </li>
        ))}
      </ul>
    </details>
  )
}
