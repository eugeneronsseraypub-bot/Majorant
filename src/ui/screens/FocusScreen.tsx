/** Focus : une mission, un minuteur, rien d'autre. Le temps se compte même si l'iPhone suspend l'application. */
import { ChevronDown, MessageCircle, Pause, Play } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { setTaskDone } from '../../data/commands'
import { clearFocus, clockOf, elapsedMs, isForgotten, pauseFocus, resumeFocus, useFocus, workedMinutes, type FocusTimer } from '../../data/focus-store'
import { useMascotPrefs } from '../../data/jarvis-store'
import { useRelayLink } from '../../data/relay-db'
import { bindPunctuation, formatMinutes } from '../../domain/dates'
import type { Exercise } from '../../domain/schema'
import { buildDayPlan } from '../../planning/engine'
import { exerciseThread, threadPath } from '../../relay/threads'
import { Mascot } from '../components/Mascot'
import { MathText } from '../components/MathText'
import { bigButton, Button, ButtonLink, Meta, Notice } from '../components/primitives'
import { Ring } from '../components/progress-charts'
import { Scene } from '../components/Scene'
import { Speech } from '../components/Speech'
import { useMascot } from '../jarvis'
import { startLabel, useMission } from '../mission'
import { ExerciseSheet, SourceLine } from '../practice-sheets'
import { useWorkspace } from '../workspace'

export function FocusScreen() {
  const timer = useFocus()
  const navigate = useNavigate()
  const [done, setDone] = useState<{ title: string; minutes: number | null } | null>(null)
  /** Le minuteur s'efface avant que le changement d'écran soit affiché : ne pas renvoyer à l'accueil entre-temps. */
  const leaving = useRef(false)
  const leave = (to: string) => {
    leaving.current = true
    navigate(to, { replace: true })
    clearFocus()
  }
  if (leaving.current) return null
  if (timer) return <Running key={timer.key} timer={timer} onDone={setDone} onLeave={leave} />
  if (done) return <Finished {...done} />
  return <Navigate to="/" replace />
}

/** Heure rafraîchie tant que le minuteur tourne. L'heure de départ fait foi, pas ce compteur. */
function useClock(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const refresh = () => setNow(Date.now())
    refresh()
    if (!active) return
    const tick = setInterval(refresh, 500)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(tick)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [active])
  return now
}

/** Garde l'écran allumé pendant le travail, là où le téléphone le permet. */
function useScreenAwake(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let stopped = false
    const ask = () => {
      if (document.visibilityState !== 'visible') return
      navigator.wakeLock.request('screen').then((granted) => {
        if (stopped) void granted.release()
        else lock = granted
      }, () => undefined)
    }
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', ask)
      void lock?.release().catch(() => undefined)
    }
  }, [active])
}

function Running({ timer, onDone, onLeave }: { timer: FocusTimer; onDone: (done: { title: string; minutes: number | null }) => void; onLeave: (to: string) => void }) {
  const { ws } = useWorkspace()
  const connected = Boolean(useRelayLink())
  const prefs = useMascotPrefs()
  const running = timer.startedAt !== null
  const now = Math.max(useClock(running), timer.startedAt ?? 0)
  useScreenAwake(running)
  const [reporting, setReporting] = useState(false)

  const [kind, id = ''] = [timer.key.slice(0, timer.key.indexOf(':')), timer.key.slice(timer.key.indexOf(':') + 1)]
  const exercise = kind === 'exercise' ? ws.exercises.find((e) => e.id === id) : undefined
  const elapsed = elapsedMs(timer, now)
  const target = timer.minutes === null ? null : timer.minutes * 60_000
  const over = target !== null && elapsed > target
  const forgotten = isForgotten(timer, now)

  const finish = () => {
    if (exercise) {
      pauseFocus()
      setReporting(true)
      return
    }
    const minutes = workedMinutes(timer, Date.now())
    const task = ws.tasks.find((t) => t.id === id)
    if (task) void setTaskDone(task, true, minutes)
    onDone({ title: timer.title, minutes })
    clearFocus()
  }
  const stop = () => onLeave(timer.back)

  return (
    <Dusk kind="crepuscule">
      <div className="flex items-center justify-between">
        <Link to={timer.back} aria-label="Réduire, le minuteur continue" className="-ml-2 grid size-11 place-items-center">
          <ChevronDown size={26} aria-hidden />
        </Link>
        {connected && (
          <Link to={threadPath(exercise ? exerciseThread(exercise) : `tache:${id}`)} aria-label="Je bloque : demander à Claude" className="-mr-2 grid size-11 place-items-center">
            <MessageCircle size={22} aria-hidden />
          </Link>
        )}
      </div>

      <div className="flex flex-1 flex-col items-center justify-center py-3 text-center">
        <h1 className={`max-w-md font-semibold tracking-[-0.01em] text-balance break-words ${timer.title.length > 60 ? 'text-[17px] leading-snug' : 'text-[20px] leading-tight'}`}>{bindPunctuation(timer.title)}</h1>
        <p role="timer" aria-label={`Temps écoulé : ${clockOf(elapsed)}`} className={`mt-4 leading-none font-semibold tracking-[-0.03em] tabular-nums ${elapsed >= 3_600_000 ? 'text-[60px]' : 'text-[76px]'}`}>
          {clockOf(elapsed)}
        </p>
        <p className="mt-2.5 text-[16px]">
          {!running ? 'En pause' : target === null ? 'Sans durée visée' : over ? `${formatMinutes(timer.minutes!)} visées, dépassées. Termine ta ligne.` : `sur ${formatMinutes(timer.minutes!)}`}
        </p>
        <div className="mt-6">
          <Ring value={target === null ? 0 : elapsed / target} size={116} stroke={6} tone="soir">
            <button type="button" aria-label={running ? 'Pause' : 'Continuer'} onClick={() => (running ? pauseFocus() : resumeFocus())} className="grid size-[84px] place-items-center rounded-full bg-white text-[#4a37dd] active:opacity-80">
              {running ? <Pause size={34} fill="currentColor" strokeWidth={0} aria-hidden /> : <Play size={34} fill="currentColor" strokeWidth={0} aria-hidden className="ml-1" />}
            </button>
          </Ring>
        </div>
        {exercise && <Statement exercise={exercise} />}
      </div>

      <div className="mb-3 flex items-end gap-3">
        <Mascot mood={running ? 'concentre' : 'neutre'} posture="lecture" size={132} animate={prefs.animations} />
        {timer.method && <Speech className="mb-8 min-w-0 flex-1">{timer.method}</Speech>}
      </div>
      {forgotten && <div className="mb-3"><Notice>Ce minuteur tourne depuis plus de trois heures : sa durée ne sera pas notée.</Notice></div>}
      <div className="flex gap-2">
        <Button className="min-h-14 flex-1 text-[17px]" onClick={stop}>Arrêter</Button>
        <Button variant="primary" className="min-h-14 flex-[2] text-[17px]" onClick={finish}>{exercise ? 'J’ai fini' : 'Terminer'}</Button>
      </div>
      {reporting && exercise && (
        <ExerciseSheet
          exercise={exercise}
          minutes={workedMinutes(timer, now)}
          onSaved={stop}
          onClose={() => setReporting(false)}
        />
      )}
    </Dusk>
  )
}

/** Plein écran nocturne, dans les deux thèmes. */
function Dusk({ kind, children }: { kind: 'crepuscule' | 'nuit'; children: ReactNode }) {
  return (
    <main className="nuit relative isolate flex w-full flex-1 flex-col">
      <div className="scene-band absolute inset-0 -z-10 overflow-hidden"><Scene kind={kind} tall /></div>
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col px-5 pt-[calc(var(--safe-top)+0.75rem)] pb-[calc(env(safe-area-inset-bottom)+1.25rem)]">{children}</div>
    </main>
  )
}

function Statement({ exercise }: { exercise: Exercise }) {
  if (!exercise.statement && !exercise.documentId) return null
  return (
    <div className="mt-5 w-full space-y-2 text-left">
      {exercise.statement && <MathText text={exercise.statement} className="rounded-2xl bg-surface px-4 py-3 text-[16px]" />}
      <SourceLine item={exercise} />
    </div>
  )
}

/** Fin d'une tâche : la suite est à un appui, s'arrêter aussi. */
function Finished({ title, minutes }: { title: string; minutes: number | null }) {
  const { ws, now } = useWorkspace()
  const mission = useMission()
  const { reaction, accessories, prefs } = useMascot('accueil')
  // La tâche terminée quitte le programme un instant après l'écriture en base.
  const next = useMemo(() => buildDayPlan(ws, now).today.find((i) => i.title !== title), [ws, now, title])
  return (
    <Dusk kind="nuit">
      <div className="rise flex flex-1 flex-col justify-center text-center">
        <Mascot mood={next ? 'content' : 'fier'} size={176} accessories={accessories} animate={prefs.animations} className="mx-auto" />
        <h1 className="mt-5 text-[31px] leading-[1.12] font-semibold tracking-[-0.025em]">C’est noté.</h1>
        <p className="mt-2 text-[16px] leading-snug text-muted">{title}{minutes !== null && `, ${formatMinutes(minutes)} au minuteur`}.</p>
        {!next && reaction.situation === 'tout-fait' && reaction.line && <p className="mt-3 text-[16px] leading-snug">{reaction.line}</p>}
        {next && (
          <section aria-label="Ensuite" className="paper mt-6 rounded-2xl p-4 text-left">
            <p className="text-sm font-semibold text-accent">Ensuite</p>
            <h2 className="mt-1 text-[20px] leading-snug font-semibold break-words">{next.title}</h2>
            <Meta items={[next.reason, formatMinutes(next.minutes)]} />
          </section>
        )}
      </div>
      <div className="space-y-2">
        {next ? (
          <Button variant="primary" className={bigButton} onClick={() => mission.start(next)}>{startLabel(next)}</Button>
        ) : (
          <ButtonLink to="/bilan" variant="primary" className={bigButton}>Faire le bilan</ButtonLink>
        )}
        <ButtonLink to="/" className="w-full">Retour à l’accueil</ButtonLink>
      </div>
      {mission.sheets}
    </Dusk>
  )
}
