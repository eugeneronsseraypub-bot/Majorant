/** Jarvis donne des nouvelles et en demande : le point du jour, sa question, et ce qu'il sait de l'étudiant. */
import { CalendarClock, CheckCircle2, Flag, Mountain } from 'lucide-react'
import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { tellJarvis } from '../data/repositories'
import { bindPunctuation, formatLongDate, type ISODate } from '../domain/dates'
import { dayForms, type DayForm } from '../domain/schema'
import { aboutOf, answered, forgotten, formLabels, formReplies, nextQuestion, questions, type FactId, type Question, type QuestionId } from '../pedagogy/acquaintance'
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

/** Ce qui est fait, pour quand, et dans quel but. La mission elle-même est juste en dessous. */
export function DailyPoint({ word, full = false }: { word: DailyWord; /** Avec le but à long terme. À l'accueil, la mission doit rester visible. */ full?: boolean }) {
  return (
    <section aria-label="Où tu en es" className="mb-3 rounded-2xl bg-surface px-3.5 py-2.5">
      <ul className="space-y-1 text-[15px] leading-snug">
        <Fact icon={<CheckCircle2 size={18} />}>{bindPunctuation(word.recap)}</Fact>
        <Fact icon={<CalendarClock size={18} />}>
          {word.when ? bindPunctuation(word.when) : <>Je ne connais aucune date d’épreuve. <Link to="/travail/echeances" className="font-semibold text-accent underline-offset-2 hover:underline">Ajoute la prochaine</Link></>}
        </Fact>
        {word.why && <Fact icon={<Flag size={18} />}>{bindPunctuation(word.why)}</Fact>}
        {full && word.goal && <Fact icon={<Mountain size={18} />}>{bindPunctuation(word.goal)}</Fact>}
      </ul>
    </section>
  )
}

const replyTo = (id: QuestionId, text: string) =>
  id === 'prenom' ? `Enchanté, ${text}. Moi, c’est Jarvis, et je suis là toute l’année.`
  : id === 'forme' ? formReplies[text as DayForm]
  : id === 'but' ? 'C’est noté. Je m’en souviendrai les soirs où ce sera long.'
  : id === 'vacances' ? 'Noté. Je passerai te voir en journée, sans envahir tes vacances.'
  : 'Merci de me l’avoir raconté. Je m’en souviendrai.'

/** Une seule question à la fois. Y répondre ou la passer, sans insistance. */
export function QuestionCard() {
  const { ws, today } = useWorkspace()
  const question = nextQuestion(ws, today)
  const [reply, setReply] = useState<string | null>(null)
  const answer = (id: QuestionId, text: string) => {
    void tellJarvis((about) => answered(about, id, text, today))
    setReply(text ? replyTo(id, text) : null)
  }
  if (!question && !reply) return null
  return (
    <section aria-label="Jarvis te demande" className="mb-5 rounded-2xl bg-surface p-4">
      {reply && <p aria-live="polite" className={`text-[15px] leading-snug font-medium ${question ? 'mb-3 border-b border-line pb-3' : ''}`}>{reply}</p>}
      {question && <QuestionForm key={question.id} question={question} onAnswer={(text) => answer(question.id, text)} />}
    </section>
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
  const [editing, setEditing] = useState<QuestionId | null>(null)
  const entries: { id: QuestionId; label: string; text: string; date: ISODate | null }[] = [
    ...(about.name ? [{ id: 'prenom' as const, label: questions.prenom.label, text: about.name, date: null }] : []),
    ...(about.holidayUntil && about.holidayUntil >= today ? [{ id: 'vacances' as const, label: 'En vacances jusqu’au', text: formatLongDate(about.holidayUntil).toLowerCase(), date: null }] : []),
    ...about.facts.filter((f) => f.id in questions).map((f) => ({ id: f.id as FactId, label: questions[f.id as FactId].label, text: f.text, date: f.date })),
  ]
  const missing = (Object.keys(questions) as QuestionId[]).filter((id) => id !== 'forme' && id !== 'vacances' && !entries.some((e) => e.id === id))
  const save = (id: QuestionId, text: string) => {
    if (text) void tellJarvis((current) => answered(current, id, text, today))
    setEditing(null)
  }
  return (
    <FoldedSection title={`Ce que tu lui as raconté${entries.length > 0 ? ` (${entries.length})` : ''}`}>
      {entries.length > 0 && (
        <List>
          {entries.map((e) => (
            <li key={e.id} className="px-4 py-3">
              {editing === e.id ? <QuestionForm question={questions[e.id]} onAnswer={(text) => save(e.id, text)} /> : (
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
      {editing && missing.includes(editing) && <Card className="mt-3"><QuestionForm key={editing} question={questions[editing]} onAnswer={(text) => save(editing, text)} /></Card>}
      {missing.length > 0 && !(editing && missing.includes(editing)) && (
        <>
          <p className="mt-3 px-1 text-[15px] text-muted">Tu peux aussi lui parler de :</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {missing.map((id) => <Button key={id} onClick={() => setEditing(id)}>{questions[id].label}</Button>)}
          </div>
        </>
      )}
      <p className="mt-3 px-1 text-sm text-muted">Ces réponses sont dans tes sauvegardes. Si ton relais est connecté, Claude les lit pour te répondre. Tes confidences ne s’affichent jamais dans une notification.</p>
    </FoldedSection>
  )
}
