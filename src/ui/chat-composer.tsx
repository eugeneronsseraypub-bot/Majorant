/** Saisie d'une question : texte, dictée, photos, et le sujet dont on parle. */
import { ArrowUp, AudioLines, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { canRecord, openAudio } from '../audio/recorder'
import { canSpeak, unlockSpeech } from '../audio/speech'
import type { ChatMessage } from '../data/relay-db'
import { sendQuestion, type NewQuestion } from '../relay/chat-service'
import { announce, attend } from '../relay/presence'
import { JARVIS, sideOf } from '../relay/threads'
import { Notice } from './components/primitives'
import { DictationBar, DictationError, joinText, MicButton, useDictation } from './dictation'
import { PhotoButton, PhotoThumbs, usePhotos } from './photo-input'
import { VoiceCall } from './voice-call'

/** Un brouillon pour Jarvis, un pour le travail, gardés tant que l'application reste ouverte : on peut aller vérifier son cours avant d'envoyer. */
const drafts = new Map<string, { text: string; photos: string[] }>()

/** Où vont les messages. Dans les options de la conversation, pas sous la saisie. */
export const ComposerNote = () => (
  <p className="px-1 text-sm text-muted">Tes messages et tes photos passent par ton relais, puis par Claude : n’y montre pas ton nom.{canRecord() && ' Une dictée est transcrite par Cloudflare, qui n’en garde rien.'}</p>
)

export function Composer({ thread, subject = null, draft = '', onFree, onSent }: {
  /** Discussion où part la question ; absente pour une question libre. */
  thread?: NewQuestion['thread']
  /** Exercice joint à la prochaine question. */
  subject?: ChatMessage['subject']
  /** Question proposée par l'écran d'avant. Un brouillon en cours garde sa place. */
  draft?: string
  /** Retire le sujet. Absent dans la conversation de Jarvis, qui n'en a pas. */
  onFree?: () => void
  onSent?: () => void
}) {
  const id = sideOf(thread?.id ?? '')
  const about = onFree ? (subject?.title ?? thread?.title) : undefined
  const [text, setText] = useState(drafts.get(id)?.text || draft)
  const { photos, busy, error, add, clear, remove, full } = usePhotos(drafts.get(id)?.photos)
  const dictation = useDictation((said) => setText((current) => joinText(current, said)))
  const [calling, setCalling] = useState(false)
  const empty = !text.trim() && photos.length === 0
  const speaking = dictation.state !== 'repos' && dictation.state !== 'echec'
  /** Comme dans l'application Claude : sans texte, le bouton d'envoi lance la conversation. */
  const talk = thread?.id === JARVIS && empty && !busy && canRecord() && canSpeak()
  useEffect(() => {
    drafts.set(id, { text, photos })
  }, [id, text, photos])
  // Il s'en va : Claude cesse de l'attendre.
  useEffect(() => attend(), [])

  return (
    <form
      // Toujours au-dessus des onglets et du choix Jarvis ou Travail : la saisie est au même endroit, où qu'on en soit dans la conversation.
      className="sticky bottom-[calc(110px+env(safe-area-inset-bottom))] z-5 -mx-4 space-y-2 bg-bg px-4 py-2 md:bottom-14"
      onSubmit={(event) => {
        event.preventDefault()
        // L'envoi continue seul : son état s'affiche sous la question.
        void sendQuestion({ text, photos, subject, thread })
        setText('')
        clear()
        onSent?.()
      }}
    >
      {about && (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-accent-soft pl-3 text-[15px]">
          <p className="min-w-0 py-2 break-words">À propos de : <span className="font-semibold">{about}</span></p>
          <button type="button" aria-label="Changer de sujet : question libre" className="grid size-11 shrink-0 place-items-center" onClick={onFree}><X size={18} aria-hidden /></button>
        </div>
      )}
      <PhotoThumbs photos={photos} onRemove={remove} />
      {error && <Notice tone="danger">{error}</Notice>}
      <DictationError dictation={dictation} />
      <DictationBar dictation={dictation} />
      {!speaking && <div className="flex items-end gap-1 rounded-[26px] border border-line bg-surface p-1.5 focus-within:outline-2 focus-within:outline-accent">
        {!full && <PhotoButton busy={busy} onFiles={(files) => { announce(); void add(files) }} />}
        <textarea
          aria-label={subject ? 'Ta réponse ou ta question' : 'Ta question'}
          placeholder={busy ? 'Photo en préparation…' : thread?.id === JARVIS ? 'Écris à Jarvis' : 'Écris ta question'}
          rows={1}
          value={text}
          onChange={(event) => {
            announce()
            setText(event.target.value)
          }}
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
      {calling && <VoiceCall onClose={() => setCalling(false)} />}
    </form>
  )
}
