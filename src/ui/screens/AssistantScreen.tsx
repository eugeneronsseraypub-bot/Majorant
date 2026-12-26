import { ArrowUp, AudioLines, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { canRecord, openAudio } from '../../audio/recorder'
import { canSpeak, say, unlockSpeech } from '../../audio/speech'
import { ANSWER_PREFIX, useChat, useRelayLink, useSentAnswer, useThreads, useUnreadThreads, type ChatMessage, type ChatThread } from '../../data/relay-db'
import { formatShortDate, toISODate } from '../../domain/dates'
import type { Exercise } from '../../domain/schema'
import { exerciseState } from '../../pedagogy/picked'
import { proposedIn } from '../../planning/day-list'
import { clearChat, deliver, isWaiting, markChatRead, needsRetry, receiveAnswers, sendQuestion, type NewQuestion } from '../../relay/chat-service'
import { speakable } from '../../relay/math-text'
import { describeThread, GENERAL, JARVIS, threadPath } from '../../relay/threads'
import { AnswerSheet } from '../answer-sheet'
import { MathText } from '../components/MathText'
import { Button, ButtonLink, ConfirmButton, Empty, FoldedSection, List, Meta, Notice, Page, RowChevron } from '../components/primitives'
import { splitMood } from '../../pedagogy/mascot'
import { Mascot } from '../components/Mascot'
import { DictationBar, DictationError, joinText, MicButton, useDictation } from '../dictation'
import { JarvisHeader, MemoryList, QuickQuestions } from '../jarvis'
import { PortraitSection } from '../jarvis-portrait'
import { AboutList, QuestionCard } from '../jarvis-word'
import { PhotoButton, PhotoThumbs, usePhotos } from '../photo-input'
import { ExerciseSheet } from '../practice-sheets'
import { ReportCard } from '../report-card'
import { VoiceCall } from '../voice-call'
import { useWorkspace } from '../workspace'

const POLL_MS = 5_000

/** Conversation générale, ou celle d'une chose à faire si l'adresse en désigne une. */
export function AssistantScreen() {
  const { thread = GENERAL } = useParams()
  return <Conversation key={thread} thread={thread} />
}

/** Onglet Jarvis : ce qu'il conseille maintenant, la conversation générale, ce qu'il sait de toi. */
export function JarvisScreen() {
  return <Conversation thread={JARVIS} jarvis />
}

function Conversation({ thread, jarvis = false }: { thread: string; jarvis?: boolean }) {
  const { ws, today } = useWorkspace()
  const link = useRelayLink()
  const threads = useThreads()
  const messages = useChat(thread)
  const topic = useMemo(() => (thread ? describeThread(ws, thread, today) : null), [ws, thread, today])
  const title = topic?.title ?? threads.find((t) => t.id === thread)?.title ?? 'Discussion'
  const waiting = messages?.some(isWaiting) ?? false
  const unread = messages?.some((m) => m.unread) ?? false
  const end = useRef<HTMLDivElement>(null)
  const count = messages?.length ?? 0

  useEffect(() => {
    if (!waiting) return
    const poll = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) void receiveAnswers().catch(() => undefined)
    }
    const timer = setInterval(poll, POLL_MS)
    return () => clearInterval(timer)
  }, [waiting])
  useEffect(() => {
    if (unread) void markChatRead(thread)
  }, [unread, thread])
  // Dans l'onglet Jarvis, la mascotte reste en haut à l'ouverture ; une nouvelle réponse fait défiler.
  const opened = useRef(count)
  useEffect(() => {
    if (count > 0 && !(jarvis && count === opened.current)) end.current?.scrollIntoView?.({ block: 'end' })
  }, [count, jarvis])

  if (link === undefined || !messages) return null
  return (
    <Page title={jarvis ? 'Jarvis' : thread ? title : 'Demander à Claude'} eyebrow={jarvis ? 'Ton coach de prépa' : thread && 'Discussion avec Claude'} action={jarvis && <Link to="/personnalisation" aria-label="Personnaliser Jarvis" className="grid size-11 shrink-0 place-items-center rounded-full bg-sunken"><SlidersHorizontal size={20} aria-hidden /></Link>} back={jarvis ? undefined : { to: '/', label: 'Aujourd’hui' }}>
      {jarvis && <JarvisHeader />}
      {!thread && <ThreadList threads={threads} />}
      {messages.length === 0 && link && (
        <p className="mb-5 text-[15px] text-muted">
          {jarvis ? 'Organisation, motivation, ce qui te bloque : écris-lui, ou parle-lui.' : thread ? 'Cette discussion ne concerne que ce travail.' : 'Pose une question ou photographie ta réponse à un exercice.'} Claude répond ici, en une minute environ. Il peut se tromper{jarvis ? '.' : ', surtout sur une photo : vérifie avec ton cours.'}
        </p>
      )}
      {topic && link && !jarvis && (
        <details className="mb-5">
          <summary className="flex min-h-11 items-center text-[15px] font-medium text-accent">Ce que Claude reçoit avec ta question</summary>
          <MathText text={topic.context} className="rounded-xl bg-surface px-3 py-2.5 text-[15px]" />
        </details>
      )}
      <ol className="mb-5 space-y-3 empty:hidden" aria-label="Conversation">
        {messages.map((m) => (
          <Bubble key={m.id} message={m} question={m.author === 'claude' ? messages.find((q) => ANSWER_PREFIX + q.id === m.id) : undefined} />
        ))}
      </ol>
      {jarvis && link && <QuickQuestions />}
      {link ? (
        <Composer thread={thread ? { id: thread, title, context: topic?.context ?? '' } : undefined} />
      ) : (
        <Empty title="Aucune IA n’est connectée" action={<ButtonLink to="/reglages" variant="primary">Ouvrir les réglages</ButtonLink>}>
          Connecte ton relais pour discuter avec Claude.
        </Empty>
      )}
      <div ref={end} />
      {jarvis && (
        <div className="mt-6">
          {link && (
            <Link to="/assistant" className="mb-1 inline-flex min-h-11 items-center px-1 text-[16px] font-medium text-accent">
              Poser une question sur un exercice
            </Link>
          )}
          <QuestionCard onDemand />
          <PortraitSection />
          <AboutList />
          {link && <MemoryList />}
        </div>
      )}
      {messages.length > 0 && <ConfirmButton quiet className="mt-4" label="Effacer la conversation" confirmLabel="Effacer de cet appareil ?" onConfirm={() => void clearChat(thread)} />}
    </Page>
  )
}

/** Discussions ouvertes depuis une tâche, une compétence ou un chapitre. */
function ThreadList({ threads }: { threads: ChatThread[] }) {
  const unread = new Set(useUnreadThreads().map((t) => t.thread))
  threads = threads.filter((t) => t.id !== JARVIS)
  if (threads.length === 0) return null
  return (
    <FoldedSection title={`Discussions par tâche (${threads.length})`}>
      <List>
        {threads.map((t) => (
          <li key={t.id}>
            <Link to={threadPath(t.id)} className="flex min-h-14 items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block leading-snug break-words">{t.title}</span>
                <Meta items={[unread.has(t.id) && 'Nouvelle réponse', formatShortDate(toISODate(new Date(t.updatedAt)))]} />
              </span>
              <RowChevron />
            </Link>
          </li>
        ))}
      </List>
    </FoldedSection>
  )
}

/** Exercices que cette réponse a mis dans la liste : ils s'ouvrent d'ici, et restent dans le chapitre. */
function ProposedExercises({ question }: { question: string }) {
  const { ws } = useWorkspace()
  return proposedIn(ws, question).map(({ exercise, waiting }) => <ProposedExercise key={exercise.id} exercise={exercise} waiting={waiting} />)
}

function ProposedExercise({ exercise, waiting }: { exercise: Exercise; waiting: boolean }) {
  const { ws, chapter } = useWorkspace()
  const [opened, setOpened] = useState<'exercice' | 'reponse' | null>(null)
  const sent = useSentAnswer(exercise.id)
  const pending = sent !== undefined && sent.status !== 'repondu'
  const close = () => setOpened(null)
  return (
    <div className="mt-3 rounded-2xl bg-sunken p-3.5">
      <p className="leading-snug font-semibold break-words">{exercise.title}</p>
      <Meta items={[pending ? 'Réponse envoyée' : waiting ? 'Dans ta liste du jour' : exerciseState(exercise, ws), chapter(exercise.chapterId)?.title]} />
      <Button variant={waiting && !sent ? 'primary' : 'secondary'} className={`mt-3 w-full ${waiting && !sent ? '' : 'bg-surface'}`} onClick={() => setOpened('exercice')}>Ouvrir l’exercice</Button>
      {!pending && <Button className="mt-2 w-full bg-surface" onClick={() => setOpened('reponse')}>{sent ? 'Envoyer une nouvelle version' : 'Envoyer ma réponse'}</Button>}
      {sent && <ButtonLink to={threadPath(sent.thread)} variant={pending ? 'secondary' : 'primary'} className={`mt-2 w-full ${pending ? 'bg-surface' : ''}`}>{pending ? 'Voir ma réponse' : 'Voir la correction'}</ButtonLink>}
      {opened === 'exercice' && <ExerciseSheet exercise={exercise} onClose={close} />}
      {opened === 'reponse' && <AnswerSheet exercise={exercise} retry={sent !== undefined} onClose={close} />}
    </div>
  )
}

function Bubble({ message, question }: { message: ChatMessage; /** À quoi Claude répond ici. */ question?: ChatMessage }) {
  const { now } = useWorkspace()
  const mine = message.author === 'moi'
  const retry = needsRetry(message, now)
  // Claude choisit l'humeur de Jarvis en tête de réponse ; elle s'affiche, elle ne se lit pas.
  const { mood, text } = mine ? { mood: null, text: message.text } : splitMood(message.text)
  const avatar = !mine && message.thread === JARVIS
  return (
    <li className={mine ? 'pl-8' : avatar ? 'flex items-end gap-2 pr-2' : 'pr-4'}>
      {avatar && <Mascot mood={mood ?? 'neutre'} size={36} animate={false} className="mb-1" />}
      <div className={`min-w-0 flex-1 rounded-3xl px-4 py-3 ${mine ? 'fill fill-block rounded-br-md' : 'rounded-bl-md bg-surface'}`}>
        <p className="sr-only">{mine ? 'Toi' : 'Claude'}</p>
        {message.subject && <p className="mb-1 text-sm font-semibold text-accent">{message.subject.title}</p>}
        {message.photos.length > 0 && !message.analysis && (
          <div className="mb-2 flex flex-wrap gap-2">
            {message.photos.map((photo, i) => (
              <img key={i} src={`data:image/jpeg;base64,${photo}`} alt={`Photo ${i + 1}`} className="h-32 rounded-lg object-cover" />
            ))}
          </div>
        )}
        {text && <MathText text={text} className="text-[16px] leading-relaxed" />}
        {message.proposal && (
          <ButtonLink to={`/proposition/${message.id}`} variant={message.added ? 'secondary' : 'primary'} className="mt-3 w-full">
            {message.added ? 'Déjà ajouté : revoir' : `Relire et ajouter (${message.proposal.skills.length + message.proposal.knowledge.length + message.proposal.exercises.length})`}
          </ButtonLink>
        )}
        {question && <ReportCard question={question} />}
        {!mine && <ProposedExercises question={message.id.slice(ANSWER_PREFIX.length)} />}
        {!mine && <ReadAloud text={text} />}
      </div>
      {mine && !retry && isWaiting(message) && <p role="status" className="mt-1 px-1 text-sm text-muted">{message.status === 'envoi' ? 'Envoi…' : message.analysis ? 'Claude lit tes pages. Compte quelques minutes, tu peux fermer l’application.' : message.answer ? 'Claude corrige et remplit la fiche. Une minute environ, tu peux fermer l’application.' : 'Claude réfléchit…'}</p>}
      {mine && retry && (
        <div className="mt-1 flex items-center justify-between gap-3 px-1">
          <p role="alert" className="text-sm text-danger">{message.error || 'Pas encore de réponse.'}</p>
          <button type="button" className="min-h-11 shrink-0 text-[15px] font-semibold text-accent" onClick={() => void deliver(message.id)}>Réessayer</button>
        </div>
      )}
    </li>
  )
}

/** Lecture par la voix du téléphone : rien n'est envoyé. */
function ReadAloud({ text }: { text: string }) {
  const [speaking, setSpeaking] = useState(false)
  const hush = useRef<(() => void) | null>(null)
  useEffect(() => () => hush.current?.(), [])
  if (!canSpeak()) return null
  const toggle = () => {
    hush.current?.()
    hush.current = null
    if (speaking) return setSpeaking(false)
    setSpeaking(true)
    const done = () => setSpeaking(false)
    hush.current = say(speakable(text), done, done)
  }
  return (
    <button type="button" className="-mb-2 min-h-11 text-[15px] font-semibold text-accent" onClick={toggle}>{speaking ? 'Arrêter' : 'Écouter'}</button>
  )
}

/** Un brouillon par conversation, gardé tant que l'application reste ouverte : on peut aller vérifier son cours avant d'envoyer. */
const drafts = new Map<string, { text: string; photos: string[] }>()

function Composer({ thread }: { thread?: NewQuestion['thread'] }) {
  const id = thread?.id ?? GENERAL
  const { state } = useLocation() as { state: { subject?: ChatMessage['subject'] } | null }
  const navigate = useNavigate()
  const subject = state?.subject ?? null
  const [text, setText] = useState(drafts.get(id)?.text ?? '')
  const { photos, busy, error, add, clear, remove, full } = usePhotos(drafts.get(id)?.photos)
  const dictation = useDictation((said) => setText((current) => joinText(current, said)))
  const [calling, setCalling] = useState(false)
  const empty = !text.trim() && photos.length === 0
  const speaking = dictation.state !== 'repos' && dictation.state !== 'echec'
  /** Comme dans l'application Claude : sans texte, le bouton d'envoi lance la conversation. */
  const talk = id === JARVIS && empty && !busy && canRecord() && canSpeak()
  useEffect(() => {
    drafts.set(id, { text, photos })
  }, [id, text, photos])
  const removeSubject = () => navigate(threadPath(id), { replace: true, state: null })

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        // L'envoi continue seul : son état s'affiche sous la question.
        void sendQuestion({ text, photos, subject, thread })
        setText('')
        clear()
        if (subject) removeSubject()
      }}
    >
      {subject && (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-accent-soft pl-3 text-[15px]">
          <p className="min-w-0 py-2 break-words">À propos de : <span className="font-semibold">{subject.title}</span></p>
          <button type="button" aria-label="Retirer l’exercice" className="grid size-11 shrink-0 place-items-center" onClick={removeSubject}><X size={18} aria-hidden /></button>
        </div>
      )}
      <PhotoThumbs photos={photos} onRemove={remove} />
      {error && <Notice tone="danger">{error}</Notice>}
      <DictationError dictation={dictation} />
      <DictationBar dictation={dictation} />
      {!speaking && <div className="flex items-end gap-1 rounded-[26px] border border-line bg-surface p-1.5 focus-within:outline-2 focus-within:outline-accent">
        {!full && <PhotoButton busy={busy} onFiles={(files) => void add(files)} />}
        <textarea
          aria-label={subject ? 'Ta réponse ou ta question' : 'Ta question'}
          placeholder={busy ? 'Photo en préparation…' : thread?.id === JARVIS ? 'Écris à Jarvis' : 'Écris ta question'}
          rows={1}
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="field-sizing-content max-h-40 min-h-11 min-w-0 flex-1 resize-none bg-transparent px-2 py-2.5 text-base leading-6 outline-none placeholder:text-muted"
        />
        <MicButton dictation={dictation} />
        {talk ? (
          <button type="button" aria-label="Parler avec Jarvis" className="grid size-11 shrink-0 place-items-center rounded-full fill active:opacity-80" onClick={() => {
            // Dans l'appui : l'iPhone n'accorde le micro et la voix qu'à ce moment-là.
            openAudio()
            unlockSpeech()
            setCalling(true)
          }}>
            <AudioLines size={22} aria-hidden />
          </button>
        ) : (
          <button type="submit" aria-label="Envoyer" disabled={busy || empty} className="grid size-11 shrink-0 place-items-center rounded-full fill active:opacity-80 disabled:[background:var(--sunken)] disabled:text-muted">
            <ArrowUp size={22} strokeWidth={2.4} aria-hidden />
          </button>
        )}
      </div>}
      <p className="px-1 text-sm text-muted">Ta question et tes photos passent par ton relais, puis par Claude. Évite d’y montrer ton nom.{canRecord() && ' Une dictée est transcrite par Cloudflare, qui n’en garde rien.'}</p>
      {calling && <VoiceCall onClose={() => setCalling(false)} />}
    </form>
  )
}
