/** Focus : une mission, un minuteur, rien d'autre. Le temps se compte même si l'iPhone suspend l'application. */
import { ChevronDown, Pause, Play } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { setTaskDone } from '../../data/commands'
import { clearFocus, clockOf, elapsedMs, endLaunch, isForgotten, loadFocus, markLaunched, noteCorrected, noteHint, pauseFocus, resumeFocus, runningMinutes, useFocus, workedMinutes, type FocusTimer } from '../../data/focus-store'
import { useMascotPrefs } from '../../data/jarvis-store'
import { launchesThisWeek, recordLaunch } from '../../data/launch-store'
import { noteSignal } from '../../data/signals'
import { useVoiceState } from '../../data/voice-store'
import { bindPunctuation, formatMinutes, isLate } from '../../domain/dates'
import type { Workspace } from '../../domain/schema'
import { moodOf } from '../../planning/cheer'
import { effortOn } from '../../planning/drive'
import { nextUp } from '../../planning/day-list'
import { buildDayPlan } from '../../planning/engine'
import { beforeStop } from '../../planning/habits'
import { LAUNCH_MS, launchLine } from '../../planning/launch'
import { quitWord } from '../../planning/word'
import { exerciseThread } from '../../relay/threads'
import { AskClaude } from '../chat-link'
import { Mascot } from '../components/Mascot'
import { bigButton, Button, ButtonLink, Meta, Notice } from '../components/primitives'
import { Ring } from '../components/progress-charts'
import { Scene } from '../components/Scene'
import { Speech } from '../components/Speech'
import { useMascot } from '../jarvis'
import { startLabel, useMission } from '../mission'
import { useScreenAwake } from '../awake'
import { ExerciseSheet, SourceNote } from '../practice-sheets'
import { recordCorrected } from '../../pedagogy/practice-service'
import { cueOf, exampleOf, servesOf } from '../../pedagogy/priority'
import { CorrectionHelp, startVariant } from '../correction'
import { GuardReminder } from '../guard-panel'
import { ExampleHelp, hasStatement, StatementFrame } from '../statement'
import { useWorkspace } from '../workspace'

export function FocusScreen() {
  const timer = useFocus()
  const navigate = useNavigate()
  const { ws } = useWorkspace()
  const [done, setDone] = useState<{ title: string; minutes: number | null; exerciseId?: string } | null>(null)
  /** La fiche de l'exercice terminé est ouverte. */
  const [reporting, setReporting] = useState(false)
  /** Le minuteur s'efface avant que le changement d'écran soit affiché : ne pas renvoyer à l'accueil entre-temps. */
  const leaving = useRef(false)
  const leave = (to: string) => {
    leaving.current = true
    navigate(to, { replace: true })
    clearFocus()
  }
  const finish = () => {
    if (!timer) return
    if (exerciseOf(ws, timer)) {
      pauseFocus()
      setReporting(true)
      return
    }
    const minutes = workedMinutes(timer, Date.now())
    const task = ws.tasks.find((t) => `task:${t.id}` === timer.key)
    if (task) void setTaskDone(task, true, minutes)
    setDone({ title: timer.title, minutes })
    clearFocus()
  }
  /** Fiche remplie à la main : la suite s'affiche aussitôt. Une séance guidée enchaîne elle-même. */
  const saved = () => {
    if (!timer) return
    setReporting(false)
    if (timer.back.startsWith('/seance/')) return leave(timer.back)
    const exerciseId = exerciseOf(ws, timer)?.id
    setDone({ title: timer.title, minutes: workedMinutes(timer, Date.now()), ...(exerciseId && { exerciseId }) })
    clearFocus()
  }
  if (leaving.current) return null
  if (timer?.launch) return <Launch key={timer.key} timer={timer} onFinish={finish} onLeave={leave} />
  if (timer) return <Running key={timer.key} timer={timer} reporting={reporting} onFinish={finish} onSaved={saved} onReportClose={() => setReporting(false)} onLeave={leave} />
  if (done) return <Finished {...done} />
  return <Navigate to="/" replace />
}

const exerciseOf = (ws: Workspace, { key }: FocusTimer) => ws.exercises.find((e) => `exercise:${e.id}` === key)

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
function useQuit(timer: FocusTimer, now: number, leave: () => void) {
  const { ws, now: today } = useWorkspace()
  const prefs = useMascotPrefs()
  const { voice } = useVoiceState()
  const [said, setSaid] = useState<string | null>(null)
  const minutes = Math.floor(elapsedMs(timer, now) / 60_000)
  /** Rien à redire (objectif tenu, jour difficile, tard) : cet arrêt n'apprend rien, il n'est pas noté. */
  const objection = quitWord(ws, today, prefs.demand, voice, { extra: runningMinutes(timer, now) })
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

/**
 * Les cinq premières minutes : un compte à rebours, un seul geste à faire, pas de bouton pause.
 * Rien n'oblige à attendre la fin : continuer ou terminer est possible à tout moment, au même endroit.
 * Quitter Majorant arrête le compte ; revenir le relance. Si l'iPhone n'a pas accepté de garder
 * l'écran allumé, il s'éteindra tout seul : le temps continue alors de compter.
 */
const BACK_MS = 15_000
function Launch({ timer, onFinish, onLeave }: { timer: FocusTimer; onFinish: () => void; onLeave: (to: string) => void }) {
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
  const exercise = exerciseOf(ws, timer)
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
  const count = useCallback(() => {
    if (markLaunched()) recordLaunch(today)
  }, [today])
  useEffect(() => {
    if (reached) count()
  }, [reached, count])
  useEffect(() => {
    if (abandoned) onLeave('/')
  }, [abandoned]) // eslint-disable-line react-hooks/exhaustive-deps

  const mood = moodOf(ws, today)
  const line = left !== null && !reached && elapsed - left < BACK_MS ? 'Te revoilà. Le compte t’a attendu, on reprend.' : launchLine(elapsed, today, prefs.humor, mood)
  const week = reached ? launchesThisWeek(today) : 0
  const quit = useQuit(timer, now, () => onLeave('/'))
  /** Arrêter avant la fin : ce qu'il reste, dit une fois. */
  const [short, setShort] = useState<string | null>(null)
  const said = quit.said ?? short
  const stop = () => {
    if (reached && !short) return quit.ask()
    if (!short) return setShort(`Plus que ${clockOf(LAUNCH_MS - elapsed)}. Tu arrêtes quand même ?`)
    if (quit.demanding) noteSignal({ kind: 'arret', stayed: false, minutes: Math.floor(elapsed / 60_000) })
    onLeave('/')
  }
  const stay = () => {
    quit.stay()
    setShort(null)
  }
  const goOn = () => {
    count()
    if (continues) endLaunch()
    else onLeave(timer.back)
  }
  const finish = () => {
    count()
    endLaunch()
    onFinish()
  }
  const compact = exercise !== undefined && hasStatement(exercise)
  const share = Math.min(1, elapsed / LAUNCH_MS)
  const clock = (
    <p role="timer" aria-label={reached ? 'Cinq minutes faites' : `Temps restant : ${clockOf(LAUNCH_MS - elapsed)}`} className="text-[52px] leading-none font-semibold tracking-[-0.03em] tabular-nums">
      {reached ? '5:00' : clockOf(Math.ceil((LAUNCH_MS - elapsed) / 1000) * 1000)}
    </p>
  )
  const heading = reached ? (prefs.demand > 1 ? 'C’est lancé. On continue.' : 'C’est lancé. On continue ?') : timer.first
  return (
    <Dusk kind="crepuscule" fit={compact}>
      {compact ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <p className="mt-1 line-clamp-2 text-[15px] leading-snug break-words">{bindPunctuation(timer.title)}</p>
          <div className="mt-3 flex shrink-0 items-center justify-between gap-4">
            {clock}
            <Ring value={share} size={56} stroke={6} tone="soir" />
          </div>
          <h1 className="mt-2 text-[18px] leading-snug font-semibold">{heading}{reached && week > 1 && <span className="font-normal"> {week} départs cette semaine.</span>}</h1>
          <StatementFrame exercise={exercise} clock={reached ? '5:00' : clockOf(LAUNCH_MS - elapsed)} />
        </div>
      ) : (
      <div className="flex flex-1 flex-col items-center justify-center py-3 text-center">
        <p className="max-w-md text-[15px] leading-snug text-balance break-words">{bindPunctuation(timer.title)}</p>
        <div className="mt-5">
          <Ring value={share} size={196} stroke={10} tone="soir">{clock}</Ring>
        </div>
        <h1 className="mt-5 max-w-md text-[23px] leading-tight font-semibold tracking-[-0.015em] text-balance">{heading}</h1>
        {reached && week > 1 && <p className="mt-2 text-[16px]">{week} départs menés au bout cette semaine.</p>}
        {!reached && timer.points && timer.points.length > 0 && (
          <ul className="mt-3 w-full list-disc space-y-1.5 rounded-2xl bg-surface py-3 pr-4 pl-8 text-left text-[16px] leading-snug marker:text-accent">
            {timer.points.map((point) => <li key={point}>{point}</li>)}
          </ul>
        )}
        {exercise && <SourceNote item={exercise} className="mt-4" />}
      </div>
      )}
      <Aside compact={compact} mascot={<Mascot mood={said ? 'decu' : reached ? 'fete' : 'determine'} posture={reached ? 'debout' : 'lecture'} size={compact ? SMALL : 124} big={!compact && reached && !said && prefs.intensity > 1} animate={prefs.animations} />}>
        {prefs.frequency !== 'silencieux' && bindPunctuation(said ?? line)}
      </Aside>
      <div className={`flex shrink-0 gap-2 ${compact ? '*:min-h-12' : '*:min-h-14'}`}>
        <Button className={said ? 'flex-1 px-3 text-[15px]' : 'px-3'} onClick={stop}>{said ? 'Arrêter quand même' : 'Arrêter'}</Button>
        {continues && !said && <Button className="flex-1 px-3" onClick={finish}>J’ai fini</Button>}
        <Button variant="primary" className="flex-1 px-3 text-[17px] whitespace-nowrap" onClick={said ? stay : goOn}>{said ? 'Je reste' : timer.points && timer.points.length > 0 && !continues ? 'Comparer et continuer' : 'Je continue'}</Button>
      </div>
    </Dusk>
  )
}

interface RunningProps {
  timer: FocusTimer
  reporting: boolean
  onFinish: () => void
  onSaved: () => void
  onReportClose: () => void
  onLeave: (to: string) => void
}
function Running({ timer, reporting, onFinish, onSaved, onReportClose, onLeave }: RunningProps) {
  const { ws, today } = useWorkspace()
  const prefs = useMascotPrefs()
  const running = timer.startedAt !== null
  const now = Math.max(useClock(running), timer.startedAt ?? 0)
  useScreenAwake(running)

  const id = timer.key.slice(timer.key.indexOf(':') + 1)
  const exercise = exerciseOf(ws, timer)
  const elapsed = elapsedMs(timer, now)
  const target = timer.minutes === null ? null : timer.minutes * 60_000
  const over = target !== null && elapsed > target
  const forgotten = isForgotten(timer, now)

  /** Il a lu le corrigé et n'a rien rendu : l'exercice est noté ainsi, la variante prend le relais. */
  const keepTrace = () => {
    if (exercise && timer.corrected) void recordCorrected(exercise, workedMinutes(timer, now), today)
  }
  const stop = () => {
    keepTrace()
    onLeave(timer.back)
  }
  const quit = useQuit(timer, now, stop)
  const minute = Math.floor(elapsed / 60_000)
  /** Juste avant le moment où il lâche d'habitude, Jarvis passe devant. */
  const warning = useMemo(() => beforeStop(ws, today, minute), [ws, today, minute])
  const line = quit.said ?? (running && quit.demanding && prefs.frequency !== 'silencieux' ? warning : null)
  /** Avec un énoncé, il est l'essentiel : tout le reste se réduit pour qu'il tienne à l'écran. */
  const compact = exercise !== undefined && hasStatement(exercise)
  const long = elapsed >= 3_600_000
  const clock = (
    <p role="timer" aria-label={`Temps écoulé : ${clockOf(elapsed)}`} className={`leading-none font-semibold tracking-[-0.03em] tabular-nums ${compact ? 'text-[48px]' : long ? 'mt-4 text-[60px]' : 'mt-4 text-[76px]'}`}>
      {clockOf(elapsed)}
    </p>
  )
  const aim = !running ? 'En pause' : target === null ? 'Sans durée visée' : over ? `${formatMinutes(timer.minutes!)} visées, dépassées. Termine ta ligne.` : `sur ${formatMinutes(timer.minutes!)}`
  const icon = compact ? 24 : 34
  const serves = exercise && servesOf(exercise, ws.skills)
  const example = exercise && exampleOf(exercise, ws.skills)
  const help = exercise?.solution && !exercise.final ? (
    <CorrectionHelp exercise={exercise} cue={cueOf(exercise, ws.skills)} elapsed={elapsed} seen={timer.corrected === true} onSee={noteCorrected} onVariant={(variant) => { keepTrace(); startVariant(variant, timer.back) }} />
  ) : example && <ExampleHelp example={example} cue={cueOf(exercise, ws.skills)} elapsed={elapsed} seen={timer.hint === true} onSee={noteHint} />
  const pause = (
    <Ring value={target === null ? 0 : elapsed / target} size={compact ? 72 : 116} stroke={compact ? 5 : 6} tone="soir">
      <button type="button" aria-label={running ? 'Pause' : 'Continuer'} onClick={() => (running ? pauseFocus() : resumeFocus())} className={`grid place-items-center rounded-full bg-white text-[#a83a13] active:opacity-80 ${compact ? 'size-[52px]' : 'size-[84px]'}`}>
        {running ? <Pause size={icon} fill="currentColor" strokeWidth={0} aria-hidden /> : <Play size={icon} fill="currentColor" strokeWidth={0} aria-hidden className="ml-1" />}
      </button>
    </Ring>
  )

  return (
    <Dusk kind="crepuscule" fit={compact}>
      <div className="flex shrink-0 items-center justify-between gap-1">
        <Link to={timer.back} aria-label="Réduire, le minuteur continue" className="-ml-2 grid size-11 place-items-center">
          <ChevronDown size={26} aria-hidden />
        </Link>
        {compact && <h1 className="line-clamp-3 min-w-0 flex-1 text-center text-[16px] leading-tight font-semibold text-balance break-words">{bindPunctuation(timer.title)}</h1>}
        {/* Épreuve finale : seul, comme en devoir. */}
        {exercise?.final ? <span className="size-11 shrink-0" /> : <AskClaude icon thread={exercise ? exerciseThread(exercise, ws.chapters.some((c) => c.id === exercise.chapterId && c.status === 'connu')) : `tache:${id}`} about={timer.title} className="-mr-2" />}
      </div>

      {compact ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="mt-2 flex shrink-0 items-center justify-between gap-4">
            <div className="min-w-0">
              {clock}
              <p className="mt-1.5 text-[15px] leading-snug">{aim}</p>
              {serves && <p className="truncate text-[13px] text-muted">{serves}</p>}
            </div>
            {pause}
          </div>
          <StatementFrame exercise={exercise} clock={clockOf(elapsed)} />
          {help}
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center py-3 text-center">
          <h1 className={`max-w-md font-semibold tracking-[-0.01em] text-balance break-words ${timer.title.length > 60 ? 'text-[17px] leading-snug' : 'text-[20px] leading-tight'}`}>{bindPunctuation(timer.title)}</h1>
          {clock}
          <p className="mt-2.5 text-[16px]">{aim}</p>
          {serves && <p className="mt-1 text-[14px] text-muted">{serves}</p>}
          <div className="mt-6">{pause}</div>
          {exercise && <SourceNote item={exercise} className="mt-5" />}
          {help}
        </div>
      )}

      <Aside compact={compact} mascot={<Mascot mood={quit.said ? 'decu' : running ? 'concentre' : 'neutre'} posture="lecture" size={compact ? SMALL : 132} animate={prefs.animations} />}>
        {line ? bindPunctuation(line) : timer.method}
      </Aside>
      {forgotten && <div className="mb-3"><Notice>Ce minuteur tourne depuis plus de trois heures : sa durée ne sera pas notée.</Notice></div>}
      <div className={`flex shrink-0 gap-2 ${compact ? '*:min-h-12' : '*:min-h-14'}`}>
        <Button className={`flex-1 ${quit.said ? 'text-[15px]' : 'text-[17px]'}`} onClick={quit.ask}>{quit.said ? 'Arrêter quand même' : 'Arrêter'}</Button>
        {quit.said
          ? <Button variant="primary" className="flex-1 text-[17px]" onClick={() => { resumeFocus(); quit.stay() }}>Je reste</Button>
          : <Button variant="primary" className="flex-[2] text-[17px]" onClick={onFinish}>{exercise ? 'J’ai fini' : 'Terminer'}</Button>}
      </div>
      {timer.guard && <GuardReminder />}
      {reporting && exercise && (
        <ExerciseSheet
          exercise={exercise}
          minutes={workedMinutes(timer, now)}
          helped={timer.corrected ? 'corrige' : timer.hint ? 'indice' : null}
          onSaved={onSaved}
          onSent={onLeave}
          onClose={onReportClose}
        />
      )}
    </Dusk>
  )
}

/** Jarvis à côté d'un énoncé : présent, sans prendre la place du travail. */
const SMALL = 56

/** Jarvis et sa bulle, sous le chrono. */
function Aside({ compact, mascot, children }: { compact: boolean; mascot: ReactNode; children: ReactNode }) {
  return (
    <div className={`flex shrink-0 gap-3 ${compact ? 'my-2.5 items-center' : 'mb-3 items-end'}`}>
      {mascot}
      {children && <Speech className={`min-w-0 flex-1 ${compact ? '[&_p]:text-[14px]' : 'mb-7'}`}><p aria-live="polite">{children}</p></Speech>}
    </div>
  )
}

/** Plein écran nocturne, dans les deux thèmes. `fit` : ne dépasse jamais l'écran, l'énoncé prend la place qui reste. */
export function Dusk({ kind, fit = false, children }: { kind: 'crepuscule' | 'nuit'; fit?: boolean; children: ReactNode }) {
  return (
    <main className={`nuit relative isolate flex w-full flex-1 flex-col ${fit ? 'min-h-0' : ''}`}>
      <div className="scene-band absolute inset-0 -z-10 overflow-hidden"><Scene kind={kind} tall /></div>
      <div className={`mx-auto flex w-full max-w-xl flex-1 flex-col px-5 pt-[calc(var(--safe-top)+0.75rem)] pb-[calc(env(safe-area-inset-bottom)+1.25rem)] ${fit ? 'min-h-0' : ''}`}>{children}</div>
    </main>
  )
}

/** Fin d'une tâche ou d'un exercice : la suite est à un appui, s'arrêter aussi. */
function Finished({ title, minutes, exerciseId }: { title: string; minutes: number | null; exerciseId?: string }) {
  const { ws, now, today } = useWorkspace()
  const mission = useMission()
  const { reaction, accessories, prefs } = useMascot('accueil')
  const effort = useMemo(() => effortOn(ws, today, prefs.demand), [ws, today, prefs.demand])
  // La tâche terminée quitte le programme un instant après l'écriture en base.
  // Programme vidé mais objectif loin : la suite se prend dans ce qui pouvait attendre.
  const next = useMemo(() => {
    if (exerciseId) return nextUp(ws, now, exerciseId)
    const plan = buildDayPlan(ws, now)
    return [...plan.today, ...(effort.short && !isLate(now) ? plan.later : [])].find((i) => i.title !== title)
  }, [ws, now, title, exerciseId, effort.short])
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
