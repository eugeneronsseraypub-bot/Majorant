import { Ellipsis } from 'lucide-react'
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { canSpeak, say } from '../../audio/speech'
import { rememberSide } from '../../data/chat-store'
import { ANSWER_PREFIX, useChat, useChatExcept, useRelayLink, useSentAnswer, useThreads, useUnreadThreads, type ChatMessage, type ChatThread } from '../../data/relay-db'
import { formatShortDate, toISODate } from '../../domain/dates'
import type { Exercise } from '../../domain/schema'
import { exerciseState } from '../../pedagogy/picked'
import { proposedIn } from '../../planning/day-list'
import { clearChat, clearWork, deliver, expectsReport, isWaiting, justCorrected, markChatRead, markWorkRead, needsRetry, USUAL_MS } from '../../relay/chat-service'
import { speakable } from '../../relay/math-text'
import { describeThread, GENERAL, JARVIS, JARVIS_CONTEXT, lastTopic, sideOf, threadPath, type ChatSide } from '../../relay/threads'
import { AnswerSheet } from '../answer-sheet'
import { Composer, ComposerNote } from '../chat-composer'
import type { ChatEntry } from '../chat-link'
import { MathText } from '../components/MathText'
import { Button, ButtonLink, ConfirmButton, Empty, List, Meta, Page, RowChevron, Section, SubNav } from '../components/primitives'
import { splitMood } from '../../pedagogy/mascot'
import { Mascot } from '../components/Mascot'
import { Sheet } from '../components/Sheet'
import { JarvisHeader, QuickQuestions } from '../jarvis'
import { QuestionCard } from '../jarvis-word'
import { NextUp } from '../next-up'
import { ExerciseSheet } from '../practice-sheets'
import { ReportCard } from '../report-card'
import { useWorkspace } from '../workspace'

/** Place des messages : même courte, la conversation pousse la saisie en bas de l'écran. */
const ROOM = 'min-h-[calc(100dvh-15.7rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))]'

/**
 * Va au dernier message et y reste le temps que les photos et les formules s'affichent.
 * Au premier geste de l'étudiant, il a la main. Rend de quoi tout arrêter.
 */
function stayAtEnd(): () => void {
  const go = () => void window.scrollTo(0, document.documentElement.scrollHeight)
  go()
  if (typeof ResizeObserver === 'undefined') return () => undefined
  const gestures = ['touchstart', 'pointerdown', 'wheel', 'keydown']
  const observer = new ResizeObserver(go)
  const stop = () => {
    observer.disconnect()
    gestures.forEach((name) => window.removeEventListener(name, stop))
  }
  observer.observe(document.body)
  gestures.forEach((name) => window.addEventListener(name, stop, { passive: true }))
  return stop
}

/**
 * Les deux côtés du chat, sous le pouce, juste au-dessus des onglets : on passe de l'un à l'autre sans remonter.
 * À placer en dernier dans la page : il reste ainsi à l'écran partout, et au même endroit des deux côtés.
 * `more` : le bouton « … » à côté. Tout ce qui ne sert pas à discuter est derrière lui, rien ne traîne sous la saisie.
 */
function ChatSides({ side, more }: { side: ChatSide; more: ReactNode }) {
  const unread = useUnreadThreads().map((t) => sideOf(t.thread))
  useEffect(() => rememberSide(side), [side])
  const link = (to: string, label: string, own: ChatSide) => ({ to, label, active: side === own, dot: side !== own && unread.includes(own) && 'Nouvelle réponse' })
  return (
    <div className="sticky bottom-[calc(54px+env(safe-area-inset-bottom))] z-5 -mx-4 -mb-[calc(58px-env(safe-area-inset-bottom))] flex items-center gap-2 bg-bg px-4 pb-2 md:bottom-0 md:-mb-12">
      <SubNav className="flex-1" links={[link('/jarvis', 'Jarvis', 'jarvis'), link('/assistant', 'Travail', 'travail')]} />
      {more}
    </div>
  )
}

const moreClass = 'grid size-11 shrink-0 place-items-center rounded-full text-muted active:opacity-80'

const NotConnected = () => (
  <Empty title="Aucune IA n’est connectée" action={<ButtonLink to="/reglages" variant="primary">Ouvrir les réglages</ButtonLink>}>
    Connecte ton relais pour discuter avec Claude.
  </Empty>
)

/** Messages dans l'ordre, puis l'exercice suivant dès que le dernier est corrigé. `topicOf` : ce qui s'écrit au-dessus d'un message quand le sujet change. */
function Messages({ messages, topicOf }: { messages: ChatMessage[]; topicOf?: (thread: string) => ReactNode }) {
  const { now } = useWorkspace()
  const corrected = justCorrected(messages, now)
  return (
    <>
      <ol className="mb-5 space-y-3 empty:hidden" aria-label="Conversation">
        {messages.map((m, i) => (
          <Fragment key={m.id}>
            {topicOf && m.thread !== messages[i - 1]?.thread && <li className="pt-2 text-center">{topicOf(m.thread)}</li>}
            <Bubble message={m} question={m.author === 'claude' ? messages.find((q) => ANSWER_PREFIX + q.id === m.id) : undefined} />
          </Fragment>
        ))}
      </ol>
      {corrected && <NextUp done={corrected.exerciseId} main={corrected.solved} />}
    </>
  )
}

/**
 * Tout le travail au même endroit : cours, exercices et corrections, dans l'ordre où l'étudiant en a parlé.
 * Quel que soit l'écran d'où il vient, il retrouve cette conversation. Seul le sujet de sa prochaine question
 * change. Chaque sujet garde son propre fil : Claude ne reçoit que les échanges qui le concernent.
 */
export function AssistantScreen() {
  const { ws, today } = useWorkspace()
  const { thread: asked } = useParams()
  const [params] = useSearchParams()
  const { from, subject = null, draft, free = false } = (useLocation().state ?? {}) as ChatEntry
  const navigate = useNavigate()
  const link = useRelayLink()
  const threads = useThreads()
  /** Un seul sujet à l'écran, choisi dans la liste. */
  const alone = asked !== undefined && params.has('seul')
  const everything = useChatExcept(JARVIS, !alone)
  const own = useChat(asked ?? GENERAL)
  const messages = alone ? own : everything
  const topicId = asked ?? (free || !messages ? GENERAL : lastTopic(messages, today))
  const topic = useMemo(() => (topicId ? describeThread(ws, topicId, today) : null), [ws, topicId, today])
  const titleOf = (id: string) => (id === topicId ? topic?.title : undefined) ?? threads.find((t) => t.id === id)?.title ?? 'Discussion'
  const unread = messages?.some((m) => m.unread) ?? false
  const count = messages?.length ?? 0
  const [options, setOptions] = useState(false)
  useEffect(() => {
    if (unread) void (alone ? markChatRead(asked) : markWorkRead())
  }, [unread, alone, asked])
  // Toujours ouvert sur le dernier message.
  useEffect(() => (count > 0 ? stayAtEnd() : undefined), [count, topicId])

  if (asked === JARVIS) return <Navigate to="/jarvis" replace />
  if (link === undefined || !messages) return null
  const go = (path: string, state: ChatEntry) => navigate(path, { replace: true, state: { ...(from && { from }), ...state } })
  return (
    <Page title="Travail" back={from ? { to: from, label: 'Retour' } : undefined}>
      <div className={ROOM}>
        {alone && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-xl bg-surface pl-3.5 text-[15px]">
            <p className="min-w-0 py-2 break-words">Seulement : <span className="font-semibold">{titleOf(asked)}</span></p>
            <Link to={threadPath(asked)} replace className="flex min-h-11 shrink-0 items-center px-3.5 font-semibold text-accent">Tout voir</Link>
          </div>
        )}
        {messages.length === 0 && link && (
          <p className="mb-5 text-[15px] text-muted">Un cours, un exercice ou une copie à corriger ? Claude peut se tromper : vérifie avec ton cours.</p>
        )}
        <Messages
          messages={messages}
          topicOf={alone ? undefined : (id) => (id
            ? <Link to={threadPath(id)} replace state={from && { from }} className="inline-flex min-h-11 max-w-full items-center px-2 text-sm font-medium text-muted"><span className="break-words">{titleOf(id)}</span></Link>
            : <span className="inline-flex min-h-8 items-center text-sm font-medium text-muted">Question libre</span>)}
        />
        {!link && <NotConnected />}
      </div>
      {link && from?.startsWith('/document/') && <p className="px-1 text-sm text-muted">Claude ne voit pas la page que tu lisais : joins une photo.</p>}
      {link && (
        <Composer
          thread={topicId ? { id: topicId, title: titleOf(topicId), context: topic?.context ?? '' } : undefined}
          subject={subject}
          draft={draft}
          onSent={() => subject && go(threadPath(topicId), {})}
        />
      )}
      <ChatSides side="travail" more={<button type="button" aria-label="Options de la conversation" className={moreClass} onClick={() => setOptions(true)}><Ellipsis size={22} aria-hidden /></button>} />
      {options && (
        <Sheet title="Conversation" onClose={() => setOptions(false)}>
          {topicId && link && <Button className="mb-5 w-full" onClick={() => { setOptions(false); go('/assistant', { free: true }) }}>Poser une question libre</Button>}
          <ThreadList threads={threads} onOpen={() => setOptions(false)} />
          {topic && link && (
            <details>
              <summary className="flex min-h-11 items-center px-1 text-[15px] font-medium text-accent">Ce que Claude reçoit avec ta question</summary>
              <MathText text={topic.context} className="mb-3 rounded-xl bg-sunken px-3 py-2.5 text-[15px]" />
            </details>
          )}
          <ComposerNote />
          {messages.length > 0 && (alone
            ? <ConfirmButton quiet className="mt-3 w-full" label="Effacer cette discussion" confirmLabel="Effacer de cet appareil ?" onConfirm={() => void clearChat(asked).then(() => { setOptions(false); return navigate('/assistant', { replace: true }) })} />
            : <ConfirmButton quiet className="mt-3 w-full" label="Effacer toutes les discussions" confirmLabel="Tout effacer de cet appareil ?" onConfirm={() => void clearWork().then(() => setOptions(false))} />)}
        </Sheet>
      )}
    </Page>
  )
}

/** Onglet Jarvis : ce qu'il conseille maintenant, puis la conversation. Ce qu'il sait de l'étudiant est dans Personnalisation. */
export function JarvisScreen() {
  const link = useRelayLink()
  const messages = useChat(JARVIS)
  const unread = messages?.some((m) => m.unread) ?? false
  const count = messages?.length
  /** Toujours ouvert en haut, sur Jarvis. Seul un message arrivé depuis fait descendre. */
  const shown = useRef<number | undefined>(undefined)
  useEffect(() => {
    const before = shown.current
    shown.current = count
    return before !== undefined && count !== undefined && count > before ? stayAtEnd() : undefined
  }, [count])
  useEffect(() => {
    if (unread) void markChatRead(JARVIS)
  }, [unread])

  if (link === undefined || !messages) return null
  return (
    <Page title="Jarvis">
      <div className={ROOM}>
        <JarvisHeader />
        {/* Ce qu'il veut savoir aujourd'hui : la forme, un arrêt à expliquer, puis ses questions. */}
        <QuestionCard />
        <Messages messages={messages} />
        {link ? <QuickQuestions /> : <NotConnected />}
      </div>
      {link && <Composer thread={{ id: JARVIS, title: 'Jarvis', context: JARVIS_CONTEXT }} />}
      <ChatSides side="jarvis" more={<Link to="/personnalisation" state={{ from: '/jarvis' }} aria-label="Personnaliser Jarvis" className={moreClass}><Ellipsis size={22} aria-hidden /></Link>} />
    </Page>
  )
}

/** Retrouver un sujet précis : ses échanges seuls, sans les autres. */
function ThreadList({ threads, onOpen }: { threads: ChatThread[]; onOpen: () => void }) {
  const unread = new Set(useUnreadThreads().map((t) => t.thread))
  threads = threads.filter((t) => t.id !== JARVIS)
  if (threads.length === 0) return null
  return (
    <Section title="Retrouver un sujet">
      <List>
        {threads.map((t) => (
          <li key={t.id}>
            <Link to={`${threadPath(t.id)}?seul`} onClick={onOpen} className="flex min-h-14 items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block leading-snug break-words">{t.title}</span>
                <Meta items={[unread.has(t.id) && 'Nouvelle réponse', formatShortDate(toISODate(new Date(t.updatedAt)))]} />
              </span>
              <RowChevron />
            </Link>
          </li>
        ))}
      </List>
    </Section>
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
      {mine && !retry && isWaiting(message) && <Waiting message={message} />}
      {mine && retry && (
        <div className="mt-1 flex items-center justify-between gap-3 px-1">
          <p role="alert" className="text-sm text-danger">{message.error || 'Pas encore de réponse.'}</p>
          <button type="button" className="min-h-11 shrink-0 text-[15px] font-semibold text-accent" onClick={() => void deliver(message.id)}>Réessayer</button>
        </div>
      )}
    </li>
  )
}

/** Ce que Claude est en train de faire. Jamais une invitation à partir : l'étudiant ne reviendrait pas. */
function Waiting({ message }: { message: ChatMessage }) {
  const [late, setLate] = useState(false)
  const since = Date.parse(message.sentAt ?? message.createdAt)
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), Math.max(0, since + USUAL_MS - Date.now()))
    return () => clearTimeout(timer)
  }, [since])
  const doing = message.status === 'envoi' ? 'Envoi…'
    : message.analysis ? 'Claude lit tes pages : quelques minutes. Avance sur un exercice pendant ce temps.'
    : !expectsReport(message) ? 'Claude réfléchit…'
    : late ? 'Claude corrige encore, c’est plus long que d’habitude.' : 'Claude corrige : moins de trente secondes.'
  return <p role="status" className="mt-1 px-1 text-sm text-muted">{doing}</p>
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
