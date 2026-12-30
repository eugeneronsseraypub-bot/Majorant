/** Départ : dix secondes pour prendre une feuille, puis cinq minutes qui démarrent seules. Rien à choisir. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { startFocus, useFocus } from '../../data/focus-store'
import { useMascotPrefs } from '../../data/jarvis-store'
import { launchedOn, useLaunches, wantsGuard } from '../../data/launch-store'
import { noteSignal } from '../../data/signals'
import { useVoiceState } from '../../data/voice-store'
import { useRelayLink } from '../../data/relay-db'
import { tasks as taskRepository } from '../../data/repositories'
import { bindPunctuation } from '../../domain/dates'
import { homeCards } from '../../planning/day-list'
import { buildDayPlan } from '../../planning/engine'
import { quitWord } from '../../planning/word'
import { isCold, isLaunchTime, launchTarget } from '../../planning/launch'
import { Mascot } from '../components/Mascot'
import { bigButton, Button } from '../components/primitives'
import { Sheet } from '../components/Sheet'
import { Speech } from '../components/Speech'
import { GuardPanel } from '../guard-panel'
import { useWorkspace } from '../workspace'
import { Dusk } from './FocusScreen'

const COUNT = 10
/** Trois appuis sur le bouton latéral demandent un peu plus de temps. */
const GUARD_COUNT = 20

/** Arrivée par une notification : le départ si c'est l'heure et que rien n'est commencé, sinon l'accueil. */
export function NotificationEntry() {
  const { ws, now, today } = useWorkspace()
  const launches = useLaunches()
  const timer = useFocus()
  const link = useRelayLink()
  // Lecture en cours de la connexion : attendre avant de choisir.
  if (link === undefined) return null
  if (timer) return <Navigate to="/focus" replace />
  const cold = isCold(launchedOn(today, launches), buildDayPlan(ws, now).doneMinutes)
  return <Navigate to={cold && isLaunchTime(now, link?.reminder?.time ?? null) ? '/depart' : '/'} replace />
}

export function LaunchScreen() {
  const { ws, now, today } = useWorkspace()
  const navigate = useNavigate()
  const prefs = useMascotPrefs()
  const guard = wantsGuard(useLaunches())
  const wanted = (useLocation().state as { key?: string } | null)?.key
  const plan = useMemo(() => buildDayPlan(ws, now), [ws, now])
  const queue = [...plan.today, ...plan.later]
  // L'accueil propose parfois une séance que la liste du jour n'a plus la place de contenir.
  const item = queue.find((i) => i.key === wanted) ?? homeCards(ws, now).flatMap((c) => c.items).find((i) => !wanted || i.key === wanted) ?? queue[0]
  const [left, setLeft] = useState(guard ? GUARD_COUNT : COUNT)
  const [help, setHelp] = useState(false)
  /** Ce que Jarvis répond à « Pas maintenant ». Le compte s'arrête : partir reste possible. */
  const [dodge, setDodge] = useState<string | null>(null)
  const { voice } = useVoiceState()
  const gone = useRef(false)

  const start = useCallback(() => {
    if (!item || gone.current) return
    gone.current = true
    if (dodge) noteSignal({ kind: 'report', text: dodge, stayed: true })
    startFocus({ ...launchTarget(ws, item, today), launch: true })
    if (item.source === 'task' && !item.inProgress) void taskRepository.update(item.refId, { status: 'en_cours' })
    navigate('/focus', { replace: true })
  }, [item, navigate, today, ws, dodge])

  useEffect(() => {
    if (help || dodge) return
    if (left <= 0) {
      start()
      return
    }
    const timer = setTimeout(() => setLeft((n) => n - 1), 1000)
    return () => clearTimeout(timer)
  }, [left, help, dodge, start])

  if (!item) return <Navigate to="/" replace />
  return (
    <Dusk kind="crepuscule">
      <div className="flex flex-1 flex-col items-center justify-center py-4 text-center">
        <p className="text-[16px] font-medium">{bindPunctuation(item.title)}</p>
        <p role="timer" aria-label={`Départ dans ${left} secondes`} className="mt-3 text-[112px] leading-none font-semibold tracking-[-0.04em] tabular-nums">{left}</p>
        <h1 className="mt-3 text-[26px] leading-tight font-semibold tracking-[-0.02em]">Prends une feuille et un stylo.</h1>
        <p className="mt-2 max-w-sm text-[16px] leading-snug text-balance">
          {guard ? 'Trois appuis sur le bouton latéral, puis Démarrer : l’iPhone reste ici.' : 'Pose l’iPhone à côté, Majorant à l’écran.'}
        </p>
      </div>
      <div className="mb-4 flex items-end gap-3">
        <Mascot mood={dodge ? 'decu' : 'determine'} posture="debout" size={132} big={prefs.intensity === 3} animate={prefs.animations} />
        {prefs.frequency !== 'silencieux' && <Speech className="mb-8 min-w-0 flex-1"><p aria-live="polite">{bindPunctuation(dodge ?? (prefs.demand > 1 ? 'Cinq minutes pour entrer dedans. Ensuite, on ne lâche plus.' : 'Cinq minutes. Après, tu as le droit d’arrêter.'))}</p></Speech>}
      </div>
      <div className="space-y-2">
        <Button variant="primary" className={bigButton} onClick={start}>C’est bon, on y va</Button>
        <div className="flex gap-2">
          <Button className="flex-1 px-3" onClick={() => {
            const line = dodge ? null : quitWord(ws, now, prefs.demand, voice, { dodge: true })
            if (line && prefs.frequency !== 'silencieux') setDodge(line)
            else {
              if (dodge) noteSignal({ kind: 'report', text: dodge, stayed: false })
              navigate('/', { replace: true })
            }
          }}>{dodge ? 'Repousser quand même' : 'Pas maintenant'}</Button>
          {!guard && !dodge && <Button className="flex-1 px-3 whitespace-nowrap" onClick={() => setHelp(true)}>Bloquer l’iPhone</Button>}
        </div>
      </div>
      {help && (
        <Sheet title="Bloquer l’iPhone" onClose={() => setHelp(false)}>
          <GuardPanel />
        </Sheet>
      )}
    </Dusk>
  )
}
