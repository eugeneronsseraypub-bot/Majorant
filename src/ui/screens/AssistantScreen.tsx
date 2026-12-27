import { SlidersHorizontal } from 'lucide-react'
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { canSpeak, say } from '../../audio/speech'
import { rememberSide } from '../../data/chat-store'
import { ANSWER_PREFIX, useChat, useChatExcept, useRelayLink, useSentAnswer, useThreads, useUnreadThreads, type ChatMessage, type ChatThread } from '../../data/relay-db'
import { formatShortDate, toISODate } from '../../domain/dates'
import type { Exercise } from '../../domain/schema'
import { exerciseState } from '../../pedagogy/picked'
import { proposedIn } from '../../planning/day-list'
import { clearChat, clearWork, deliver, isWaiting, markChatRead, markWorkRead, needsRetry } from '../../relay/chat-service'
import { speakable } from '../../relay/math-text'
import { describeThread, GENERAL, JARVIS, JARVIS_CONTEXT, lastTopic, sideOf, threadPath, type ChatSide } from '../../relay/threads'
import { AnswerSheet } from '../answer-sheet'
import { Composer, ComposerNote } from '../chat-composer'
import type { ChatEntry } from '../chat-link'
import { MathText } from '../components/MathText'
import { Button, ButtonLink, ConfirmButton, Empty, FoldedSection, List, Meta, Page, RowChevron, SubNav } from '../components/primitives'
import { splitMood } from '../../pedagogy/mascot'
import { Mascot } from '../components/Mascot'
import { JarvisHeader, MemoryList, QuickQuestions } from '../jarvis'
import { PortraitSection } from '../jarvis-portrait'
import { AboutList, QuestionCard } from '../jarvis-word'
import { ExerciseSheet } from '../practice-sheets'
import { ReportCard } from '../report-card'
import { useWorkspace } from '../workspace'

/** Au-delà, l'onglet Jarvis s'ouvre en haut : son mot du moment, puis la conversation. */
const RECENT_MS = 30 * 60_000

/** Bas de la conversation : la saisie juste au-dessus du choix Jarvis ou Travail, le dernier message au-dessus d'elle. */
const END = 'scroll-mb-[calc(110px+env(safe-area-inset-bottom))]'

/** Place des messages : même courte, la conversation pousse la saisie en bas de l'écran. */
const ROOM = 'min-h-[calc(100dvh-17.25rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))]'

/**
 * Les deux côtés du chat, sous le pouce, juste au-dessus des onglets : on passe de l'un à l'autre sans remonter.
 * À placer en dernier dans la page : il reste ainsi à l'écran partout, et au même endroit des deux côtés.
 */
function ChatSides({ side }: { side: ChatSide }) {
  const unread = useUnreadThreads().map((t) => sideOf(t.thread))
  useEffect(() => rememberSide(side), [side])
  const link = (to: string, label: string, own: ChatSide) => ({ to, label, active: side === own, dot: side !== own && unread.includes(own) && 'Nouvelle réponse' })
  return (
    <div className="sticky bottom-[calc(54px+env(safe-area-inset-bottom))] z-5 -mx-4 -mb-[calc(58px-env(safe-area-inset-bottom))] bg-bg px-4 pb-2 md:bottom-0 md:-mb-12">
      <SubNav className="" links={[link('/jarvis', 'Jarvis', 'jarvis'), link('/assistant', 'Travail', 'travail')]} />
    </div>
  )
}

const NotConnected = () => (
  <Empty title="Aucune IA n’est connectée" action={<ButtonLink to="/reglages" variant="primary">Ouvrir les réglages</ButtonLink>}>
    Connecte ton relais pour discuter avec Claude.
  </Empty>
)

/** Messages dans l'ordre. `topicOf` : ce qui s'écrit au-dessus d'un message quand le sujet change. */
function Messages({ messages, topicOf }: { messages: ChatMessage[]; topicOf?: (thread: string) => ReactNode }) {
  return (
    <ol className="mb-5 space-y-3 empty:hidden" aria-label="Conversation">
      {messages.map((m, i) => (
        <Fragment key={m.id}>
          {topicOf && m.thread !== messages[i - 1]?.thread && <li className="pt-2 text-center">{topicOf(m.thread)}</li>}
          <Bubble message={m} question={m.author === 'claude' ? messages.find((q) => ANSWER_PREFIX + q.id === m.id) : undefined} />
        </Fragment>
      ))}
    </ol>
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
  const end = useRef<HTMLDivElement>(null)
  const count = messages?.length ?? 0
  useEffect(() => {
    if (unread) void (alone ? markChatRead(asked) : markWorkRead())
  }, [unread, alone, asked])
  useEffect(() => {
    if (count > 0) end.current?.scrollIntoView?.({ block: 'end' })
  }, [count, topicId])

  if (asked === JARVIS) return <Navigate to="/jarvis" replace />
  if (link === undefined || !messages) return null
  const go = (path: string, state: ChatEntry) => navigate(path, { replace: true, state: { ...(from && { from }), ...state } })
  return (
    <Page title="Travail" eyebrow="Tes questions à Claude" back={from ? { to: from, label: 'Retour' } : undefined}>
      <div className={ROOM}>
        {alone && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-xl bg-surface pl-3.5 text-[15px]">
            <p className="min-w-0 py-2 break-words">Seulement : <span className="font-semibold">{titleOf(asked)}</span></p>
            <Link to={threadPath(asked)} replace className="flex min-h-11 shrink-0 items-center px-3.5 font-semibold text-accent">Tout voir</Link>
          </div>
        )}
        {messages.length === 0 && link && (
          <p className="mb-5 text-[15px] text-muted">
            Un cours, un exercice, une copie à corriger : tout se demande ici, et tout s’y retrouve. Claude répond en quelques secondes. Il peut se tromper, surtout sur une photo : vérifie avec ton cours.
          </p>
        )}
        <Messages
          messages={messages}
          topicOf={alone ? undefined : (id) => (id
            ? <Link to={threadPath(id)} replace state={from && { from }} className="inline-flex min-h-11 max-w-full items-center px-2 text-sm font-medium text-muted"><span className="break-words">{titleOf(id)}</span></Link>
            : <span className="inline-flex min-h-8 items-center text-sm font-medium text-muted">Question libre</span>)}
        />
        {!link && <NotConnected />}
      </div>
      {link && (
        <Composer
          thread={topicId ? { id: topicId, title: titleOf(topicId), context: topic?.context ?? '' } : undefined}
          subject={subject}
          draft={draft}
          onFree={() => go('/assistant', { free: true })}
          onSent={() => subject && go(threadPath(topicId), {})}
        />
      )}
      <div ref={end} className={END} />
      {link && from?.startsWith('/document/') && <p className="mb-2 px-1 text-sm text-muted">Claude ne voit pas la page que tu lisais : envoie-lui une photo ou recopie le passage.</p>}
      {link && <ComposerNote />}
      {topic && link && (
        <details className="mt-1">
          <summary className="flex min-h-11 items-center px-1 text-[15px] font-medium text-accent">Ce que Claude reçoit avec ta question</summary>
          <MathText text={topic.context} className="rounded-xl bg-surface px-3 py-2.5 text-[15px]" />
        </details>
      )}
      <div className="mt-3"><ThreadList threads={threads} /></div>
      {messages.length > 0 && (alone
        ? <ConfirmButton quiet label="Effacer cette discussion" confirmLabel="Effacer de cet appareil ?" onConfirm={() => void clearChat(asked).then(() => navigate('/assistant', { replace: true }))} />
        : <ConfirmButton quiet label="Effacer toutes les discussions" confirmLabel="Tout effacer de cet appareil ?" onConfirm={() => void clearWork()} />)}
      <ChatSides side="travail" />
    </Page>
  )
}

/** Onglet Jarvis : ce qu'il conseille maintenant, la conversation avec lui, ce qu'il sait de toi. */
export function JarvisScreen() {
  const link = useRelayLink()
  const messages = useChat(JARVIS)
  const unread = messages?.some((m) => m.unread) ?? false
  const end = useRef<HTMLDivElement>(null)
  const count = messages?.length ?? 0
  const last = messages?.at(-1)?.createdAt
  /** La mascotte reste en haut à l'ouverture, sauf si la conversation est en cours ; une nouvelle réponse fait défiler. */
  const opened = useRef<number | null>(null)
  useEffect(() => {
    if (last === undefined) return
    const first = opened.current === null
    if (first) opened.current = count
    if (first ? Date.now() - Date.parse(last) < RECENT_MS : count !== opened.current) end.current?.scrollIntoView?.({ block: 'end' })
  }, [count, last])
  useEffect(() => {
    if (unread) void markChatRead(JARVIS)
  }, [unread])

  if (link === undefined || !messages) return null
  return (
    <Page title="Jarvis" eyebrow="Ton coach de prépa" action={<Link to="/personnalisation" aria-label="Personnaliser Jarvis" className="grid size-11 shrink-0 place-items-center rounded-full bg-sunken"><SlidersHorizontal size={20} aria-hidden /></Link>}>
      <div className={ROOM}>
        <JarvisHeader />
        {/* Ce qu'il veut savoir aujourd'hui : la forme, un arrêt à expliquer, puis ses questions. */}
        <QuestionCard />
        {messages.length === 0 && link && (
          <p className="mb-5 text-[15px] text-muted">Organisation, motivation, ce qui te bloque : écris-lui, ou parle-lui. Il répond ici, en quelques secondes. Il peut se tromper.</p>
        )}
        <Messages messages={messages} />
        {link ? <QuickQuestions /> : <NotConnected />}
      </div>
      {link && <Composer thread={{ id: JARVIS, title: 'Jarvis', context: JARVIS_CONTEXT }} />}
      <div ref={end} className={END} />
      {link && <ComposerNote />}
      <div className="mt-6">
        <QuestionCard onDemand />
        <PortraitSection />
        <AboutList />
        {link && <MemoryList />}
      </div>
      {messages.length > 0 && <ConfirmButton quiet className="mt-4" label="Effacer la conversation" confirmLabel="Effacer de cet appareil ?" onConfirm={() => void clearChat(JARVIS)} />}
      <ChatSides side="jarvis" />
    </Page>
  )
}

/** Retrouver un sujet précis : ses échanges seuls, sans les autres. */
function ThreadList({ threads }: { threads: ChatThread[] }) {
  const unread = new Set(useUnreadThreads().map((t) => t.thread))
  threads = threads.filter((t) => t.id !== JARVIS)
  if (threads.length === 0) return null
  return (
    <FoldedSection title={`Retrouver un sujet (${threads.length})`}>
      <List>
        {threads.map((t) => (
          <li key={t.id}>
            <Link to={`${threadPath(t.id)}?seul`} className="flex min-h-14 items-center gap-3 px-4 py-3">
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
      {mine && !retry && isWaiting(message) && <p role="status" className="mt-1 px-1 text-sm text-muted">{message.status === 'envoi' ? 'Envoi…' : message.analysis ? 'Claude lit tes pages. Compte quelques minutes, tu peux fermer l’application.' : message.answer ? 'Claude corrige. La fiche suivra. Tu peux fermer l’application.' : 'Claude réfléchit…'}</p>}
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
