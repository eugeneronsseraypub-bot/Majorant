import { ImagePlus, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useChat, useRelayLink, useThreads, useUnreadThreads, type ChatMessage, type ChatThread } from '../../data/relay-db'
import { formatShortDate, toISODate } from '../../domain/dates'
import { MAX_PHOTOS } from '../../domain/relay'
import { clearChat, deliver, isWaiting, markChatRead, needsRetry, receiveAnswers, sendQuestion, type NewQuestion } from '../../relay/chat-service'
import { speakable } from '../../relay/math-text'
import { preparePhoto } from '../../relay/photo'
import { describeThread, GENERAL, JARVIS, threadPath } from '../../relay/threads'
import { TextArea } from '../components/fields'
import { MathText } from '../components/MathText'
import { Button, ButtonLink, ConfirmButton, Empty, FoldedSection, List, Meta, Notice, Page, RowChevron } from '../components/primitives'
import { splitMood } from '../../pedagogy/mascot'
import { Mascot } from '../components/Mascot'
import { JarvisHeader, JarvisProgress, MemoryList } from '../jarvis'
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
    <Page title={jarvis ? 'Jarvis' : thread ? title : 'Demander à Claude'} eyebrow={jarvis ? 'Ton coach, avec Claude' : thread && 'Discussion avec Claude'} back={jarvis ? undefined : { to: '/', label: 'Aujourd’hui' }}>
      {jarvis && <JarvisHeader />}
      {!thread && <ThreadList threads={threads} />}
      {messages.length === 0 && link && (
        <p className="mb-5 text-[15px] text-muted">
          {jarvis ? 'Parle-lui de ton organisation, de ta motivation ou de ce qui te bloque. Tes questions d’exercice vont dans « Demander à Claude ».' : thread ? 'Cette discussion ne concerne que ce travail.' : 'Pose une question ou photographie ta réponse à un exercice.'} Claude répond ici, en une minute environ. Il peut se tromper, surtout sur une photo : vérifie avec ton cours.
        </p>
      )}
      {topic && link && !jarvis && (
        <details className="mb-5">
          <summary className="flex min-h-11 items-center text-[15px] font-medium text-accent">Ce que Claude reçoit avec ta question</summary>
          <MathText text={topic.context} className="rounded-xl bg-surface px-3 py-2.5 text-[15px]" />
        </details>
      )}
      <ol className="mb-5 space-y-3" aria-label="Conversation">
        {messages.map((m) => (
          <Bubble key={m.id} message={m} />
        ))}
      </ol>
      {link ? (
        <Composer thread={thread ? { id: thread, title, context: topic?.context ?? '' } : undefined} />
      ) : (
        <Empty title="Aucune IA n’est connectée" action={<ButtonLink to="/reglages" variant="primary">Ouvrir les réglages</ButtonLink>}>
          Connecte ton relais pour discuter avec Claude.
        </Empty>
      )}
      <div ref={end} />
      {jarvis && <div className="mt-8"><JarvisProgress /></div>}
      {jarvis && link && <MemoryList />}
      {messages.length > 0 && <ConfirmButton className="mt-8 w-full" label="Effacer la conversation" confirmLabel="Effacer de cet appareil ?" onConfirm={() => void clearChat(thread)} />}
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

function Bubble({ message }: { message: ChatMessage }) {
  const { now } = useWorkspace()
  const mine = message.author === 'moi'
  const retry = needsRetry(message, now)
  // Claude choisit l'humeur de Jarvis en tête de réponse ; elle s'affiche, elle ne se lit pas.
  const { mood, text } = mine ? { mood: null, text: message.text } : splitMood(message.text)
  const avatar = !mine && message.thread === JARVIS
  return (
    <li className={mine ? 'pl-8' : avatar ? 'flex items-end gap-2 pr-2' : 'pr-4'}>
      {avatar && <Mascot mood={mood ?? 'neutre'} size={36} animate={false} className="mb-1" />}
      <div className={`min-w-0 flex-1 rounded-2xl px-4 py-3 ${mine ? 'bg-accent-soft' : 'bg-surface'}`}>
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
        {!mine && <ReadAloud text={text} />}
      </div>
      {mine && !retry && isWaiting(message) && <p role="status" className="mt-1 px-1 text-sm text-muted">{message.status === 'envoi' ? 'Envoi…' : message.analysis ? 'Claude lit tes pages. Compte quelques minutes, tu peux fermer l’application.' : 'Claude réfléchit…'}</p>}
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
  useEffect(() => () => window.speechSynthesis?.cancel(), [])
  if (!('speechSynthesis' in window)) return null
  const toggle = () => {
    window.speechSynthesis.cancel()
    if (speaking) return setSpeaking(false)
    const speech = new SpeechSynthesisUtterance(speakable(text))
    speech.lang = 'fr-FR'
    speech.onend = speech.onerror = () => setSpeaking(false)
    window.speechSynthesis.speak(speech)
    setSpeaking(true)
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
  const [photos, setPhotos] = useState<string[]>(drafts.get(id)?.photos ?? [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    drafts.set(id, { text, photos })
  }, [id, text, photos])

  const addPhotos = async (files: File[]) => {
    setBusy(true)
    setError('')
    try {
      const added: string[] = []
      for (const file of files.slice(0, MAX_PHOTOS - photos.length)) added.push(await preparePhoto(file))
      setPhotos((current) => [...current, ...added])
      if (files.length > MAX_PHOTOS - photos.length) setError(`${MAX_PHOTOS} photos au maximum par question.`)
    } catch {
      setError('Cette photo n’a pas pu être lue. Réessaie avec une autre.')
    } finally {
      setBusy(false)
    }
  }
  const removeSubject = () => navigate(threadPath(id), { replace: true, state: null })

  return (
    <form
      className="space-y-3 rounded-2xl bg-surface p-4"
      onSubmit={(event) => {
        event.preventDefault()
        // L'envoi continue seul : son état s'affiche sous la question.
        void sendQuestion({ text, photos, subject, thread })
        setText('')
        setPhotos([])
        setError('')
        if (subject) removeSubject()
      }}
    >
      {subject && (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-accent-soft pl-3 text-[15px]">
          <p className="min-w-0 py-2 break-words">À propos de : <span className="font-semibold">{subject.title}</span></p>
          <button type="button" aria-label="Retirer l’exercice" className="grid size-11 shrink-0 place-items-center" onClick={removeSubject}><X size={18} aria-hidden /></button>
        </div>
      )}
      <TextArea label={subject ? 'Ta réponse ou ta question' : 'Ta question'} value={text} onChange={setText} rows={3} />
      {photos.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {photos.map((photo, i) => (
            <li key={i} className="relative">
              <img src={`data:image/jpeg;base64,${photo}`} alt={`Photo ${i + 1} à envoyer`} className="h-24 rounded-lg object-cover" />
              <button type="button" aria-label={`Retirer la photo ${i + 1}`} className="absolute top-0 right-0 grid size-11 place-items-start justify-items-end p-1" onClick={() => setPhotos(photos.filter((_, j) => j !== i))}>
                <span className="grid size-6 place-items-center rounded-full bg-ink text-bg"><X size={14} aria-hidden /></span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="flex gap-2">
        {photos.length < MAX_PHOTOS && (
          <label className="relative flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-sunken px-4 text-[15px] font-semibold focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent">
            <input
              type="file"
              // Sans HEIC : l'iPhone convertit alors lui-même ses photos en JPEG.
              accept="image/jpeg,image/png"
              multiple
              aria-label="Ajouter une photo"
              className="absolute inset-0 size-full cursor-pointer opacity-0"
              disabled={busy}
              onChange={(event) => {
                const files = [...(event.target.files ?? [])]
                event.target.value = ''
                if (files.length > 0) void addPhotos(files)
              }}
            />
            <ImagePlus size={18} aria-hidden /> {busy ? 'Un instant…' : 'Photo'}
          </label>
        )}
        <Button type="submit" variant="primary" className="flex-1" disabled={busy || (!text.trim() && photos.length === 0)}>Envoyer</Button>
      </div>
      <p className="text-sm text-muted">Ta question et tes photos passent par ton relais, puis par Claude. Évite d’y montrer ton nom.</p>
    </form>
  )
}
