/** La ville : le dessin en plein écran, les réserves en haut, ce qui attend une décision en bas. */
import { Anvil, ChevronLeft, Cog, Coins, Flame, Gift, House, ScrollText, Smile, TrainFront, Users, Wheat, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { foundCity, settleCity, type Chief } from '../../data/city-journal'
import { markRank, markReport, rankSeen, reportSeen, spendTime } from '../../data/city-visit-store'
import { useFocus } from '../../data/focus-store'
import { useMascotPrefs } from '../../data/jarvis-store'
import { buildingLabels } from '../../domain/city-labels'
import { cityOf, type City } from '../../planning/city'
import { rankProgress } from '../../planning/city-rank'
import { MANY_READY, streakBonus } from '../../planning/city-rules'
import { storeOf } from '../../planning/city-sim'
import { alertsOf, sceneOf, showcase, type Place } from '../../planning/city-view'
import { CityCanvas, type CityEffects } from '../city/CityCanvas'
import type { Hit } from '../city/engine'
import { Pops, useHarvest, useRolling } from '../city/harvest'
import { ChestPanel, CityPanel, DutiesPanel, NightPanel, PlotPanel, RankPanel, TradePanel } from '../city/panels'
import { bigButton, Button, ButtonLink } from '../components/primitives'
import { Sheet } from '../components/Sheet'
import { ForgottenPanel } from '../work-time'
import { useWorkspace } from '../workspace'

type Panel = Exclude<Place, 'recolte'> | 'nuit' | 'oubli' | 'pause' | 'niveau'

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

  // Une seule toile pour les trois états : fonder la ville ou lancer un chrono ne recharge rien.
  const [panel, setPanel] = useState<Panel | null>(() => (city?.game.state.report && !reportSeen(city.game.state.report.date) ? 'nuit' : null))
  const [blind, setBlind] = useState(false)
  const phase = !city ? 'fondation' : timer ? 'fermee' : 'ouverte'
  const chief = useMemo<Chief>(() => ({ ws, demand: prefs.demand }), [ws, prefs.demand])
  const place = useRef<HTMLElement>(null)
  const effects = useRef<CityEffects>(null)
  const harvest = useHarvest(city, chief, (r) => {
    const box = place.current!.getBoundingClientRect()
    const counter = (good: string): [number, number] => {
      const at = place.current!.querySelector(`[data-reserve="${good}"]`)?.getBoundingClientRect()
      return at ? [at.left - box.left + 9, at.top - box.top + at.height / 2] : [box.width / 2, 0]
    }
    return effects.current?.burst(r.plot, r, { coins: counter('coins'), metal: counter('metal') }) ?? null
  })
  const { taken } = harvest
  const scene = useMemo(() => {
    if (!city) return showcase()
    return phase === 'fermee' ? { ...sceneOf(city), bubbles: [] } : sceneOf(city, taken)
  }, [city, phase, taken])

  // Un nouveau niveau se fête une fois, dès que l'écran est libre.
  const rank = city?.game.state.rank ?? 1
  useEffect(() => {
    if (phase !== 'ouverte' || panel !== null) return
    // Une ville refondée repart du premier niveau.
    if (rank < rankSeen()) markRank(rank)
    if (rank <= rankSeen()) return
    setPanel('niveau')
    effects.current?.celebrate()
  }, [phase, panel, rank])
  const show = (next: Panel | null) => {
    harvest.flush()
    setPanel(next)
  }

  const onHit = (hit: Hit) => {
    if (phase !== 'ouverte') return
    const broken = hit?.kind === 'bubble' && hit.icon === 'panne'
    // Plein, un bâtiment se vide d'abord ; vide, il s'ouvre.
    if (hit && 'plot' in hit && hit.plot !== null && !broken && harvest.take(hit.plot)) return
    harvest.flush()
    if (hit?.kind === 'plot') setPanel({ plot: hit.plot })
    else if (hit?.kind === 'place') setPanel('ville')
    else if (hit?.kind === 'bubble') setPanel(hit.plot !== null ? { plot: hit.plot } : hit.icon === 'coffre' ? 'coffre' : 'devoirs')
  }
  const plot = phase === 'ouverte' && panel !== null && typeof panel === 'object' ? panel.plot : null
  const covered = plot !== null && window.innerWidth < WIDE ? Math.round(window.innerHeight * 0.58) : 0

  return (
    <main ref={place} className="ville relative min-h-0 flex-1 overflow-hidden">
      {!blind && <CityCanvas effects={effects} scene={scene} now={now} still={still || phase === 'fermee'} selected={plot} covered={covered} insets={phases[phase]} onHit={onHit} onBlind={() => setBlind(true)} />}
      <div className={`pointer-events-none absolute inset-0 flex flex-col justify-between ${blind ? 'overflow-y-auto' : ''}`}>
        {phase === 'fondation' ? <Founding />
          : phase === 'fermee' ? <Closed />
          : <Open city={city!} chief={chief} panel={panel} setPanel={show} still={still} full={harvest.ready.length} onTakeAll={harvest.takeAll} onRetry={blind ? () => setBlind(false) : undefined} />}
      </div>
      <Pops pops={harvest.pops} told={harvest.told} onEnd={harvest.drop} />
    </main>
  )
}
/** Place prise par les boutons, en haut et en bas. */
const phases = { fondation: { top: 40, bottom: 260 }, fermee: { top: 40, bottom: 220 }, ouverte: { top: 116, bottom: 150 } }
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

function Founding() {
  const [busy, setBusy] = useState(false)
  return (
    <>
      <div className={topPad}><Back /></div>
      <div className={`${bottomPad} ${curtain} pointer-events-auto`}>
        <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.02em]">La Cité des machines</h1>
        <p className="mx-auto mt-2 mb-5 max-w-sm text-[17px]">Ton travail noté fait la vapeur. La vapeur fait tourner la ville. Le reste, c’est toi qui décides.</p>
        <Button variant="primary" className={`mx-auto max-w-sm ${bigButton}`} disabled={busy} onClick={() => { setBusy(true); void foundCity().finally(() => setBusy(false)) }}>Fonder ma ville</Button>
      </div>
    </>
  )
}

/** Un chrono tourne : la ville se regarde, elle ne se dirige pas. */
function Closed() {
  return (
    <>
      <div className={topPad}><Back /></div>
      <div className={`${bottomPad} ${curtain} pointer-events-auto`}>
        <h1 className="mb-4 text-[24px] leading-tight font-semibold">La ville rouvre quand ton chrono s’arrête.</h1>
        <ButtonLink to="/focus" variant="primary" className={`mx-auto max-w-sm ${bigButton}`}>Reprendre le travail</ButtonLink>
      </div>
    </>
  )
}

function Open({ city, chief, panel, setPanel, still, full, onTakeAll, onRetry }: {
  city: City
  chief: Chief
  panel: Panel | null
  setPanel: (panel: Panel | null) => void
  still: boolean
  /** Bâtiments pleins. */
  full: number
  onTakeAll: () => void
  /** Le dessin a échoué : on joue sur la liste des terrains, et on peut le relancer. */
  onRetry?: () => void
}) {
  const blind = onRetry !== undefined
  const { today } = useWorkspace()
  const navigate = useNavigate()
  // Quelques bâtiments pleins se touchent un par un ; une grande ville se vide d'un appui.
  const wave = full >= MANY_READY || (blind && full > 0)
  const alerts = useMemo(() => alertsOf(city).filter((a) => a.id !== 'recolte' || wave), [city, wave])
  const report = city.game.state.report
  const close = () => setPanel(null)
  const { state, day } = city.game

  // Dix minutes par jour : c'est le temps que l'étudiant s'est fixé.
  useEffect(() => {
    const clock = setInterval(() => {
      if (document.visibilityState === 'visible' && spendTime(today, TICK_SECONDS)) setPanel('pause')
    }, TICK_SECONDS * 1000)
    return () => clearInterval(clock)
    // `setPanel` change à chaque image du jeu : la montre ne doit pas repartir pour autant.
  }, [today])

  const plot = panel !== null && typeof panel === 'object' ? panel.plot : null
  const first = alerts[0]
  const closed = Math.ceil(city.plots / 4) * 4
  const level = rankProgress(state)
  const bonus = Math.round(streakBonus(state.streak) * 100)

  return (
    <>
      <header className={topPad}>
        <h1 className="sr-only">Ma ville</h1>
        <div className="flex items-start gap-2">
          <Back />
          <button type="button" aria-label="Voir l’état de la ville" onClick={() => setPanel('ville')} className="pointer-events-auto min-w-0 max-w-md flex-1 rounded-2xl bg-bg/80 px-3 py-2 text-left">
            <span className="grid grid-cols-4 gap-x-2">
              <Stock reserve="coins" still={still} icon={Coins} label={plural(state.coins, 'pièce')} value={state.coins} />
              <Stock reserve="metal" still={still} icon={Anvil} label="de métal" value={state.metal} full={state.metal >= storeOf(state)} />
              <Stock icon={Wheat} label="vivres" value={state.vivres} full={state.vivres >= storeOf(state)} low={state.vivres < state.people && day.goal > 0} />
              <Stock icon={Cog} label={plural(state.gears, 'engrenage')} value={state.gears} />
            </span>
            <span className="mt-1.5 flex items-center gap-3">
              <Stock icon={Users} label={plural(state.people, 'habitant')} value={state.people} />
              <Stock icon={Smile} label="de confiance" value={Math.round(state.trust)} low={state.trust < 35} />
              {bonus > 0 && <Stock icon={Flame} label="d’élan" value={bonus} unit=" %" />}
              <span className="flex min-w-0 flex-1 items-center gap-2 text-[15px] font-semibold">
                <span className="shrink-0">Niv. {level.rank}</span>
                <span aria-hidden className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-sunken"><span className="block h-full rounded-full bg-gold transition-[width] duration-500" style={{ width: `${(100 * level.done) / level.goal}%` }} /></span>
              </span>
            </span>
          </button>
        </div>
      </header>

      {/* Les terrains, pour qui joue au clavier. Si le dessin est impossible, cette liste prend sa place. */}
      <ul className={blind ? 'grid gap-2 p-4' : 'absolute top-32 left-3'}>
        {blind && (
          <li className="pointer-events-auto flex items-center justify-between gap-3">
            <span>Le dessin de la ville ne s’affiche pas.</span>
            <Button variant="ghost" onClick={onRetry}>Réessayer</Button>
          </li>
        )}
        {Array.from({ length: closed }, (_, n) => {
          const built = state.plots.find((p) => p.n === n)
          const words = built ? `${buildingLabels[built.kind].name}, niveau ${built.level}${built.wear >= 100 ? ', en panne' : ''}` : n < city.plots ? 'libre' : 'fermé'
          return <li key={n}><button type="button" onClick={() => setPanel({ plot: n })} className={blind ? 'pointer-events-auto min-h-12 w-full rounded-2xl bg-surface px-4 text-left' : 'pointer-events-auto sr-only focus:not-sr-only focus:rounded-full focus:bg-bg focus:px-4 focus:py-2'}>Terrain {n + 1} : {words}</button></li>
        })}
      </ul>

      <div className={`mx-auto w-full max-w-lg ${bottomPad}`}>
        {first && (
          <button type="button" onClick={() => (first.go === 'recolte' ? onTakeAll() : setPanel(first.go))} className={`pointer-events-auto mb-2.5 flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl px-4 text-left text-[16px] font-semibold ${first.urgent ? 'bg-danger text-[#2b0713]' : 'fill'}`}>
            <span className="min-w-0">{first.text}</span>
            {alerts.length > 1 && <span className="shrink-0 text-[15px] font-medium">et {alerts.length - 1} autre{alerts.length > 2 ? 's' : ''}</span>}
          </button>
        )}
        <nav aria-label="Ville" className="pointer-events-auto grid grid-cols-4 rounded-2xl bg-bg/90 p-1">
          <Tool icon={House} label="Ma ville" onClick={() => setPanel('ville')} />
          <Tool icon={ScrollText} label="Devoirs" dot={alerts.some((a) => a.go === 'devoirs')} onClick={() => setPanel('devoirs')} />
          <Tool icon={TrainFront} label="Échanges" onClick={() => setPanel('commerce')} />
          <Tool icon={Gift} label="Coffre" dot={city.chests.length + city.gifts.length > 0} onClick={() => setPanel('coffre')} />
        </nav>
      </div>

      <div className="pointer-events-auto absolute">
        {plot !== null && <PlotPanel key={plot} city={city} chief={chief} plot={plot} onClose={close} />}
        {panel === 'devoirs' && <DutiesPanel city={city} chief={chief} onClose={close} />}
        {panel === 'commerce' && <TradePanel city={city} chief={chief} onClose={close} />}
        {panel === 'coffre' && <ChestPanel city={city} chief={chief} onClose={close} onPlace={(n) => setPanel({ plot: n })} />}
        {panel === 'ville' && <CityPanel city={city} chief={chief} onClose={close} onForgotten={() => setPanel('oubli')} />}
        {panel === 'oubli' && <ForgottenPanel today={today} onClose={close} />}
        {panel === 'nuit' && report && <NightPanel city={city} onClose={() => { markReport(report.date); close() }} onForgotten={() => setPanel('oubli')} />}
        {panel === 'niveau' && <RankPanel from={rankSeen()} rank={level.rank} onClose={() => { markRank(level.rank); close() }} />}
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
    </>
  )
}

const plural = (n: number, word: string) => (Math.floor(n) > 1 ? `${word}s` : word)
/** `reserve` : là où volent les pièces ramassées. */
function Stock({ icon: Icon, label, value, full = false, low = false, unit = '', reserve, still = true }: { icon: LucideIcon; label: string; value: number; full?: boolean; low?: boolean; unit?: string; reserve?: string; still?: boolean }) {
  const shown = useRolling(value, still)
  return (
    <span data-reserve={reserve} className={`flex min-w-0 items-center gap-1.5 text-[15px] font-semibold tabular-nums ${low ? 'text-danger' : full ? 'text-gold' : ''}`}>
      <Icon size={17} aria-hidden className={low ? '' : 'text-accent'} />
      {Math.floor(shown).toLocaleString('fr-FR')}{unit}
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
