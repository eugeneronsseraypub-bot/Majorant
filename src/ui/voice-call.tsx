/**
 * Conversation à voix haute avec Jarvis. Tout reste dans cette fenêtre, sans changer d'écran :
 * l'iPhone redemanderait le micro. Chaque phrase est aussi un message normal de la conversation.
 */
import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { MicError, record, type Recording } from '../audio/recorder'
import { say } from '../audio/speech'
import { createTurn } from '../audio/turn'
import { useMascotPrefs } from '../data/jarvis-store'
import { ANSWER_PREFIX, relayDb } from '../data/relay-db'
import { splitMood, type Mood } from '../pedagogy/mascot'
import { addQuestion, deliver, markChatRead, receiveAnswers } from '../relay/chat-service'
import { transcribe } from '../relay/dictation-service'
import { speakable } from '../relay/math-text'
import { announce, leave } from '../relay/presence'
import { JARVIS, JARVIS_CONTEXT } from '../relay/threads'
import { useScreenAwake } from './awake'
import { Mascot } from './components/Mascot'
import { MathText } from './components/MathText'
import { bigButton, Button } from './components/primitives'
import { errorText, Levels } from './dictation'

type Phase = 'ouverture' | 'ecoute' | 'transcription' | 'reflexion' | 'parole' | 'pause'

const POLL_MS = 1500
/** Sans un mot pendant ce temps, le micro se ferme. */
const SILENT_MS = 45_000
/** Une question restée sans réponse est redemandée une fois : la session de Claude a pu s'arrêter. */
const AGAIN_MS = 50_000
const GIVE_UP_MS = 150_000
/** Le premier échange attend l'ouverture d'une session de Claude : le dire évite de croire à une panne. */
const SLOW_MS = 7000
const BARS = 32

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const titles: Record<Phase, string> = { ouverture: 'J’ouvre le micro', ecoute: 'Je t’écoute', transcription: 'Je note', reflexion: 'Je réfléchis', parole: 'Je te réponds', pause: 'En pause' }

export function VoiceCall({ onClose }: { onClose: () => void }) {
  const prefs = useMascotPrefs()
  const dialog = useRef<HTMLDialogElement>(null)
  const [phase, setPhase] = useState<Phase>('ouverture')
  const [levels, setLevels] = useState<number[]>([])
  const [said, setSaid] = useState('')
  const [reply, setReply] = useState<{ text: string; mood: Mood | null } | null>(null)
  const [notice, setNotice] = useState('')
  const [slow, setSlow] = useState(false)
  /** L'appareil a refusé de parler : la réponse reste écrite, un appui la fait dire. */
  const [muted, setMuted] = useState(false)
  const alive = useRef(true)
  const recording = useRef<Recording | null>(null)
  const hush = useRef<(() => void) | null>(null)
  useScreenAwake(true)

  const rest = (message = '') => {
    if (!alive.current) return
    setNotice(message)
    setPhase('pause')
  }

  const listen = async () => {
    if (!alive.current || recording.current) return
    hush.current?.()
    hush.current = null
    setNotice('')
    setMuted(false)
    setLevels([])
    setPhase('ouverture')
    const turn = createTurn()
    let opened: Recording | null = null
    let ended: 'fini' | 'muet' | null = null
    const settle = () => {
      if (!opened || !ended || recording.current !== opened) return
      if (ended === 'fini') void finish()
      else {
        opened.cancel()
        recording.current = null
        rest('Je ne t’entends plus. Touche « Parler » quand tu veux.')
      }
    }
    const startedAt = performance.now()
    try {
      opened = await record((level) => {
        if (!alive.current || ended) return
        setLevels((all) => [...all.slice(1 - BARS), level])
        const now = performance.now()
        const state = turn.feed(level, now)
        if (state === 'fin') ended = 'fini'
        else if (state === 'attente' && now - startedAt > SILENT_MS) ended = 'muet'
        if (ended) settle()
      })
      if (!alive.current) return opened.cancel()
      recording.current = opened
      setPhase('ecoute')
      settle()
    } catch (cause) {
      rest(cause instanceof MicError ? cause.message : 'Le micro ne répond pas. Réessaie.')
    }
  }

  const finish = async () => {
    const current = recording.current
    if (!current) return
    recording.current = null
    setPhase('transcription')
    const samples = await current.stop()
    if (!alive.current) return
    let text: string
    try {
      text = await transcribe(samples)
    } catch (cause) {
      return rest(errorText(cause))
    }
    if (!alive.current) return
    if (!text) return rest('Je n’ai rien compris. Touche « Parler » et répète.')
    setSaid(text)
    setReply(null)
    setSlow(false)
    setPhase('reflexion')
    const id = await addQuestion({ text, photos: [], subject: null, voice: true, thread: { id: JARVIS, title: 'Jarvis', context: JARVIS_CONTEXT } })
    void deliver(id)
    await hear(id)
  }

  /** Attend la réponse à cette phrase, puis la dit. */
  const hear = async (id: string) => {
    const startedAt = Date.now()
    let again = false
    while (alive.current) {
      await receiveAnswers().catch(() => undefined)
      const [asked, answer] = await relayDb.messages.bulkGet([id, ANSWER_PREFIX + id])
      if (!alive.current) return
      if (answer) {
        void markChatRead(JARVIS)
        return speak(splitMood(answer.text))
      }
      const elapsed = Date.now() - startedAt
      if (asked?.status === 'echec') return rest(asked.error)
      if (elapsed > GIVE_UP_MS) return rest('Pas encore de réponse. Elle arrivera dans la conversation.')
      if (elapsed > SLOW_MS) setSlow(true)
      if (elapsed > AGAIN_MS && !again) {
        again = true
        void deliver(id)
      }
      await pause(POLL_MS)
    }
  }

  const speak = (answer: { text: string; mood: Mood | null }) => {
    setReply(answer)
    setMuted(false)
    setPhase('parole')
    hush.current = say(speakable(answer.text), () => void listen(), () => {
      hush.current = null
      if (alive.current) setMuted(true)
    })
  }

  useEffect(() => {
    alive.current = true
    // Claude se réveille pendant la première phrase.
    announce()
    if (dialog.current && !dialog.current.open) dialog.current.showModal()
    void listen()
    const hidden = () => {
      if (document.visibilityState !== 'hidden') return
      // L'iPhone coupe le micro d'une application cachée.
      recording.current?.cancel()
      if (recording.current) rest('Conversation mise en pause.')
      recording.current = null
    }
    document.addEventListener('visibilitychange', hidden)
    return () => {
      alive.current = false
      document.removeEventListener('visibilitychange', hidden)
      recording.current?.cancel()
      recording.current = null
      hush.current?.()
      leave()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const busy = phase === 'ouverture' || phase === 'transcription' || phase === 'reflexion'
  return (
    <dialog ref={dialog} aria-label="Conversation avec Jarvis" className="nuit m-0 h-dvh max-h-none w-full max-w-none p-0" onCancel={(event) => { event.preventDefault(); onClose() }}>
      <div className="mx-auto flex h-full w-full max-w-xl flex-col px-5 pt-[calc(env(safe-area-inset-top)+0.75rem)] pb-[calc(env(safe-area-inset-bottom)+1.25rem)]">
        <div className="flex shrink-0 items-center justify-between">
          <p className="text-[17px] font-semibold">Jarvis</p>
          <button type="button" aria-label="Terminer la conversation" className="-mr-2 grid size-11 place-items-center" onClick={onClose}><X size={26} aria-hidden /></button>
        </div>
        <div className="flex shrink-0 flex-col items-center pt-3 text-center">
          <Mascot mood={phase === 'reflexion' ? 'concentre' : phase === 'parole' ? (reply?.mood ?? 'content') : 'neutre'} size={148} animate={prefs.animations} />
          <p role="status" className="mt-3 text-[23px] leading-tight font-semibold">{muted ? 'Voilà ma réponse' : titles[phase]}</p>
          <div className="mt-2 flex h-12 w-full items-center justify-center">
            {phase === 'ecoute' ? <Levels levels={levels} count={BARS} tall /> : <p className="text-[15px] text-muted text-balance">{notice || (phase === 'reflexion' && slow ? 'Le premier échange prend quinze à trente secondes.' : '')}</p>}
          </div>
        </div>
        <div className="my-3 min-h-0 flex-1 space-y-3 overflow-y-auto text-[17px] leading-relaxed" aria-live="polite">
          {said && <p className="text-muted">{said}</p>}
          {reply && <MathText text={reply.text} />}
        </div>
        <div className="shrink-0 space-y-2">
          {phase === 'ecoute' && <Button variant="primary" className={bigButton} onClick={() => void finish()}>J’ai fini de parler</Button>}
          {phase === 'parole' && muted && <Button className="w-full" onClick={() => reply && speak(reply)}>Écouter la réponse</Button>}
          {phase === 'parole' && <Button variant="primary" className={bigButton} onClick={() => void listen()}>{muted ? 'Parler' : 'Je te coupe'}</Button>}
          {phase === 'pause' && <Button variant="primary" className={bigButton} onClick={() => void listen()}>Parler</Button>}
          {busy && <Button className={bigButton} onClick={onClose}>Terminer</Button>}
          <p className="text-center text-sm text-muted">Ta voix passe par ton relais, est transcrite par Cloudflare, puis oubliée. Seul le texte est gardé.</p>
        </div>
      </div>
    </dialog>
  )
}
