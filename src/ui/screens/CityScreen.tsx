/** La ville : le dessin en plein écran, les réserves en haut, ce qui attend une décision en bas. */
import { Anvil, ChevronLeft, Cog, Coins, Gift, House, ScrollText, Smile, TrainFront, Users, Wheat, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { foundCity, settleCity, type Chief } from '../../data/city-journal'
import { markReport, reportSeen, spendTime } from '../../data/city-visit-store'
import { useFocus } from '../../data/focus-store'
import { useMascotPrefs } from '../../data/jarvis-store'
import { buildingLabels } from '../../domain/city-labels'
import { cityOf, type City } from '../../planning/city'
import { storeOf } from '../../planning/city-sim'
import { alertsOf, sceneOf, showcase, type Place } from '../../planning/city-view'
import { CityCanvas } from '../city/CityCanvas'
import type { Hit } from '../city/engine'
import { ChestPanel, CityPanel, DutiesPanel, ForgottenPanel, NightPanel, PlotPanel, TradePanel } from '../city/panels'
import { bigButton, Button, ButtonLink } from '../components/primitives'
import { Sheet } from '../components/Sheet'
import { useWorkspace } from '../workspace'

type Panel = Place | 'nuit' | 'oubli' | 'pause'

const INSETS = { top: 116, bottom: 150 }
const WIDE = 768
/** Le temps passé se compte par tranches, écran allumé seulement. */
const TICK_SECONDS = 15

const calmMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

export default function CityScreen() {
  const { ws, now } = useWorkspace()
  const prefs = useMascotPrefs()
  const timer = useFocus()
  const still = !prefs.animations || calmMotion()
  const city = useMemo(() => cityOf(ws, now, prefs.demand), [ws, now, prefs.demand])

  // Les journées qu'on ne peut plus compléter sont gardées telles quelles.
  const settled = useRef('')
  const due = city?.toSettle.map((d) => d.date).join() ?? ''
  useEffect(() => {
    if (due === '' || due === settled.current) return
    settled.current = due
    void settleCity({ ws, demand: prefs.demand }).catch(() => undefined)
  }, [due, ws, prefs.demand])

  if (!city) return <Founding still={still} now={now} />
  if (timer) return <Closed city={city} now={now} />
  return <Open city={city} still={still} chief={{ ws, demand: prefs.demand }} />
}

function Frame({ canvas, children }: { canvas: ReactNode; children: ReactNode }) {
  return (
    <main className="ville relative min-h-0 flex-1 overflow-hidden">
      {canvas}
      <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">{children}</div>
    </main>
  )
}
function Back() {
  return (
    <Link to="/progression" aria-label="Retour" className="pointer-events-auto grid size-11 shrink-0 place-items-center rounded-full bg-bg/80 text-accent">
      <ChevronLeft size={24} aria-hidden />
    </Link>
  )
}
const topPad = 'px-3 pt-[calc(var(--safe-top)+0.5rem)]'
const bottomPad = 'px-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]'
const curtain = 'bg-[linear-gradient(transparent,var(--bg)_38%)] pt-24 text-center'

function Founding({ still, now }: { still: boolean; now: Date }) {
  const scene = useMemo(showcase, [])
  const [busy, setBusy] = useState(false)
  return (
    <Frame canvas={<CityCanvas scene={scene} now={now} still={still} insets={{ top: 40, bottom: 260 }} />}>
      <div className={topPad}><Back /></div>
      <div className={`${bottomPad} ${curtain} pointer-events-auto`}>
        <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.02em]">La Cité des machines</h1>
        <p className="mx-auto mt-2 mb-5 max-w-sm text-[17px]">Ton travail noté fait la vapeur. La vapeur fait tourner la ville. Le reste, c’est toi qui décides.</p>
        <Button variant="primary" className={`mx-auto max-w-sm ${bigButton}`} disabled={busy} onClick={() => { setBusy(true); void foundCity().finally(() => setBusy(false)) }}>Fonder ma ville</Button>
      </div>
    </Frame>
  )
}

/** Un chrono tourne : la ville se regarde, elle ne se dirige pas. */
function Closed({ city, now }: { city: City; now: Date }) {
  const scene = useMemo(() => ({ ...sceneOf(city), bubbles: [] }), [city])
  return (
    <Frame canvas={<CityCanvas scene={scene} now={now} still insets={{ top: 40, bottom: 220 }} />}>
      <div className={topPad}><Back /></div>
      <div className={`${bottomPad} ${curtain} pointer-events-auto`}>
        <h1 className="mb-4 text-[24px] leading-tight font-semibold">La ville rouvre quand ton chrono s’arrête.</h1>
        <ButtonLink to="/focus" variant="primary" className={`mx-auto max-w-sm ${bigButton}`}>Reprendre le travail</ButtonLink>
      </div>
    </Frame>
  )
}

function Open({ city, still, chief }: { city: City; still: boolean; chief: Chief }) {
  const { now, today } = useWorkspace()
  const navigate = useNavigate()
  const scene = useMemo(() => sceneOf(city), [city])
  const alerts = useMemo(() => alertsOf(city), [city])
  const report = city.game.state.report
  const [panel, setPanel] = useState<Panel | null>(() => (report && !reportSeen(report.date) ? 'nuit' : null))
  const close = () => setPanel(null)
  const { state, day } = city.game

  // Dix minutes par jour : c'est le temps que l'étudiant s'est fixé.
  useEffect(() => {
    const clock = setInterval(() => {
      if (document.visibilityState === 'visible' && spendTime(today, TICK_SECONDS)) setPanel('pause')
    }, TICK_SECONDS * 1000)
    return () => clearInterval(clock)
  }, [today])

  const onHit = (hit: Hit) => {
    if (hit?.kind === 'plot') setPanel({ plot: hit.plot })
    else if (hit?.kind === 'place') setPanel('ville')
    else if (hit?.kind === 'bubble') setPanel(hit.plot !== null ? { plot: hit.plot } : hit.icon === 'coffre' ? 'coffre' : 'devoirs')
  }
  const plot = panel !== null && typeof panel === 'object' ? panel.plot : null
  const covered = plot !== null && window.innerWidth < WIDE ? Math.round(window.innerHeight * 0.58) : 0
  const first = alerts[0]
  const closed = Math.ceil(city.plots / 4) * 4

  return (
    <Frame canvas={<CityCanvas scene={scene} now={now} still={still} selected={plot} covered={covered} insets={INSETS} onHit={onHit} />}>
      <header className={topPad}>
        <h1 className="sr-only">Ma ville</h1>
        <div className="flex items-start gap-2">
          <Back />
          <button type="button" aria-label="Voir l’état de la ville" onClick={() => setPanel('ville')} className="pointer-events-auto min-w-0 max-w-md flex-1 rounded-2xl bg-bg/80 px-3 py-2 text-left">
            <span className="grid grid-cols-4 gap-x-2">
              <Stock icon={Coins} label={plural(state.coins, 'pièce')} value={state.coins} />
              <Stock icon={Anvil} label="de métal" value={state.metal} full={state.metal >= storeOf(state)} />
              <Stock icon={Wheat} label="vivres" value={state.vivres} full={state.vivres >= storeOf(state)} low={state.vivres < state.people && day.goal > 0} />
              <Stock icon={Cog} label={plural(state.gears, 'engrenage')} value={state.gears} />
            </span>
            <span className="mt-1.5 flex items-center gap-3">
              <Stock icon={Users} label={plural(state.people, 'habitant')} value={state.people} />
              <Stock icon={Smile} label="de confiance" value={Math.round(state.trust)} low={state.trust < 35} />
              <span aria-hidden className="h-1.5 flex-1 overflow-hidden rounded-full bg-sunken"><span className={`block h-full rounded-full ${state.trust < 35 ? 'bg-danger' : 'bg-gain'}`} style={{ width: `${state.trust}%` }} /></span>
            </span>
          </button>
        </div>
      </header>

      {/* Les terrains, pour qui ne voit pas le dessin ou joue au clavier. */}
      <ul className="absolute top-32 left-3">
        {Array.from({ length: closed }, (_, n) => {
          const built = state.plots.find((p) => p.n === n)
          const words = built ? `${buildingLabels[built.kind].name}, niveau ${built.level}${built.wear >= 100 ? ', en panne' : ''}` : n < city.plots ? 'libre' : 'fermé'
          return <li key={n}><button type="button" onClick={() => setPanel({ plot: n })} className="pointer-events-auto sr-only focus:not-sr-only focus:rounded-full focus:bg-bg focus:px-4 focus:py-2">Terrain {n + 1} : {words}</button></li>
        })}
      </ul>

      <div className={`mx-auto w-full max-w-lg ${bottomPad}`}>
        {first && (
          <button type="button" onClick={() => setPanel(first.go)} className={`pointer-events-auto mb-2.5 flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl px-4 text-left text-[16px] font-semibold ${first.urgent ? 'bg-danger text-[#2b0713]' : 'fill'}`}>
            <span className="min-w-0">{first.text}</span>
            {alerts.length > 1 && <span className="shrink-0 text-[15px] font-medium">et {alerts.length - 1} autre{alerts.length > 2 ? 's' : ''}</span>}
          </button>
        )}
        <nav aria-label="Ville" className="pointer-events-auto grid grid-cols-4 rounded-2xl bg-bg/90 p-1">
          <Tool icon={House} label="Ma ville" onClick={() => setPanel('ville')} />
          <Tool icon={ScrollText} label="Devoirs" dot={alerts.some((a) => a.go === 'devoirs')} onClick={() => setPanel('devoirs')} />
          <Tool icon={TrainFront} label="Échanges" onClick={() => setPanel('commerce')} />
          <Tool icon={Gift} label="Coffre" dot={city.chests.length > 0} onClick={() => setPanel('coffre')} />
        </nav>
      </div>

      <div className="pointer-events-auto absolute">
        {plot !== null && <PlotPanel key={plot} city={city} chief={chief} plot={plot} onClose={close} />}
        {panel === 'devoirs' && <DutiesPanel city={city} chief={chief} onClose={close} />}
        {panel === 'commerce' && <TradePanel city={city} chief={chief} onClose={close} />}
        {panel === 'coffre' && <ChestPanel city={city} chief={chief} onClose={close} />}
        {panel === 'ville' && <CityPanel city={city} chief={chief} onClose={close} onForgotten={() => setPanel('oubli')} />}
        {panel === 'oubli' && <ForgottenPanel today={today} onClose={close} />}
        {panel === 'nuit' && report && <NightPanel city={city} onClose={() => { markReport(report.date); close() }} />}
        {panel === 'pause' && (
          <Sheet clear title="Dix minutes" onClose={close}>
            <p className="mb-5 text-center text-[19px] font-semibold">La ville tourne sans toi. {day.goal > day.minutes ? 'Elle attend surtout ta vapeur.' : 'À demain.'}</p>
            <div className="grid gap-2.5">
              <Button variant="primary" className={bigButton} onClick={() => navigate('/')}>{day.goal > day.minutes ? 'Aller travailler' : 'Quitter la ville'}</Button>
              <Button variant="ghost" className="w-full" onClick={close}>Rester un peu</Button>
            </div>
          </Sheet>
        )}
      </div>
    </Frame>
  )
}

const plural = (n: number, word: string) => (Math.floor(n) > 1 ? `${word}s` : word)
function Stock({ icon: Icon, label, value, full = false, low = false }: { icon: LucideIcon; label: string; value: number; full?: boolean; low?: boolean }) {
  return (
    <span className={`flex min-w-0 items-center gap-1.5 text-[15px] font-semibold tabular-nums ${low ? 'text-danger' : full ? 'text-gold' : ''}`}>
      <Icon size={17} aria-hidden className={low ? '' : 'text-accent'} />
      {Math.floor(value).toLocaleString('fr-FR')}
      <span className="sr-only">{label}{full && ', réserve pleine'}</span>
    </span>
  )
}
function Tool({ icon: Icon, label, dot = false, onClick }: { icon: LucideIcon; label: string; dot?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="relative flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-xl text-[12px] font-medium active:bg-sunken">
      <span className="relative"><Icon size={22} aria-hidden className="text-accent" />{dot && <span aria-hidden className="absolute -top-0.5 -right-1.5 size-2.5 rounded-full bg-danger" />}</span>
      {label}
    </button>
  )
}
