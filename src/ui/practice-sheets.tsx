/** Feuilles de travail : restituer une connaissance, faire un exercice, consulter une compétence. */
import { ChevronRight, FileText, Target } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { pickExercise, unpickExercise } from '../data/commands'
import { startFocus } from '../data/focus-store'
import { useRelayLink } from '../data/relay-db'
import { formatMinutes, formatShortDate } from '../domain/dates'
import { attemptResultLabels, autonomyLabels, contentOrigin, errorCategoryLabels, knowledgeKindLabels, skillLevelLabels, stageLabels, writingLabels } from '../domain/labels'
import { attemptResults, type Attempt, type Exercise, type Knowledge, type Skill } from '../domain/schema'
import { isRecallable, isSlow, knowledgeState, knowledgeStateLabels, skillMastery } from '../pedagogy/mastery'
import { FINAL_METHOD, practiceMethod } from '../pedagogy/method'
import { isPicked, pickedReason } from '../pedagogy/picked'
import { chapterFocus, isHidden, servesOf } from '../pedagogy/priority'
import { recordExercise, recordRecall, removeAttempt, type ExerciseReport } from '../pedagogy/practice-service'
import { assessSkill } from '../pedagogy/review-service'
import { listedToday } from '../planning/day-list'
import { buildDayPlan } from '../planning/engine'
import { exerciseSubject } from '../relay/chat-service'
import { exerciseThread, threadPath } from '../relay/threads'
import { AnswerSheet, FoldedStatement } from './answer-sheet'
import { useDraft } from './components/fields'
import { VariantButton } from './correction'
import { MathText } from './components/MathText'
import { Figures } from './components/page-image'
import { Button, ButtonLink, ConfirmButton, Meta, Notice, Segmented } from './components/primitives'
import { FormSheet, Sheet } from './components/Sheet'
import { ReportFields } from './report-fields'
import { entryFrom } from './chat-link'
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

/** La même information en une petite ligne, quand la place manque. Un contenu généré y reste signalé. */
export function SourceNote({ item, className = '' }: { item: Pick<Knowledge, 'origin' | 'documentId' | 'page' | 'transcribed'>; className?: string }) {
  const { ws } = useWorkspace()
  const document = ws.documents.find((d) => d.id === item.documentId)
  if (item.origin !== 'genere' && !document) return null
  return (
    <p className={`text-[13px] text-muted ${className}`}>
      {contentOrigin(item)}
      {/* La zone à toucher déborde du texte, sans prendre de place. */}
      {document && <>. <Link to={`/document/${document.id}${item.page ? `?page=${item.page}` : ''}`} className="relative font-semibold text-accent before:absolute before:-inset-x-2 before:-inset-y-3">{item.page ? `Voir la page ${item.page}` : 'Voir le document'}</Link></>}
    </p>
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

export function ExerciseSheet({ exercise, minutes = null, helped = null, onEdit, onSaved, onSent, onClose }: {
  exercise: Exercise
  /** Durée mesurée par le minuteur, à confirmer. */
  minutes?: number | null
  /** Aide ouverte pendant l'exercice, un exemple ou le corrigé : « seul » n'est plus vrai. */
  helped?: Attempt['autonomy'] | null
  onEdit?: () => void
  onSaved?: () => void
  /** Réponse envoyée à Claude : reçoit l'adresse de la discussion. */
  onSent?: (path: string) => void
  onClose: () => void
}) {
  const { ws, today, chapter } = useWorkspace()
  const [showSolution, setShowSolution] = useState(false)
  const [answering, setAnswering] = useState(false)
  const link = useRelayLink()
  const connected = Boolean(link)
  const [filling, setManual] = useState(false)
  /** Sans relais, personne d'autre ne peut remplir la fiche. Indéfini : pas encore lu. */
  const manual = filling || link === null
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const [unsealed, setUnsealed] = useState(false)
  // Aucun résultat présélectionné : il faut se prononcer.
  const { draft, set } = useDraft<ExerciseReport>({ result: null, autonomy: helped, writing: null, minutes, cause: null, mistake: '', correction: '', errorSkillIds: exercise.skillIds })
  const skills = ws.skills.filter((s) => exercise.skillIds.includes(s.id))
  const history = ws.attempts.filter((a) => a.targetId === exercise.id)
  const save = async () => {
    const owner = chapter(exercise.chapterId)
    if (!owner) throw new Error('Le chapitre de cet exercice n’existe plus.')
    await recordExercise(exercise, owner, draft, today)
    onSaved?.()
  }
  if (!onSaved && !unsealed && isHidden(exercise, ws)) return <SealedSheet exercise={exercise} onOpen={() => setUnsealed(true)} onClose={onClose} />
  const serves = servesOf(exercise, ws.skills)
  if (answering) return <AnswerSheet exercise={exercise} minutes={minutes} helped={helped ?? (showSolution && !onSaved ? 'corrige' : null)} onSent={onSent} onClose={onClose} />
  return (
    <FormSheet title="Exercice" onClose={onClose} onSubmit={save} submitLabel={manual ? undefined : null} closeLabel={draft.result ? 'Annuler' : 'Fermer'}>
      <div>
        <h3 className="text-xl font-bold break-words">{exercise.title}</h3>
        <Meta items={[stageLabels[exercise.stage], exercise.targetMinutes && `${formatMinutes(exercise.targetMinutes)} visées`, contentOrigin(exercise)]} />
        {serves && <p className="mt-1.5 flex items-start gap-2 text-[15px] leading-snug"><Target size={17} aria-hidden className="mt-0.5 shrink-0 text-accent" />{serves}</p>}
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
      {onSaved ? <FoldedStatement exercise={exercise} /> : (
        <>
          {exercise.statement && <MathText text={exercise.statement} className="rounded-xl bg-bg px-3 py-2.5 text-[15px]" />}
          <Figures item={exercise} />
          <SourceLine item={exercise} />
        </>
      )}
      {connected && (
        <div>
          <Button variant={onSaved ? 'primary' : 'secondary'} className="w-full" onClick={() => setAnswering(true)}>Envoyer ma réponse</Button>
          <Button className="mt-3 w-full" onClick={() => {
            const path = threadPath(exerciseThread(exercise, chapter(exercise.chapterId)?.status === 'connu'))
            // La discussion peut être l'écran du dessous : la feuille se referme d'elle-même.
            onClose()
            navigate(path, { state: entryFrom(pathname + search, exerciseSubject(exercise)) })
          }}>Demander à Claude</Button>
        </div>
      )}
      {exercise.solution &&
        (showSolution ? (
          <div>
            <MathText text={exercise.solution} className="rounded-xl bg-accent-soft px-3 py-2.5 text-[15px]" />
            {!onSaved && <VariantButton exercise={exercise} back={pathname + search} className="mt-3" onStart={onClose} />}
          </div>
        ) : (
          <Button className="w-full" onClick={() => setShowSolution(true)}>Voir le corrigé</Button>
        ))}

      {manual ? <ReportFields draft={draft} set={set} skills={skills} /> : <Button variant="ghost" className="w-full" onClick={() => setManual(true)}>Remplir la fiche moi-même</Button>}
      {history.length > 0 && <AttemptHistory attempts={history} />}
      {onEdit && <Button variant="ghost" className="w-full" onClick={onEdit}>Modifier l’exercice</Button>}
    </FormSheet>
  )
}

/** Épreuve finale avant l'heure : rien du sujet ne se montre, mais l'étudiant garde la main. */
function SealedSheet({ exercise, onOpen, onClose }: { exercise: Exercise; onOpen: () => void; onClose: () => void }) {
  const { ws } = useWorkspace()
  const focus = chapterFocus(ws, exercise.chapterId)
  return (
    <Sheet title="Épreuve finale" onClose={onClose}>
      <div className="space-y-4">
        <h3 className="text-xl font-bold break-words">{exercise.title}</h3>
        <p>Un vrai sujet, à faire seul et au chrono. Il s’ouvre quand l’essentiel du chapitre est tenu{focus && ` : ${focus.held} méthode${focus.held > 1 ? 's' : ''} sur ${focus.essentials.length} pour l’instant`}.</p>
        <p className="text-[15px] text-muted">Il ne peut te tester qu’une fois : évite de le lire avant.</p>
        <ConfirmButton quiet className="w-full" label="L’ouvrir maintenant" confirmLabel="Il ne servira qu’une fois. Ouvrir ?" onConfirm={onOpen} />
      </div>
    </Sheet>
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
    startFocus({ key: `exercise:${exercise.id}`, title: exercise.title, method: exercise.final ? FINAL_METHOD : practiceMethod(exercise.stage), minutes: exercise.targetMinutes, back: pathname + search })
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
          {skill.cue && mastery.attempts.length > 0 && <MathText text={skill.cue} className="mt-3 border-l-2 border-accent pl-3 text-[15px] leading-snug" />}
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
          <p className="mt-1.5 text-sm text-muted">Seuls tes exercices font monter le niveau.</p>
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
