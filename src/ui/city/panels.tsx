/** Les panneaux de la ville : un terrain, les devoirs, les échanges, la ville entière, le coffre, la nuit. */
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { build, demolish, improve, openChest, repair, setSteam, settleCard, signContract, startWork, trade, type Chief } from '../../data/city-journal'
import { noteForgottenWork } from '../../data/commands'
import { buildingLabels, chestLabels, contractLabels, decorLabels, goodLabels, gradeLabels, modeLabels, modLabels, rarityLabels, tierLabels, workLabels } from '../../domain/city-labels'
import { addDays, formatLongDate, formatMinutes, type ISODate } from '../../domain/dates'
import { buildingIds, decorIds, steamModes, workIds, type BuildingId, type CityMove, type CityPlot, type DecorId, type GoodId } from '../../domain/schema'
import { refusal, type City } from '../../planning/city'
import { chestOffers } from '../../planning/city-chest'
import { cardOf } from '../../planning/city-decisions'
import { blockOf, buildings, buildPrice, contractTiers, decorRarity, duplicateMetal, workPrice, type ChestTier } from '../../planning/city-rules'
import { hasDepot, isBroken, jobsIn, placesIn, refundOf, repairPrice, smokeIn, steamNeed, storeOf, tradeLeft, tradePrice } from '../../planning/city-sim'
import { causeWords, effectWords, outputWords, priceWords, steamOf } from '../../planning/city-view'
import { Button, ConfirmButton, FoldedSection, Gauge, List, Measures, Notice, Section, Segmented } from '../components/primitives'
import { FormSheet, Sheet } from '../components/Sheet'
import { NumberField } from '../components/fields'
import { useWorkspace } from '../workspace'
import { models } from './buildings'
import type { Pen } from './pen'
import { Picture } from './Picture'
import { chest, decorPicture } from './sky-items'

export interface PanelProps {
  city: City
  chief: Chief
  onClose: () => void
}

const count = (n: number) => Math.floor(n).toLocaleString('fr-FR')
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('fr-FR')}`
/** Pour demander d'avance si une décision passerait. */
const probe = (move: Record<string, unknown>) => ({ id: '', createdAt: '', updatedAt: '', date: '', ...move }) as CityMove

/** Une action à la fois ; ce qui la bloque s'affiche sur place. */
function useAct() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const act = (action: () => Promise<unknown>, then?: () => void) => {
    if (busy) return
    setBusy(true)
    setError(null)
    action()
      .then(() => then?.())
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Impossible pour l’instant.'))
      .finally(() => setBusy(false))
  }
  return { act, busy, notice: error && <div className="mb-3"><Notice tone="danger">{error}</Notice></div> }
}

/** Un bouton qui dit ce qu'il fait, puis ce qu'il coûte. */
const Priced = ({ label, price }: { label: string; price: string }) => <span className="grid leading-tight"><span>{label}</span><span className="text-sm font-medium opacity-80">{price}</span></span>

// Images

const buildingBox = (kind: BuildingId, level: number) => ({ w: 5.4, h: 3.3 + models[kind].height(level), low: 3.1 })
export function BuildingPicture({ kind, level = 1, size }: { kind: BuildingId; level?: number; size?: number }) {
  const draw = useMemo(() => (p: Pen) => {
    const at = { level, lit: true, broken: false, seed: 1 }
    models[kind].draw(p, at)
  }, [kind, level])
  return <Picture draw={draw} box={buildingBox(kind, level)} size={size} />
}
const SKY_BOX = { w: 3.1, h: 3.1, low: 0.95 }
const GROUND_BOX = { w: 2.2, h: 2.2, low: 0.6 }
const inSky = new Set<DecorId>(['oiseaux', 'dirigeable', 'feux', 'neige', 'aurore', 'verger'])
function DecorPicture({ id, size, className }: { id: DecorId; size?: number; className?: string }) {
  const draw = useMemo(() => (p: Pen) => decorPicture(p, id), [id])
  return <Picture draw={draw} box={inSky.has(id) ? SKY_BOX : GROUND_BOX} size={size} className={className} />
}
const CHEST_BOX = { w: 3.2, h: 3.2, low: 1.15 }
function ChestPicture({ tier, size }: { tier: ChestTier; size?: number }) {
  const draw = useMemo(() => (p: Pen) => chest(p, tier), [tier])
  return <Picture draw={draw} box={CHEST_BOX} size={size} />
}

// Un terrain

export function PlotPanel({ city, chief, plot: n, onClose }: PanelProps & { plot: number }) {
  const plot = city.game.state.plots.find((p) => p.n === n)
  if (plot) return <Built key={n} city={city} chief={chief} plot={plot} onClose={onClose} />
  return n < city.plots ? <Free city={city} chief={chief} n={n} onClose={onClose} /> : <Locked city={city} n={n} onClose={onClose} />
}

function Free({ city, chief, n, onClose }: PanelProps & { n: number }) {
  const { act, busy, notice } = useAct()
  const { state } = city.game
  const smoke = smokeIn(state, blockOf(n))
  return (
    <Sheet clear title="Construire" onClose={onClose}>
      {notice}
      {smoke > 0 && <p className="mb-3 px-1 text-[15px] text-muted">Fumée dans ce quartier : {smoke}. Elle gêne les immeubles.</p>}
      <List>
        {buildingIds.map((kind) => {
          const no = refusal(city, probe({ kind: 'construire', plot: n, building: kind }))
          return (
            <li key={kind}>
              <button type="button" disabled={busy || no !== null} onClick={() => act(() => build(chief, n, kind), onClose)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left active:bg-sunken">
                <span className={no ? 'opacity-50' : ''}><BuildingPicture kind={kind} size={68} /></span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold">{buildingLabels[kind].name}</span>
                    <span className={`text-right text-[15px] tabular-nums ${no ? 'text-muted' : 'font-semibold text-accent'}`}>{priceWords(buildPrice(kind, 0))}</span>
                  </span>
                  <span className="block text-[15px] leading-snug">{buildingLabels[kind].role}</span>
                  <span className="block text-sm leading-snug text-muted">{no ?? outputWords(kind, 1)}</span>
                </span>
              </button>
            </li>
          )
        })}
      </List>
    </Sheet>
  )
}

/** Le prochain terrain s'ouvre en travaillant, jamais en payant. */
function NextLand({ city }: { city: City }) {
  const { chapter } = useWorkspace()
  if (city.nextPlots.length === 0) return <p className="px-1 text-muted">Les prochains terrains viendront avec tes nouveaux chapitres.</p>
  return (
    <List>
      {city.nextPlots.slice(0, 3).map(({ chapterId, missing }) => (
        <li key={chapterId}>
          <Link to={`/chapitre/${chapterId}`} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2">
            <span className="min-w-0 break-words">{chapter(chapterId)?.title}</span>
            <span className="shrink-0 text-right text-[15px] text-muted">{missing} compétence{missing > 1 ? 's' : ''} à prouver</span>
          </Link>
        </li>
      ))}
    </List>
  )
}
function Locked({ city, onClose }: { city: City; n: number; onClose: () => void }) {
  return (
    <Sheet clear title="Terrain fermé" onClose={onClose}>
      <p className="mb-3 px-1">Un terrain s’ouvre quand un chapitre avance. Le plus proche :</p>
      <NextLand city={city} />
    </Sheet>
  )
}

function Built({ city, chief, plot, onClose }: PanelProps & { plot: CityPlot }) {
  const { act, busy, notice } = useAct()
  const { game } = city
  const { state, day } = game
  const { kind, level, n } = plot
  const price = buildPrice(kind, level)
  const no = refusal(city, probe({ kind: 'ameliorer', plot: n }))
  const broken = isBroken(plot)
  const need = steamNeed(plot)
  const back = refundOf(plot)
  const smoke = smokeIn(state, blockOf(n))
  const { machine, steam } = buildings[kind]
  const facts = [
    kind === 'immeuble' && smoke > 0 && `Fumée dans le quartier : ${smoke}. Un parc à côté l’avalerait.`,
    machine && kind !== 'chaudiere' && !hasDepot(state, plot) && kind !== 'atelier' && 'Un entrepôt dans le quartier la rendrait plus rapide.',
    buildings[kind].jobs > 0 && jobsIn(state) > state.people && `Il manque ${jobsIn(state) - state.people} ouvriers dans la ville : elle tourne au ralenti.`,
  ].filter((x) => x !== false)
  return (
    <Sheet clear title={buildingLabels[kind].name} onClose={onClose}>
      {notice}
      <div className="mb-4 flex items-center gap-4">
        <BuildingPicture kind={kind} level={level} size={92} />
        <div className="min-w-0 flex-1">
          <p className="text-[20px] leading-tight font-semibold">Niveau {level}</p>
          <p className="text-[15px] leading-snug">{outputWords(kind, level)}</p>
          {broken && <p className="mt-1 font-semibold text-danger">En panne : elle ne produit plus rien.</p>}
          {machine && !broken && <div className="mt-2 flex items-center gap-2 text-sm text-muted"><span className="w-24 shrink-0">Usure {Math.round(plot.wear)} %</span><div className="flex-1"><Gauge done={plot.wear} goal={100} label="Usure" gold={plot.wear >= 50} /></div></div>}
        </div>
      </div>
      <div className="mb-4 grid gap-2.5">
        {plot.wear > 0 && (
          <Button variant={broken ? 'primary' : 'secondary'} className="min-h-12 w-full" disabled={busy || refusal(city, probe({ kind: 'reparer', plot: n })) !== null} onClick={() => act(() => repair(chief, n))}>
            <Priced label="Réparer" price={priceWords(repairPrice(plot))} />
          </Button>
        )}
        {!broken && (
          <>
            <Button variant="primary" className="min-h-14 w-full" disabled={busy || no !== null} onClick={() => act(() => improve(chief, n))}><Priced label={`Passer au niveau ${level + 1}`} price={priceWords(price)} /></Button>
            <p className="px-1 text-[15px] text-muted">{no ?? outputWords(kind, level + 1)}</p>
          </>
        )}
      </div>
      {steam > 0 && !broken && (
        <Section title="Vapeur" aside={need > 0 && day.goal > 0 ? `${Math.round(day.used[n] ?? 0)} reçue sur ${need} aujourd’hui` : undefined}>
          <Segmented label="Vapeur" value={plot.mode} options={steamModes.map((value) => ({ value, label: modeLabels[value] }))} onChange={(mode) => act(() => setSteam(chief, n, mode))} />
        </Section>
      )}
      {facts.length > 0 && <ul className="mb-4 space-y-1 px-1 text-[15px] text-muted">{facts.map((f) => <li key={f}>{f}</li>)}</ul>}
      <ConfirmButton quiet className="w-full" label="Démolir" confirmLabel={`Démolir et récupérer ${priceWords({ ...back, gears: 0 }).toLowerCase()}`} onConfirm={() => act(() => demolish(chief, n), onClose)} />
    </Sheet>
  )
}

// Devoirs

export function DutiesPanel({ city, chief, onClose }: PanelProps) {
  const { act, busy, notice } = useAct()
  const { state, day } = city.game
  const { quota } = day
  const { contract } = state
  const card = day.card && !day.decided ? cardOf(day.card, state.people) : null
  const made = quota ? day.made[quota.good] : 0
  return (
    <Sheet title="Devoirs" onClose={onClose}>
      {notice}
      {card && (
        <Section title="À décider aujourd’hui">
          <div className="rounded-2xl bg-surface-2 p-4">
            <h3 className="text-[19px] leading-tight font-semibold">{card.title}</h3>
            <p className="mt-1 mb-3">{card.text}</p>
            <div className="grid gap-2">
              {card.options.map((o, option) => {
                const no = refusal(city, probe({ kind: 'decision', card: card.id, option }))
                return (
                  <button key={o.label} type="button" disabled={busy || no !== null} onClick={() => act(() => settleCard(chief, card.id, option))} className="min-h-14 rounded-xl bg-sunken px-4 py-2 text-left active:opacity-80 disabled:opacity-50">
                    <span className="block font-semibold">{o.label}</span>
                    <span className="block text-[15px] text-muted">{no ?? effectWords(o.effect)}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </Section>
      )}
      <Section title="Quota du jour" aside={quota && (quota.done ? 'Tenu' : `${count(quota.coins)} pièces à la clé`)}>
        {quota ? (
          <div className="px-1">
            <p className="mb-2">{quota.done ? `${count(quota.target)} ${unit(quota.good)} : c’est fait.` : `${count(made)} ${unit(quota.good)} sur ${count(quota.target)}`}</p>
            <Gauge done={made} goal={quota.target} label="Quota du jour" gold={quota.done} />
          </div>
        ) : <p className="px-1 text-muted">{day.goal === 0 ? 'Aucun aujourd’hui : la ville se repose.' : 'Aucun aujourd’hui.'}</p>}
      </Section>
      <Section title="Contrat de la semaine" aside={contract?.chosen && (contract.done ? 'Tenu' : 'Jusqu’à dimanche')}>
        {!contract || (!contract.chosen && contract.offers.length === 0) ? <p className="px-1 text-muted">Les prochains arrivent lundi.</p>
        : contract.chosen ? (
          <div className="px-1">
            <p className="mb-2">{contractLabels[contract.chosen.kind](contract.chosen.target)} : {count(contract.progress)} sur {count(contract.chosen.target)}</p>
            <Gauge done={contract.progress} goal={contract.chosen.target} label="Contrat de la semaine" gold={contract.done} />
          </div>
        ) : (
          <div className="grid gap-2">
            {contract.offers.map((offer) => {
              const { win, fail } = contractTiers[offer.tier as 0 | 1 | 2]
              return (
                <button key={offer.tier} type="button" disabled={busy} onClick={() => act(() => signContract(chief, offer))} className="min-h-14 rounded-xl bg-sunken px-4 py-2.5 text-left active:opacity-80">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="font-semibold">{contractLabels[offer.kind](offer.target)}</span>
                    <span className="shrink-0 text-sm text-muted">{tierLabels[offer.tier]}</span>
                  </span>
                  <span className="block text-[15px] text-muted">Tenu : {priceWords({ coins: offer.coins, metal: 0, gears: offer.gears })}, +{win} confiance</span>
                  <span className="block text-[15px] text-muted">Raté : −{fail} confiance</span>
                </button>
              )
            })}
          </div>
        )}
      </Section>
      {state.mods.length > 0 && (
        <Section title="En cours">
          <ul className="space-y-1 px-1">{state.mods.map((m, k) => <li key={k}>{signed(Math.round((m.factor - 1) * 100))} % {modLabels[m.effect]}, jusqu’au {formatLongDate(m.until).toLowerCase()}</li>)}</ul>
        </Section>
      )}
      {state.report && <FoldedSection title="La nuit dernière"><Night city={city} /></FoldedSection>}
    </Sheet>
  )
}
const unit = (good: GoodId) => (good === 'metal' ? 'barres de métal' : 'vivres')

// La nuit

function Night({ city }: { city: City }) {
  const report = city.game.state.report
  if (!report) return null
  const label = (n: number) => city.game.state.plots.find((p) => p.n === n)?.kind
  const lines: [string, 'gain' | 'danger' | ''][] = [
    report.quota && (report.quota === 'tenu' ? ['Quota tenu', 'gain'] : ['Quota raté', 'danger']),
    report.contract && (report.contract === 'tenu' ? ['Contrat tenu', 'gain'] : ['Contrat raté', 'danger']),
    report.hungry > 0 && [`${report.hungry} habitants n’ont pas mangé`, 'danger'],
    ...report.broken.map((n) => [`${label(n) ? buildingLabels[label(n)!].name : 'Machine'} en panne`, 'danger']),
  ].filter(Boolean) as [string, 'gain' | 'danger' | ''][]
  return (
    <>
      <Measures items={[
        { label: 'habitants', value: <Change n={report.people} /> },
        { label: 'confiance', value: <Change n={Math.round(report.trust)} /> },
        { label: 'pièces gagnées', value: count(report.coins) },
      ]} />
      {lines.length > 0 && <ul className="mt-4 space-y-1 px-1">{lines.map(([text, tone]) => <li key={text} className={tone === 'gain' ? 'text-gain' : 'text-danger'}>{text}</li>)}</ul>}
    </>
  )
}
const Change = ({ n }: { n: number }) => <span className={n > 0 ? 'text-gain' : n < 0 ? 'text-danger' : ''}>{signed(n)}</span>

export function NightPanel({ city, onClose }: Omit<PanelProps, 'chief'>) {
  const report = city.game.state.report!
  return (
    <Sheet clear title="Cette nuit" onClose={onClose}>
      <p className="mb-4 text-center text-[20px] font-semibold">{gradeLabels[report.grade]}{report.minutes > 0 && ` : ${formatMinutes(report.minutes)}`}</p>
      <Night city={city} />
      <Button variant="primary" className="mt-5 min-h-14 w-full" onClick={onClose}>Voir ma ville</Button>
    </Sheet>
  )
}

// Échanges

const lots = [{ value: 5, label: 'Par 5' }, { value: 10, label: 'Par 10' }, { value: Infinity, label: 'Le plus' }]
export function TradePanel({ city, chief, onClose }: PanelProps) {
  const { act, busy, notice } = useAct()
  const [lot, setLot] = useState(10)
  const { state, day } = city.game
  const stations = state.plots.some((p) => p.kind === 'gare')
  const left = tradeLeft(city.game)
  return (
    <Sheet title="Échanges" onClose={onClose}>
      {notice}
      {!stations ? (
        <div className="flex items-center gap-4">
          <BuildingPicture kind="gare" size={92} />
          <p className="min-w-0 flex-1">Il faut une gare pour acheter et vendre. Construis-la sur un terrain libre.</p>
        </div>
      ) : (
        <>
          <p className="mb-4 px-1">{left > 0 ? `Encore ${left} à échanger aujourd’hui. Les prix changent chaque jour.` : day.traded > 0 ? 'Les trains sont pleins pour aujourd’hui.' : 'Les trains partent avec la vapeur : note du travail.'}</p>
          <div className="mb-4"><Segmented label="Quantité" value={lot} options={lots} onChange={setLot} /></div>
          {(['metal', 'vivres'] as const).map((good) => {
            const { buy, sell } = tradePrice(day.date, good)
            const sold = lot === Infinity ? Math.min(left, Math.floor(state[good])) : lot
            const bought = lot === Infinity ? Math.min(left, Math.floor(state.coins / buy)) : lot
            const can = (quantity: number) => refusal(city, probe({ kind: 'commerce', good, quantity }))
            return (
              <Section key={good} title={goodLabels[good]} aside={`${count(state[good])} sur ${count(storeOf(state))} en réserve`}>
                <div className="grid grid-cols-2 gap-2.5">
                  <Button className="min-h-14" disabled={busy || can(-sold) !== null} onClick={() => act(() => trade(chief, good, -sold))}><Priced label={`Vendre ${sold}`} price={`+${count(sell * sold)} pièces`} /></Button>
                  <Button className="min-h-14" disabled={busy || can(bought) !== null} onClick={() => act(() => trade(chief, good, bought))}><Priced label={`Acheter ${bought}`} price={`−${count(buy * bought)} pièces`} /></Button>
                </div>
              </Section>
            )
          })}
        </>
      )}
    </Sheet>
  )
}

// La ville entière

export function CityPanel({ city, chief, onClose, onForgotten }: PanelProps & { onForgotten: () => void }) {
  const { act, busy, notice } = useAct()
  const { game } = city
  const { state, day } = game
  const jobs = jobsIn(state)
  const steam = steamOf(game)
  const worn = state.plots.filter((p) => p.wear > 0).sort((a, b) => b.wear - a.wear)
  const total = worn.map(repairPrice).reduce((sum, p) => ({ coins: sum.coins + p.coins, metal: sum.metal + p.metal, gears: 0 }), { coins: 0, metal: 0, gears: 0 })
  const repairAll = async () => {
    for (const p of worn) await repair(chief, p.n)
  }
  const aim = Math.max(0, Math.min(100, city.causes.reduce((sum, c) => sum + c.value, 0)))
  return (
    <Sheet title="Ma ville" onClose={onClose}>
      {notice}
      <div className="mb-6">
        <Measures items={[
          { label: 'habitants', value: count(state.people) },
          { label: 'places', value: count(placesIn(state)) },
          { label: 'emplois', value: count(jobs) },
        ]} />
      </div>
      <Section title="Aujourd’hui" aside={day.goal > 0 ? `${formatMinutes(day.minutes)} sur ${formatMinutes(day.goal)}` : formatMinutes(day.minutes)}>
        <Measures items={[
          { label: 'pièces', value: `+${count(day.made.coins)}` },
          { label: 'de métal', value: `+${count(day.made.metal)}` },
          { label: 'vivres', value: `+${count(day.made.vivres)}` },
        ]} />
        {steam.need > 0 && day.goal > 0 && (
          <div className="mt-4 px-1">
            <p className="mb-2 text-[15px]">Vapeur : {steam.got} sur {steam.need} demandée</p>
            <Gauge done={steam.got} goal={steam.need} label="Vapeur reçue" />
          </div>
        )}
      </Section>
      <Section title="Confiance" aside={`${Math.round(state.trust)}, ce soir vers ${aim}`}>
        <ul className="divide-y divide-line rounded-2xl bg-surface-2 px-4">
          {city.causes.filter((c) => c.value !== 0 && c.id !== 'base').sort((a, b) => a.value - b.value).map((c) => (
            <li key={c.id} className="flex min-h-11 items-center justify-between gap-3"><span>{causeWords[c.id][c.value > 0 ? 'good' : 'bad']}</span><Change n={c.value} /></li>
          ))}
        </ul>
      </Section>
      {worn.length > 0 && (
        <Button className="mb-7 min-h-12 w-full" disabled={busy || state.coins < total.coins || state.metal < total.metal} onClick={() => act(repairAll)}><Priced label="Tout réparer" price={priceWords(total)} /></Button>
      )}
      <Section title="Grands travaux">
        <ul className="divide-y divide-line rounded-2xl bg-surface-2">
          {workIds.map((item) => {
            const level = state.works[item]
            const no = refusal(city, probe({ kind: 'travaux', item }))
            return (
              <li key={item} className="px-4 py-3">
                <p className="flex items-baseline justify-between gap-3"><span className="font-semibold">{workLabels[item].name}</span>{level > 0 && <span className="text-sm text-muted">niveau {level}</span>}</p>
                <p className="mb-2 text-[15px] text-muted">{no ?? workLabels[item].role}</p>
                <Button className="w-full" disabled={busy || no !== null} aria-label={`${workLabels[item].name}, niveau ${level + 1} : ${priceWords(workPrice(item, level))}`} onClick={() => act(() => startWork(chief, item))}>{priceWords(workPrice(item, level))}</Button>
              </li>
            )
          })}
        </ul>
      </Section>
      <Section title="Terrains" aside={`${state.plots.length} construits sur ${city.plots}`}><NextLand city={city} /></Section>
      <Section title="Objets des coffres" aside={`${state.decor.length} sur ${decorIds.length}`}>
        <ul className="grid grid-cols-4 gap-2">
          {decorIds.map((id) => {
            const own = state.decor.includes(id)
            return (
              <li key={id} className="flex flex-col items-center rounded-xl bg-surface-2 px-1 py-2 text-center text-[12px] leading-tight">
                <DecorPicture id={id} size={52} className={own ? '' : 'opacity-25 grayscale'} />
                {own ? decorLabels[id] : <span className="text-muted">À gagner</span>}
              </li>
            )
          })}
        </ul>
      </Section>
      <Button variant="ghost" className="mb-3 w-full" onClick={onForgotten}>Noter un travail oublié</Button>
      <FoldedSection title="Comment ça marche">
        <ul className="space-y-2 px-1 text-[15px]">
          <li>Une minute de travail notée donne une vapeur. Elle va d’abord aux bâtiments réglés sur « D’abord ».</li>
          <li>Les habitants ont besoin d’un toit, de chaleur, de vivres et d’emplois.</li>
          <li>Une machine s’use en tournant, et davantage si elle manque de vapeur.</li>
          <li>Quatre terrains forment un quartier : la fumée et l’entrepôt n’agissent que là.</li>
          <li>Une journée sans travail noté fait partir des habitants. Rien n’est jamais perdu pour toujours.</li>
        </ul>
      </FoldedSection>
    </Sheet>
  )
}

// Coffre

export function ChestPanel({ city, chief, onClose }: PanelProps) {
  const { act, busy, notice } = useAct()
  const [now, setNow] = useState(false)
  const { state, day } = city.game
  const found = city.chests[0]
  const { nextChest } = city
  if (!found) {
    return (
      <Sheet clear title="Coffre du jour" onClose={onClose}>
        <div className="flex items-center gap-4">
          <ChestPicture tier={nextChest?.tier ?? 'simple'} size={96} />
          <p className="min-w-0 flex-1 text-[17px]">{nextChest ? `Encore ${formatMinutes(Math.ceil(nextChest.missing))} de travail noté pour un ${chestLabels[nextChest.tier].toLowerCase()}.` : 'Il est ouvert. Le prochain se gagne demain.'}</p>
        </div>
      </Sheet>
    )
  }
  const today = found.date === day.date
  const early = today && nextChest !== null && !now
  const items = chestOffers(found.date, found.tier, new Set(state.decor))
  return (
    <Sheet clear title={chestLabels[found.tier]} onClose={onClose}>
      {notice}
      <div className="mb-3 flex justify-center"><ChestPicture tier={found.tier} size={early ? 128 : 84} /></div>
      {early ? (
        <>
          <p className="mb-4 text-center text-[17px]">Encore {formatMinutes(Math.ceil(nextChest.missing))} de travail noté, et il devient un {chestLabels[nextChest.tier].toLowerCase()}. Il ne s’ouvre qu’une fois par jour.</p>
          <div className="grid gap-2.5">
            <Button variant="primary" className="min-h-14 w-full" onClick={onClose}>Le laisser grandir</Button>
            <Button variant="ghost" className="w-full" onClick={() => setNow(true)}>L’ouvrir maintenant</Button>
          </div>
        </>
      ) : (
        <>
          <p className="mb-3 text-center">{today ? 'Choisis un objet.' : `Gagné ${formatLongDate(found.date).toLowerCase()}. Choisis un objet.`}</p>
          <div className="grid grid-cols-2 gap-3">
            {items.map((id) => {
              const rarity = decorRarity[id]
              return (
                <button key={id} type="button" disabled={busy} onClick={() => act(() => openChest(chief, found.date, id), city.chests.length > 1 ? () => setNow(false) : onClose)} className={`flex flex-col items-center rounded-2xl border-2 bg-surface-2 px-2 py-4 text-center active:opacity-80 ${rarity === 'epique' ? 'border-gold' : rarity === 'rare' ? 'border-gain' : 'border-line'}`}>
                  <DecorPicture id={id} size={96} />
                  <span className="mt-2 font-semibold">{decorLabels[id]}</span>
                  <span className={`text-sm ${rarity === 'epique' ? 'text-gold' : rarity === 'rare' ? 'text-gain' : 'text-muted'}`}>{rarityLabels[rarity]}{state.decor.includes(id) && `, déjà là : +${duplicateMetal[rarity]} de métal`}</span>
                </button>
              )
            })}
          </div>
        </>
      )}
    </Sheet>
  )
}

// Travail oublié

export function ForgottenPanel({ today, onClose }: { today: ISODate; onClose: () => void }) {
  const { ws } = useWorkspace()
  const [date, setDate] = useState(addDays(today, -1))
  const [minutes, setMinutes] = useState<number | null>(60)
  const [subjectId, setSubject] = useState<string | null>(null)
  return (
    <FormSheet title="Travail oublié" onClose={onClose} onSubmit={async () => {
      if (minutes === null || !Number.isInteger(minutes) || minutes < 5 || minutes > 600) throw new Error('Indique une durée entre 5 minutes et 10 heures.')
      await noteForgottenWork({ date, minutes, subjectId })
    }}>
      <Segmented label="Jour" value={date} options={[{ value: addDays(today, -1), label: 'Hier' }, { value: today, label: 'Aujourd’hui' }]} onChange={setDate} />
      <NumberField label="Durée en minutes" value={minutes} onChange={setMinutes} />
      {ws.subjects.length > 0 && <Segmented<string> label="Matière" value={subjectId} options={ws.subjects.slice(0, 4).map((s) => ({ value: s.id, label: s.name }))} onChange={setSubject} />}
    </FormSheet>
  )
}
