/** Dictée : on parle, le texte vient dans le champ, on le relit avant d'envoyer. */
import { Check, Mic, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { clockOf } from '../data/focus-store'
import { canRecord, MicError, record, type Recording } from '../audio/recorder'
import { SAMPLE_RATE } from '../audio/wav'
import { transcribe } from '../relay/dictation-service'
import { announce } from '../relay/presence'
import { RelayError } from '../relay/relay-service'
import { Button, Notice } from './components/primitives'

const MAX_MS = 3 * 60_000
/** Un appui par erreur ne part pas au relais. */
const MIN_SAMPLES = SAMPLE_RATE / 2
const BARS = 24

export const errorText = (cause: unknown) => (cause instanceof MicError || cause instanceof RelayError ? cause.message : 'La transcription n’a pas marché. Réessaie.')

type State = 'repos' | 'ouverture' | 'enregistrement' | 'transcription' | 'echec'

export function useDictation(onText: (text: string) => void) {
  const [state, setState] = useState<State>('repos')
  const [levels, setLevels] = useState<number[]>([])
  const [startedAt, setStartedAt] = useState(0)
  const [error, setError] = useState('')
  const recording = useRef<Recording | null>(null)
  /** Gardé tant que le texte n'est pas revenu : une panne de réseau n'oblige pas à tout redire. */
  const samples = useRef<Float32Array | null>(null)
  const alive = useRef(true)
  const latest = useRef(onText)
  useEffect(() => {
    latest.current = onText
  })
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      recording.current?.cancel()
      recording.current = null
    }
  }, [])

  const send = async () => {
    setState('transcription')
    setError('')
    try {
      const text = await transcribe(samples.current!)
      if (!alive.current) return
      samples.current = null
      if (text) latest.current(text)
      else setError('Je n’ai rien entendu. Rapproche-toi du micro.')
      setState('repos')
    } catch (cause) {
      if (!alive.current) return
      setError(errorText(cause))
      setState('echec')
    }
  }
  const start = async () => {
    setState('ouverture')
    setError('')
    setLevels([])
    try {
      const opened = await record((level) => alive.current && setLevels((all) => [...all.slice(1 - BARS), level]))
      if (!alive.current) return opened.cancel()
      recording.current = opened
      setStartedAt(Date.now())
      setState('enregistrement')
      // Claude se réveille pendant qu'il parle : la réponse vient plus vite.
      announce()
    } catch (cause) {
      if (!alive.current) return
      setError(errorText(cause))
      setState('repos')
    }
  }
  const finish = async () => {
    const current = recording.current
    if (!current) return
    recording.current = null
    setState('transcription')
    samples.current = await current.stop()
    if (!alive.current) return
    if (samples.current.length < MIN_SAMPLES) {
      samples.current = null
      return setState('repos')
    }
    await send()
  }
  const cancel = () => {
    recording.current?.cancel()
    recording.current = null
    samples.current = null
    setError('')
    setState('repos')
  }
  useEffect(() => {
    if (state !== 'enregistrement') return
    const timer = setTimeout(() => void finish(), MAX_MS)
    // L'iPhone coupe le micro d'une application cachée : ce qui a été dit est gardé.
    const hidden = () => document.visibilityState === 'hidden' && void finish()
    document.addEventListener('visibilitychange', hidden)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [state]) // eslint-disable-line react-hooks/exhaustive-deps
  return { state, levels, startedAt, error, start: () => void start(), finish: () => void finish(), cancel, retry: () => void send() }
}

type Dictation = ReturnType<typeof useDictation>

export function MicButton({ dictation, label }: { dictation: Dictation; label?: string }) {
  if (!canRecord()) return null
  return (
    <button
      type="button"
      aria-label="Dicter"
      disabled={dictation.state !== 'repos'}
      onClick={dictation.start}
      className={label ? 'flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full bg-sunken px-4 text-[15px] font-semibold active:opacity-80 disabled:opacity-40' : 'grid size-11 shrink-0 place-items-center rounded-full text-muted active:opacity-80 disabled:opacity-40'}
    >
      <Mic size={label ? 20 : 22} aria-hidden />
      {label && <span aria-hidden>{label}</span>}
    </button>
  )
}

/** Prend la place du champ pendant qu'on parle : le volume montre que le micro entend. */
export function DictationBar({ dictation }: { dictation: Dictation }) {
  const { state, levels, startedAt } = dictation
  const [now, setNow] = useState(() => Date.now())
  const active = state === 'enregistrement'
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const tick = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(tick)
  }, [active])
  if (state === 'repos' || state === 'echec') return null
  return (
    <div className="flex items-center gap-1 rounded-[26px] border border-line bg-surface p-1.5">
      <button type="button" aria-label="Annuler la dictée" className="grid size-11 shrink-0 place-items-center rounded-full text-muted" onClick={dictation.cancel}><X size={22} aria-hidden /></button>
      <div className="flex min-w-0 flex-1 items-center gap-3 px-1">
        <p role="status" className="shrink-0 text-[15px]">{active ? 'Je t’écoute' : state === 'ouverture' ? 'Ouverture du micro…' : 'Transcription…'}</p>
        {active && <Levels levels={levels} />}
        {active && <span className="shrink-0 text-sm text-muted tabular-nums">{clockOf(Math.max(0, now - startedAt))}</span>}
      </div>
      <button type="button" aria-label="Terminer la dictée" disabled={!active} className="grid size-11 shrink-0 place-items-center rounded-full fill active:opacity-80 disabled:[background:var(--sunken)] disabled:text-muted" onClick={dictation.finish}><Check size={22} strokeWidth={2.4} aria-hidden /></button>
    </div>
  )
}

export function DictationError({ dictation }: { dictation: Dictation }) {
  if (!dictation.error) return null
  return (
    <Notice tone="danger">
      <p>{dictation.error}</p>
      {dictation.state === 'echec' && (
        <div className="mt-2 flex gap-2">
          <Button className="flex-1" onClick={dictation.retry}>Réessayer</Button>
          <Button variant="ghost" className="flex-1" onClick={dictation.cancel}>Abandonner</Button>
        </div>
      )}
    </Notice>
  )
}

/** Volume récent, du plus ancien au plus nouveau. */
export function Levels({ levels, count = BARS, tall = false }: { levels: number[]; count?: number; tall?: boolean }) {
  const bars = [...Array<number>(Math.max(0, count - levels.length)).fill(0), ...levels.slice(-count)]
  return (
    <div aria-hidden className={`flex min-w-0 flex-1 items-center justify-center gap-[3px] overflow-hidden ${tall ? 'h-12' : 'h-7'}`}>
      {bars.map((level, i) => <span key={i} className="w-[3px] shrink-0 rounded-full bg-accent" style={{ height: `${Math.max(10, Math.min(100, Math.sqrt(level) * 220))}%` }} />)}
    </div>
  )
}

/** Ajoute ce qui vient d'être dicté à la suite de ce qui était écrit. */
export const joinText = (before: string, said: string) => (before.trim() ? `${before.trimEnd()} ${said}` : said)
