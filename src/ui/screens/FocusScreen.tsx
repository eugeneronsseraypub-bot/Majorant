/** Focus : une mission, un minuteur, rien d'autre. Le temps se compte même si l'iPhone suspend l'application. */
import { ChevronDown, MessageCircle, Pause, Play } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { setTaskDone } from '../../data/commands'
import { clearFocus, clockOf, elapsedMs, endLaunch, isForgotten, loadFocus, markLaunched, pauseFocus, resumeFocus, useFocus, workedMinutes, type FocusTimer } from '../../data/focus-store'
import { useMascotPrefs } from '../../data/jarvis-store'
import { launchesThisWeek, recordLaunch } from '../../data/launch-store'
import { noteSignal } from '../../data/signals'
import { useVoiceState } from '../../data/voice-store'
import { useRelayLink } from '../../data/relay-db'
import { bindPunctuation, formatMinutes, isLate } from '../../domain/dates'
import type { Exercise } from '../../domain/schema'
import { moodOf } from '../../planning/cheer'
import { effortOn } from '../../planning/drive'
import { buildDayPlan } from '../../planning/engine'
import { beforeStop } from '../../planning/habits'
import { LAUNCH_MS, launchLine } from '../../planning/launch'
import { quitWord } from '../../planning/word'
import { exerciseThread, threadPath } from '../../relay/threads'
import { Mascot } from '../components/Mascot'
import { MathText } from '../components/MathText'
import { Figures } from '../components/page-image'
import { bigButton, Button, ButtonLink, ConfirmButton, Meta, Notice } from '../components/primitives'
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
  if (timer?.launch) return <Launch key={timer.key} timer={timer} onLeave={leave} />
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

/**
 * Arrêter avant l'objectif : Jarvis dit d'abord ce qu'il en pense. Le second appui arrête pour de bon,
 * rien n'est jamais bloqué. `said` : sa phrase, tant que l'étudiant n'a pas choisi.
 */
function useQuit(elapsed: number, leave: () => void) {
  const { ws, now } = useWorkspace()
  const prefs = useMascotPrefs()
  const { voice } = useVoiceState()
  const [said, setSaid] = useState<string | null>(null)
  const minutes = Math.floor(elapsed / 60_000)
  /** Rien à redire (objectif tenu, jour difficile, tard) : cet arrêt n'apprend rien, il n'est pas noté. */
  const objection = quitWord(ws, now, prefs.demand, voice, { extra: minutes })
  const ask = () => {
    if (objection && !said && prefs.frequency !== 'silencieux') return setSaid(objection)
    if (said || objection) noteSignal({ kind: 'arret', text: said ?? '', stayed: false, minutes })
    leave()
  }
  const stay = () => {
    if (said) noteSignal({ kind: 'arret', text: said, stayed: true, minutes })
    setSaid(null)
  }
  return { said, ask, stay, demanding: objection !== null }
}

/** Garde l'écran allumé pendant le travail, là où le téléphone le permet. Renvoie si l'accord a été donné. */
function useScreenAwake(active: boolean) {
  const granted = useRef(false)
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let stopped = false
    const ask = () => {
      if (document.visibilityState !== 'visible') return
      navigator.wakeLock.request('screen').then((sentinel) => {
        granted.current = true
        if (stopped) void sentinel.release()
        else lock = sentinel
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
  return granted
}

/**
 * Les cinq premières minutes : un compte à rebours, un seul geste à faire, pas de bouton pause.
 * Quitter Majorant arrête le compte ; revenir le relance. Si l'iPhone n'a pas accepté de garder
 * l'écran allumé, il s'éteindra tout seul : le temps continue alors de compter.
 */
const BACK_MS = 15_000
function Launch({ timer, onLeave }: { timer: FocusTimer; onLeave: (to: string) => void }) {
  const { ws, today } = useWorkspace()
  const prefs = useMascotPrefs()
  const running = timer.startedAt !== null
  const now = Math.max(useClock(running), timer.startedAt ?? 0)
  const awake = useScreenAwake(true)
  /** Temps déjà fait au moment où Majorant a quitté l'écran. */
  const [left, setLeft] = useState<number | null>(null)
  const elapsed = elapsedMs(timer, now)
  const abandoned = isForgotten(timer, now)
  const reached = !abandoned && elapsed >= LAUNCH_MS
  const exercise = timer.key.startsWith('exercise:') ? ws.exercises.find((e) => e.id === timer.key.slice('exercise:'.length)) : undefined
  const continues = exercise !== undefined || timer.key.startsWith('task:')

  useEffect(() => {
    if (reached) return
    const resume = () => {
      if (document.visibilityState === 'visible') resumeFocus()
    }
    const change = () => {
      if (document.visibilityState === 'visible') resumeFocus()
      else if (awake.current) {
        pauseFocus()
        setLeft(loadFocus()?.elapsed ?? null)
      }
    }
    // L'application a pu être fermée pendant la pause.
    resume()
    document.addEventListener('visibilitychange', change)
    return () => document.removeEventListener('visibilitychange', change)
  }, [reached, awake])
  useEffect(() => {
    if (reached && markLaunched()) recordLaunch(today)
  }, [reached, today])
  useEffect(() => {
    if (abandoned) onLeave('/')
  }, [abandoned]) // eslint-disable-line react-hooks/exhaustive-deps

  const mood = moodOf(ws, today)
  const line = left !== null && !reached && elapsed - left < BACK_MS ? 'Te revoilà. Le compte t’a attendu, on reprend.' : launchLine(elapsed, today, prefs.humor, mood)
  const week = reached ? launchesThisWeek(today) : 0
  const quit = useQuit(elapsed, () => onLeave('/'))
  const goOn = () => (continues ? endLaunch() : onLeave(timer.back))
  return (
    <Dusk kind="crepuscule">
      <div className="flex flex-1 flex-col items-center justify-center py-3 text-center">
        <p className="max-w-md text-[15px] leading-snug text-balance break-words">{bindPunctuation(timer.title)}</p>
        <div className="mt-5">
          <Ring value={Math.min(1, elapsed / LAUNCH_MS)} size={196} stroke={10} tone="soir">
            <p role="timer" aria-label={reached ? 'Cinq minutes faites' : `Temps restant : ${clockOf(LAUNCH_MS - elapsed)}`} className="text-[52px] leading-none font-semibold tracking-[-0.03em] tabular-nums">
              {reached ? '5:00' : clockOf(Math.ceil((LAUNCH_MS - elapsed) / 1000) * 1000)}
            </p>
          </Ring>
        </div>
        <h1 className="mt-5 max-w-md text-[23px] leading-tight font-semibold tracking-[-0.015em] text-balance">{reached ? (prefs.demand > 1 ? 'C’est lancé. On continue.' : 'C’est lancé. On continue ?') : timer.first}</h1>
        {reached && week > 1 && <p className="mt-2 text-[16px]">{week} départs menés au bout cette semaine.</p>}
        {!reached && timer.points && timer.points.length > 0 && (
          <ul className="mt-3 w-full list-disc space-y-1.5 rounded-2xl bg-surface py-3 pr-4 pl-8 text-left text-[16px] leading-snug marker:text-accent">
            {timer.points.map((point) => <li key={point}>{point}</li>)}
          </ul>
        )}
        {exercise && <Statement exercise={exercise} />}
      </div>
      <div className="mb-3 flex items-end gap-3">
        <Mascot mood={quit.said ? 'decu' : reached ? 'fete' : 'determine'} posture={reached ? 'debout' : 'lecture'} size={124} big={reached && !quit.said && prefs.intensity > 1} animate={prefs.animations} />
        {prefs.frequency !== 'silencieux' && <Speech className="mb-7 min-w-0 flex-1"><p aria-live="polite">{bindPunctuation(quit.said ?? line)}</p></Speech>}
      </div>
      {reached ? (
        <div className="space-y-2">
          <Button variant="primary" className={bigButton} onClick={() => { quit.stay(); goOn() }}>{quit.said ? 'Je reste' : timer.points && timer.points.length > 0 && !continues ? 'Comparer et continuer' : 'Je continue'}</Button>
          <Button className="w-full" onClick={quit.ask}>{quit.said ? 'Arrêter quand même' : 'Je m’arrête là'}</Button>
        </div>
      ) : (
        <ConfirmButton quiet className="w-full" label="Arrêter" confirmLabel={`Plus que ${clockOf(LAUNCH_MS - elapsed)}. Arrêter quand même ?`} onConfirm={() => {
          if (quit.demanding) noteSignal({ kind: 'arret', stayed: false, minutes: Math.floor(elapsed / 60_000) })
          onLeave('/')
        }} />
      )}
    </Dusk>
  )
}

function Running({ timer, onDone, onLeave }: { timer: FocusTimer; onDone: (done: { title: string; minutes: number | null }) => void; onLeave: (to: string) => void }) {
  const { ws, today } = useWorkspace()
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
  const quit = useQuit(elapsed, stop)
  const minute = Math.floor(elapsed / 60_000)
  /** Juste avant le moment où il lâche d'habitude, Jarvis passe devant. */
  const warning = useMemo(() => beforeStop(ws, today, minute), [ws, today, minute])
  const line = quit.said ?? (running && quit.demanding && prefs.frequency !== 'silencieux' ? warning : null)

  return (
    <Dusk kind="crepuscule">
      <div className="flex items-center justify-between">
        <Link to={timer.back} aria-label="Réduire, le minuteur continue" className="-ml-2 grid size-11 place-items-center">
          <ChevronDown size={26} aria-hidden />
        </Link>
        {connected && (
          <Link to={threadPath(exercise ? exerciseThread(exercise, ws.chapters.some((c) => c.id === exercise.chapterId && c.status === 'connu')) : `tache:${id}`)} aria-label="Je bloque : demander à Claude" className="-mr-2 grid size-11 place-items-center">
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
            <button type="button" aria-label={running ? 'Pause' : 'Continuer'} onClick={() => (running ? pauseFocus() : resumeFocus())} className="grid size-[84px] place-items-center rounded-full bg-white text-[#a83a13] active:opacity-80">
              {running ? <Pause size={34} fill="currentColor" strokeWidth={0} aria-hidden /> : <Play size={34} fill="currentColor" strokeWidth={0} aria-hidden className="ml-1" />}
            </button>
          </Ring>
        </div>
        {exercise && <Statement exercise={exercise} />}
      </div>

      <div className="mb-3 flex items-end gap-3">
        <Mascot mood={quit.said ? 'decu' : running ? 'concentre' : 'neutre'} posture="lecture" size={132} animate={prefs.animations} />
        {(line ?? timer.method) && <Speech className="mb-8 min-w-0 flex-1"><p aria-live="polite">{line ? bindPunctuation(line) : timer.method}</p></Speech>}
      </div>
      {forgotten && <div className="mb-3"><Notice>Ce minuteur tourne depuis plus de trois heures : sa durée ne sera pas notée.</Notice></div>}
      <div className="flex gap-2">
        <Button className={`min-h-14 flex-1 ${quit.said ? 'text-[15px]' : 'text-[17px]'}`} onClick={quit.ask}>{quit.said ? 'Arrêter quand même' : 'Arrêter'}</Button>
        {quit.said
          ? <Button variant="primary" className="min-h-14 flex-1 text-[17px]" onClick={() => { resumeFocus(); quit.stay() }}>Je reste</Button>
          : <Button variant="primary" className="min-h-14 flex-[2] text-[17px]" onClick={finish}>{exercise ? 'J’ai fini' : 'Terminer'}</Button>}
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
export function Dusk({ kind, children }: { kind: 'crepuscule' | 'nuit'; children: ReactNode }) {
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
      <Figures item={exercise} />
      <SourceLine item={exercise} />
    </div>
  )
}

/** Fin d'une tâche : la suite est à un appui, s'arrêter aussi. */
function Finished({ title, minutes }: { title: string; minutes: number | null }) {
  const { ws, now, today } = useWorkspace()
  const mission = useMission()
  const { reaction, accessories, prefs } = useMascot('accueil')
  const effort = useMemo(() => effortOn(ws, today, prefs.demand), [ws, today, prefs.demand])
  // La tâche terminée quitte le programme un instant après l'écriture en base.
  // Programme vidé mais objectif loin : la suite se prend dans ce qui pouvait attendre.
  const next = useMemo(() => {
    const plan = buildDayPlan(ws, now)
    return [...plan.today, ...(effort.short && !isLate(now) ? plan.later : [])].find((i) => i.title !== title)
  }, [ws, now, title, effort.short])
  return (
    <Dusk kind="nuit">
      <div className="rise flex flex-1 flex-col justify-center text-center">
        <Mascot mood={next ? 'content' : 'fier'} size={176} accessories={accessories} animate={prefs.animations} className="mx-auto" />
        <h1 className="mt-5 text-[31px] leading-[1.12] font-semibold tracking-[-0.025em]">C’est noté.</h1>
        <p className="mt-2 text-[16px] leading-snug text-muted">{title}{minutes !== null && `, ${formatMinutes(minutes)} au minuteur`}.</p>
        {effort.goal > 0 && effort.done > 0 && !isLate(now) && <p className="mt-2 text-[16px] leading-snug font-medium">{effort.held ? `Objectif de ${formatMinutes(effort.goal)} tenu.` : `${formatMinutes(effort.done)} sur ${formatMinutes(effort.goal)}. On enchaîne.`}</p>}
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
