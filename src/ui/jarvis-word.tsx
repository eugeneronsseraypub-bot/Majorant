/** Jarvis donne des nouvelles et en demande : le point du jour, sa question, et ce qu'il sait de l'étudiant. */
import { CalendarClock, CheckCircle2, Flag } from 'lucide-react'
import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMascotPrefs } from '../data/jarvis-store'
import { tellJarvis } from '../data/repositories'
import { noteSignal } from '../data/signals'
import { bindPunctuation, formatLongDate, type ISODate } from '../domain/dates'
import { dayForms, stopReasons, type DayForm, type Signal, type StopReason } from '../domain/schema'
import { aboutOf, answered, forgotten, formLabels, formReplies, nextQuestion, questions, type FactId, type Question, type QuestionId } from '../pedagogy/acquaintance'
import { reasonLabels, reasonReplies, stopToExplain } from '../planning/habits'
import type { DailyWord } from '../planning/welcome'
import { DateField } from './components/fields'
import { Button, Card, ConfirmButton, FoldedSection, List } from './components/primitives'
import { useWorkspace } from './workspace'

const Fact = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => (
  <li className="flex gap-2.5">
    <span aria-hidden className="mt-0.5 shrink-0 text-accent">{icon}</span>
    <span className="min-w-0 break-words">{children}</span>
  </li>
)

/** Ce qui est fait, pour quand, et à quoi ça sert. La mission elle-même est juste en dessous. */
export function DailyPoint({ word }: { word: DailyWord }) {
  return (
    <section aria-label="Où tu en es" className="mb-3 rounded-2xl bg-surface px-3.5 py-2.5">
      <ul className="space-y-1 text-[15px] leading-snug">
        <Fact icon={<CheckCircle2 size={18} />}>{bindPunctuation(word.recap)}</Fact>
        <Fact icon={<CalendarClock size={18} />}>
          {word.when ? bindPunctuation(word.when) : <>Je ne connais aucune date d’épreuve. <Link to="/travail/echeances" className="font-semibold text-accent underline-offset-2 hover:underline">Ajoute la prochaine</Link></>}
        </Fact>
        {word.why && <Fact icon={<Flag size={18} />}>{bindPunctuation(word.why)}</Fact>}
      </ul>
    </section>
  )
}

const replyTo = ({ id, reply }: Question, text: string) =>
  reply ? reply
  : id === 'prenom' ? `Enchanté, ${text}. Moi, c’est Jarvis, et je suis là toute l’année.`
  : id === 'forme' ? formReplies[text as DayForm]
  : id === 'but' ? 'Merci. Je ne vais pas te le réciter : je vais m’en servir.'
  : id === 'vacances' ? 'Noté. Je passerai te voir en journée, sans envahir tes vacances.'
  : 'Merci de me l’avoir raconté. J’en tiendrai compte.'

/** Plus que toutes les questions réunies : à la demande, rien n'est limité. */
const NO_LIMIT = 99

/**
 * Une seule question à la fois. Y répondre ou la passer, sans insistance ; en redemander une est possible.
 * `onDemand` : rien n'est posé tant que l'étudiant ne le demande pas.
 */
export function QuestionCard({ onDemand = false }: { onDemand?: boolean }) {
  const { ws, today } = useWorkspace()
  const { learn } = useMascotPrefs()
  const [more, setMore] = useState(0)
  const [open, setOpen] = useState(!onDemand)
  /** Après « On y retourne ? », la place est au travail : aucune question n'enchaîne d'elle-même. */
  const [quiet, setQuiet] = useState(false)
  const stop = learn === false || onDemand ? null : stopToExplain(ws, today)
  const question = stop || quiet ? null : nextQuestion(ws, today, onDemand ? NO_LIMIT : more)
  const [reply, setReply] = useState<string | null>(null)
  // Tant que sa question du jour attend en haut de l'écran, inutile d'en demander une autre.
  const waiting = nextQuestion(ws, today) !== null || (learn !== false && stopToExplain(ws, today) !== null)
  if (!open) return question && !waiting && <Button className="mb-3 w-full" onClick={() => setOpen(true)}>Pose-moi une question</Button>
  const answer = (asked: Question, text: string) => {
    void tellJarvis((about) => answered(about, asked.id, text, today, asked.own ? asked.text : undefined))
    setReply(text ? replyTo(asked, text) : null)
  }
  const another = !question && !stop && nextQuestion(ws, today, more + 1) !== null
  if (!question && !stop && !reply) return null
  return (
    <section aria-label="Jarvis te demande" className="mb-5 rounded-2xl bg-surface p-4">
      {reply && <p aria-live="polite" className={`text-[15px] leading-snug font-medium ${question || stop ? 'mb-3 border-b border-line pb-3' : ''}`}>{bindPunctuation(reply)}</p>}
      {stop && <StopForm stop={stop} onReply={(said) => { setReply(said); setQuiet(said !== null) }} />}
      {question && <QuestionForm key={question.id} question={question} onAnswer={(text) => answer(question, text)} />}
      {another && <Button className="mt-3" onClick={() => { setReply(null); setQuiet(false); if (!quiet) setMore(more + 1) }}>{quiet ? 'Une question' : 'Une autre question'}</Button>}
      {onDemand && <Button variant="ghost" className="mt-1 w-full" onClick={() => { setOpen(false); setReply(null) }}>C’est bon pour aujourd’hui</Button>}
    </section>
  )
}

/** Pourquoi il s'est arrêté avant l'objectif : un seul appui, et rien d'obligatoire. */
function StopForm({ stop, onReply }: { stop: Signal; onReply: (reply: string | null) => void }) {
  const { today } = useWorkspace()
  const label = useId()
  const say = (reason: StopReason | null) => {
    noteSignal({ kind: 'raison', reason })
    onReply(reason && reasonReplies[reason])
  }
  return (
    <div>
      <p id={label} className="text-[16px] leading-snug font-semibold">{stop.date === today ? 'Tu as arrêté avant l’objectif. C’était quoi, en vrai ?' : 'Hier, tu as arrêté avant l’objectif. C’était quoi, en vrai ?'}</p>
      <p className="mt-0.5 text-sm text-muted">À force, je saurai intervenir avant.</p>
      <div role="group" aria-labelledby={label} className="mt-3 grid grid-cols-2 gap-2">
        {stopReasons.map((reason) => <Button key={reason} className="px-2" onClick={() => say(reason)}>{reasonLabels[reason]}</Button>)}
      </div>
      <Button variant="ghost" className="mt-1 w-full" onClick={() => say(null)}>Je ne dis pas</Button>
    </div>
  )
}

function QuestionForm({ question, onAnswer }: { question: Question; onAnswer: (text: string) => void }) {
  const { today } = useWorkspace()
  const [text, setText] = useState('')
  const label = useId()
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (text.trim()) onAnswer(text.trim())
  }
  return (
    <form onSubmit={submit}>
      <p id={label} className="text-[16px] leading-snug font-semibold">{question.text}</p>
      <p className="mt-0.5 text-sm text-muted">{question.use}</p>
      {question.id === 'forme' ? (
        <div role="group" aria-labelledby={label} className="mt-3 grid grid-cols-2 gap-2">
          {dayForms.map((form) => <Button key={form} onClick={() => onAnswer(form)}>{formLabels[form]}</Button>)}
        </div>
      ) : (
        <>
          <div className="mt-3">
            {question.id === 'vacances' ? (
              <DateField label="Dernier jour de vacances" value={text || null} onChange={(value) => setText(value && value >= today ? value : '')} />
            ) : (
              <input className="input" aria-labelledby={label} placeholder={question.placeholder} maxLength={question.id === 'prenom' ? 40 : 300} autoComplete={question.id === 'prenom' ? 'given-name' : 'off'} value={text} onChange={(event) => setText(event.target.value)} />
            )}
          </div>
          <div className="mt-2 flex gap-2">
            <Button type="submit" variant="primary" className="flex-1" disabled={!text.trim()}>Répondre</Button>
            <Button onClick={() => onAnswer('')}>{question.id === 'vacances' ? 'Pas en vacances' : 'Plus tard'}</Button>
          </div>
        </>
      )}
    </form>
  )
}

/** Tout ce que l'étudiant a raconté : visible, modifiable et effaçable. */
export function AboutList() {
  const { ws, today } = useWorkspace()
  const about = aboutOf(ws)
  const [editing, setEditing] = useState<string | null>(null)
  const entries: { id: string; label: string; text: string; date: ISODate | null; question?: string }[] = [
    ...(about.name ? [{ id: 'prenom' as const, label: questions.prenom.label, text: about.name, date: null }] : []),
    ...(about.holidayUntil && about.holidayUntil >= today ? [{ id: 'vacances' as const, label: 'En vacances jusqu’au', text: formatLongDate(about.holidayUntil).toLowerCase(), date: null }] : []),
    ...about.facts.map((f) => ({ id: f.id, label: f.question ?? questions[f.id as FactId]?.label ?? 'Ce que tu as dit', text: f.text, date: f.date, question: f.question })),
  ]
  const questionOf = (id: string): Question | undefined => {
    const text = entries.find((e) => e.id === id)?.question
    return text ? { id, text, own: true, use: 'Ta réponse actuelle sera remplacée.', placeholder: '', label: text } : questions[id as QuestionId]
  }
  const missing = (Object.keys(questions) as QuestionId[]).filter((id) => id !== 'forme' && id !== 'vacances' && !entries.some((e) => e.id === id))
  const save = (question: Question, text: string) => {
    if (text) void tellJarvis((current) => answered(current, question.id, text, today, question.own ? question.text : undefined))
    setEditing(null)
  }
  const edited = editing ? questionOf(editing) : undefined
  return (
    <FoldedSection title={`Ce que tu lui as raconté${entries.length > 0 ? ` (${entries.length})` : ''}`}>
      {entries.length > 0 && (
        <List>
          {entries.map((e) => (
            <li key={e.id} className="px-4 py-3">
              {editing === e.id && edited ? <QuestionForm question={edited} onAnswer={(text) => save(edited, text)} /> : (
                <>
                  <p className="text-sm font-semibold text-muted">{e.label}</p>
                  <p className="text-[15px] break-words">{e.text}</p>
                  <div className="mt-2 flex gap-2">
                    <Button onClick={() => setEditing(e.id)}>Modifier</Button>
                    <ConfirmButton label="Oublier" confirmLabel="Effacer ?" onConfirm={() => void tellJarvis((current) => forgotten(current, e.id, today))} />
                  </div>
                </>
              )}
            </li>
          ))}
        </List>
      )}
      {edited && missing.some((id) => id === editing) && <Card className="mt-3"><QuestionForm key={editing} question={edited} onAnswer={(text) => save(edited, text)} /></Card>}
      {missing.length > 0 && !missing.some((id) => id === editing) && (
        <>
          <p className="mt-3 px-1 text-[15px] text-muted">Tu peux aussi lui parler de :</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {missing.map((id) => <Button key={id} onClick={() => setEditing(id)}>{questions[id].label}</Button>)}
          </div>
        </>
      )}
      <p className="mt-3 px-1 text-sm text-muted">Ces réponses sont dans tes sauvegardes. Si ton relais est connecté, Claude les lit pour te parler juste. Jarvis ne te les récite pas, et elles ne s’affichent jamais dans une notification.</p>
    </FoldedSection>
  )
}
