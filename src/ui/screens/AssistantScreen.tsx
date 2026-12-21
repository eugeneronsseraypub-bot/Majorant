import { ImagePlus, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useChat, useRelayLink, type ChatMessage } from '../../data/relay-db'
import { MAX_PHOTOS } from '../../domain/relay'
import { clearChat, deliver, isWaiting, markChatRead, needsRetry, receiveAnswers, sendQuestion } from '../../relay/chat-service'
import { speakable } from '../../relay/math-text'
import { preparePhoto } from '../../relay/photo'
import { TextArea } from '../components/fields'
import { MathText } from '../components/MathText'
import { Button, ButtonLink, ConfirmButton, Empty, Notice, Page } from '../components/primitives'
import { useWorkspace } from '../workspace'

const POLL_MS = 5_000

export function AssistantScreen() {
  const link = useRelayLink()
  const messages = useChat()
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
    if (unread) void markChatRead()
  }, [unread])
  useEffect(() => {
    if (count > 0) end.current?.scrollIntoView?.({ block: 'end' })
  }, [count])

  if (link === undefined || !messages) return null
  return (
    <Page title="Demander à Claude" back={{ to: '/', label: 'Aujourd’hui' }}>
      {messages.length === 0 && link && (
        <p className="mb-5 text-[15px] text-muted">Pose une question ou photographie ta réponse à un exercice. Claude répond ici, en une minute environ. Il peut se tromper, surtout sur une photo : vérifie avec ton cours.</p>
      )}
      <ol className="mb-5 space-y-3" aria-label="Conversation">
        {messages.map((m) => (
          <Bubble key={m.id} message={m} />
        ))}
      </ol>
      {link ? (
        <Composer />
      ) : (
        <Empty title="Aucune IA n’est connectée" action={<ButtonLink to="/reglages" variant="primary">Ouvrir les réglages</ButtonLink>}>
          Connecte ton relais pour discuter avec Claude.
        </Empty>
      )}
      <div ref={end} />
      {messages.length > 0 && <ConfirmButton className="mt-8 w-full" label="Effacer la conversation" confirmLabel="Effacer de cet appareil ?" onConfirm={() => void clearChat()} />}
    </Page>
  )
}

function Bubble({ message }: { message: ChatMessage }) {
  const { now } = useWorkspace()
  const mine = message.author === 'moi'
  const retry = needsRetry(message, now)
  return (
    <li className={mine ? 'pl-8' : 'pr-4'}>
      <div className={`rounded-2xl px-4 py-3 ${mine ? 'bg-accent-soft' : 'bg-surface'}`}>
        <p className="sr-only">{mine ? 'Toi' : 'Claude'}</p>
        {message.subject && <p className="mb-1 text-sm font-semibold text-accent">{message.subject.title}</p>}
        {message.photos.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {message.photos.map((photo, i) => (
              <img key={i} src={`data:image/jpeg;base64,${photo}`} alt={`Photo ${i + 1}`} className="h-32 rounded-lg object-cover" />
            ))}
          </div>
        )}
        {message.text && <MathText text={message.text} className="text-[16px] leading-relaxed" />}
        {!mine && <ReadAloud text={message.text} />}
      </div>
      {mine && !retry && isWaiting(message) && <p role="status" className="mt-1 px-1 text-sm text-muted">{message.status === 'envoi' ? 'Envoi…' : 'Claude réfléchit…'}</p>}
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

/** Gardé tant que l'application reste ouverte : on peut aller vérifier son cours avant d'envoyer. */
let savedDraft: { text: string; photos: string[] } = { text: '', photos: [] }

function Composer() {
  const { state } = useLocation() as { state: { subject?: ChatMessage['subject'] } | null }
  const navigate = useNavigate()
  const subject = state?.subject ?? null
  const [text, setText] = useState(savedDraft.text)
  const [photos, setPhotos] = useState(savedDraft.photos)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    savedDraft = { text, photos }
  }, [text, photos])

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
  const removeSubject = () => navigate('/assistant', { replace: true, state: null })

  return (
    <form
      className="space-y-3 rounded-2xl bg-surface p-4"
      onSubmit={(event) => {
        event.preventDefault()
        // L'envoi continue seul : son état s'affiche sous la question.
        void sendQuestion({ text, photos, subject })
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
