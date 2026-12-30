/** Les panneaux de la ville : un terrain, les devoirs, les échanges, la ville entière, le coffre, la nuit. */
import { Gift } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { build, collect, demolish, improve, openChest, placeGift, repair, setSteam, settleCard, signContract, startWork, trade, type Chief } from '../../data/city-journal'
import { buildingLabels, contractLabels, decorLabels, goodLabels, gradeLabels, modeLabels, modLabels, rankName, tierLabels, workLabels } from '../../domain/city-labels'
import { formatLongDate, formatMinutes } from '../../domain/dates'
import { buildingIds, decorIds, steamModes, workIds, type BuildingId, type CityMove, type CityPlot, type DecorId, type GoodId } from '../../domain/schema'
import { canHarvest, refusal, type City } from '../../planning/city'
import { chestGain, chestItem, earnsGift, giftKinds, lossOf, type Loss } from '../../planning/city-chest'
import { cardOf } from '../../planning/city-decisions'
import { landFrom, RANK_LAND, rankGain, rankProgress } from '../../planning/city-rank'
import { blockOf, buildings, buildPrice, CHEST_MINUTES, contractTiers, EVENING_SINCE, GIFT, gifts, LUCK, streakBonus, workPrice, type ChestTier, type Price } from '../../planning/city-rules'
import { harvestOf, hasDepot, isBroken, jobsIn, placesIn, refundOf, repairPrice, smokeIn, steamNeed, storeOf, tradeLeft, tradePrice } from '../../planning/city-sim'
import { causeWords, effectWords, giftPlot, harvestWords, outputWords, priceWords, steamOf } from '../../planning/city-view'
import { Button, ConfirmButton, FoldedSection, Gauge, List, Measures, Notice, Section, Segmented } from '../components/primitives'
import { Sheet } from '../components/Sheet'
import { useWorkspace } from '../workspace'
import { LAST_LOOK } from './buildings'
import { Picture } from './Picture'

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

export function BuildingPicture({ kind, level = 1, size }: { kind: BuildingId; level?: number; size?: number }) {
  const look = Math.min(LAST_LOOK, level)
  return <Picture panel={look === 1 ? 'vues' : `vue-${kind}`} name={`${kind}:${look}`} size={size} />
}
function DecorPicture({ id, size, className }: { id: DecorId; size?: number; className?: string }) {
  return <Picture panel="vues" name={id} size={size} className={className} />
}
function ChestPicture({ tier, size }: { tier: ChestTier; size?: number }) {
  return <Picture panel="coffres" name={tier} size={size} />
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
  const [gift] = city.gifts
  const offered = gift ? giftKinds(gift.minutes) : []
  const kinds = [...offered, ...buildingIds.filter((k) => !offered.includes(k))]
  return (
    <Sheet clear title="Construire" onClose={onClose}>
      {notice}
      {gift && <p className="mb-3 px-1 font-semibold text-gold">Un bâtiment t’est offert. Choisis-le ici, ou touche un autre terrain.</p>}
      {smoke > 0 && <p className="mb-3 px-1 text-[15px] text-muted">Fumée dans ce quartier : {smoke}. Elle gêne les immeubles.</p>}
      <List>
        {kinds.map((kind) => {
          const free = offered.includes(kind)
          const no = free ? null : refusal(city, probe({ kind: 'construire', plot: n, building: kind }))
          return (
            <li key={kind}>
              <button type="button" disabled={busy || no !== null} onClick={() => act(() => (free ? placeGift(chief, gift!.date, n, kind) : build(chief, n, kind)), onClose)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left active:bg-sunken">
                <span className={no ? 'opacity-50' : ''}><BuildingPicture kind={kind} size={68} /></span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold">{buildingLabels[kind].name}</span>
                    <span className={`text-right text-[15px] tabular-nums ${no ? 'text-muted' : free ? 'font-semibold text-gold' : 'font-semibold text-accent'}`}>{free ? 'Offert' : priceWords(buildPrice(kind, 0))}</span>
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
      <p className="mb-3 px-1">Un terrain s’ouvre quand un chapitre avance, et tous les trois niveaux de la ville. Le chapitre le plus proche :</p>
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
  const gift = city.gifts.find((g) => giftKinds(g.minutes).includes(kind))
  const need = steamNeed(plot)
  const ready = harvestOf(state, plot)
  const back = refundOf(plot)
  const smoke = smokeIn(state, blockOf(n))
  const { machine, steam } = buildings[kind]
  const facts = [
    kind === 'immeuble' && smoke > 0 && `Fumée dans le quartier : ${smoke}. Un parc à côté l’avalerait.`,
    machine && kind !== 'chaudiere' && !hasDepot(state, plot) && kind !== 'atelier' && 'Un entrepôt dans le quartier la rendrait plus rapide.',
    (plot.ready?.metal ?? 0) - ready.metal >= 1 && 'La réserve de métal est pleine : le reste attend ici. Un entrepôt l’agrandit.',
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
        {canHarvest(ready) && <Button className="min-h-12 w-full" disabled={busy} onClick={() => act(() => collect(chief, [n]))}>Ramasser {harvestWords(ready)}</Button>}
        {plot.wear > 0 && (
          <Button variant={broken ? 'primary' : 'secondary'} className="min-h-12 w-full" disabled={busy || refusal(city, probe({ kind: 'reparer', plot: n })) !== null} onClick={() => act(() => repair(chief, n))}>
            <Priced label="Réparer" price={priceWords(repairPrice(plot))} />
          </Button>
        )}
        {!broken && (
          <>
            {gift && <Button className="min-h-14 w-full" disabled={busy} onClick={() => act(() => placeGift(chief, gift.date, n, kind))}><Priced label={`Passer au niveau ${level + 1}`} price="Offert" /></Button>}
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
    report.night && report.night.coins >= 1 && [`Équipe de nuit : ${harvestWords(report.night)}`, 'gain'],
    report.streak && report.streak.to > report.streak.from && [`Élan : +${Math.round(streakBonus(report.streak.to) * 100)} %`, 'gain'],
    report.streak && report.streak.to < report.streak.from && [report.streak.to > 0 ? `Élan retombé à +${Math.round(streakBonus(report.streak.to) * 100)} %` : 'Élan perdu', 'danger'],
    report.lost && report.lost.coins + report.lost.metal > 0 && [`Soirée trop courte : ${lossWords(report.lost)}`, 'danger'],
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

export function NightPanel({ city, onClose, onForgotten }: Omit<PanelProps, 'chief'> & { onForgotten: () => void }) {
  const report = city.game.state.report!
  return (
    <Sheet clear title="Cette nuit" onClose={onClose}>
      <p className="mb-4 text-center text-[20px] font-semibold">{gradeLabels[report.grade]}{report.minutes > 0 && ` : ${formatMinutes(report.minutes)}`}</p>
      <Night city={city} />
      <Button variant="primary" className="mt-5 min-h-14 w-full" onClick={onClose}>Voir ma ville</Button>
      {report.lost && <Button variant="ghost" className="mt-2 w-full" onClick={onForgotten}>Noter un travail oublié</Button>}
    </Sheet>
  )
}

// Un nouveau niveau

export function RankPanel({ from, rank, onClose }: { from: number; rank: number; onClose: () => void }) {
  const won = Array.from({ length: Math.max(0, rank - from) }, (_, i) => rankGain(from + 1 + i)).reduce((sum, g) => ({ coins: sum.coins + g.coins, metal: sum.metal + g.metal, gears: sum.gears + g.gears }), { coins: 0, metal: 0, gears: 0 })
  const land = landFrom(rank) - landFrom(from)
  return (
    <Sheet clear title={`Niveau ${rank}`} onClose={onClose}>
      <p className="text-center text-[30px] leading-tight font-semibold tracking-[-0.02em] text-gold">{rankName(rank)}</p>
      <ul className="mt-4 mb-5 grid gap-1 text-center text-[19px] font-semibold text-gain">
        <li>+{count(won.coins)} pièces</li>
        <li>+{count(won.metal)} de métal</li>
        <li>+{won.gears} engrenage{won.gears > 1 ? 's' : ''}</li>
        {land > 0 && <li>{land > 1 ? `${land} terrains ouverts` : 'Un terrain ouvert'}</li>}
      </ul>
      <Button variant="primary" className="min-h-14 w-full" onClick={onClose}>Continuer</Button>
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
  const level = rankProgress(state)
  const next = rankGain(level.rank + 1)
  const { night } = city.tonight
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
      <Section title={`Niveau ${level.rank}, ${rankName(level.rank)}`} aside={`Encore ${level.goal - level.done} chantier${level.goal - level.done > 1 ? 's' : ''}`}>
        <div className="px-1">
          <Gauge done={level.done} goal={level.goal} label="Vers le niveau suivant" gold />
          <p className="mt-2 text-[15px]">Ensuite : {priceWords(next)}{(level.rank + 1) % RANK_LAND === 0 && ', un terrain'}</p>
        </div>
      </Section>
      <Section title="Aujourd’hui" aside={day.goal > 0 ? `${formatMinutes(day.minutes)} sur ${formatMinutes(day.goal)}` : formatMinutes(day.minutes)}>
        <Measures items={[
          { label: 'pièces', value: `+${count(day.made.coins)}` },
          { label: 'de métal', value: `+${count(day.made.metal)}` },
          { label: 'vivres', value: `+${count(day.made.vivres)}` },
        ]} />
        {night && <p className="mt-3 px-1 text-[15px]">Cette nuit : <span className="text-gain">+{harvestWords(night)}</span></p>}
        <p className="mt-1 px-1 text-[15px]">Élan : +{Math.round(streakBonus(state.streak) * 100)} %{day.goal > 0 && day.minutes < CHEST_MINUTES.simple && <span className="text-muted">, deux heures de travail l’augmentent</span>}</p>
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
          <li>Ce que la ville gagne attend dans les bâtiments : touche-les pour ramasser. La nuit, ils se remplissent encore, selon ta journée.</li>
          <li>Un bâtiment doré rapporte {LUCK.factor} fois plus ce jour-là.</li>
          <li>Chaque journée d’au moins deux heures ajoute de l’élan : plus de pièces et de métal, tant que la série tient.</li>
          <li>Les habitants ont besoin d’un toit, de chaleur, de vivres et d’emplois.</li>
          <li>Une machine s’use en tournant, et davantage si elle manque de vapeur.</li>
          <li>Quatre terrains forment un quartier : la fumée et l’entrepôt n’agissent que là.</li>
          <li>Le soir, moins d’une heure de travail coûte cher, moins de deux heures un peu. Au-delà, chaque minute grossit le coffre.</li>
          <li>Une journée sans travail noté fait partir des habitants. Rien n’est jamais perdu pour toujours.</li>
        </ul>
      </FoldedSection>
    </Sheet>
  )
}

// Le soir : ce que la journée rapporte ou coûte

const LADDER = [CHEST_MINUTES.simple, CHEST_MINUTES.beau, CHEST_MINUTES.grand, CHEST_MINUTES.grand + 60]
const gainWords = (gain: Price) => [`+${count(gain.coins)} pièces`, gain.metal > 0 && `+${count(gain.metal)} métal`, gain.gears > 0 && `+${gain.gears} engrenage${gain.gears > 1 ? 's' : ''}`].filter((x) => x !== false).join(', ')
const lossWords = ({ coins, metal }: Pick<Loss, 'coins' | 'metal'>) => [coins > 0 && `−${count(coins)} pièces`, metal > 0 && `−${count(metal)} métal`].filter((x) => x !== false).join(', ')

export function ChestPanel({ city, chief, onClose, onPlace }: PanelProps & { onPlace: (plot: number) => void }) {
  const { act, busy, notice } = useAct()
  const [won, setWon] = useState<{ gain: Price; item: DecorId | null } | null>(null)
  const { state, day } = city.game
  const { minutes, longest, practice } = city.feat
  const { people } = state
  const lines = [
    ...(day.goal > 0 && !city.isFirst ? [59, 119].map((m) => ({ from: m === 59 ? 0 : 60, label: `Moins de ${formatMinutes(m + 1)}`, words: lossWords(lossOf(EVENING_SINCE, m, people)!), bad: true })) : []),
    ...LADDER.map((from) => ({ from, label: formatMinutes(from), words: gainWords(chestGain(day.date, from, people)), bad: false })),
  ]
  const here = lines.findLast((l) => minutes >= l.from)
  const goals = [
    { label: 'De travail', done: minutes, goal: GIFT.minutes },
    { label: 'D’affilée', done: longest, goal: GIFT.longest },
    { label: 'Sur des exercices', done: practice, goal: GIFT.practice },
  ]
  const open = (date: string, tier: ChestTier, earned: number) =>
    act(() => openChest(chief, date), () => setWon({ gain: chestGain(date, earned, people), item: chestItem(date, tier, new Set(state.decor)) }))
  return (
    <Sheet title="Coffre du soir" onClose={onClose}>
      {notice}
      {won && (
        <div className="mb-6 flex items-center gap-4 rounded-2xl bg-surface-2 p-4" role="status">
          {won.item ? <DecorPicture id={won.item} size={72} /> : <Gift size={32} aria-hidden className="shrink-0 text-gold" />}
          <p className="min-w-0 flex-1"><span className="block font-semibold text-gain">{gainWords(won.gain)}</span>{won.item && <span className="block text-[15px]">{decorLabels[won.item]}</span>}</p>
        </div>
      )}
      {city.gifts.length > 0 && <Button variant="primary" className="mb-6 min-h-14 w-full" onClick={() => onPlace(giftPlot(city))}>Poser mon bâtiment offert</Button>}
      {city.chests.map(({ date, tier, minutes: earned }) => (
        <div key={date} className="mb-4 flex items-center gap-4">
          <ChestPicture tier={tier} size={84} />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{date === day.date ? 'Aujourd’hui' : formatLongDate(date)}, {formatMinutes(earned)}</p>
            <p className="mb-2 text-[15px] text-gain">{gainWords(chestGain(date, earned, people))}</p>
            <Button variant="primary" className="min-h-11 w-full" disabled={busy} onClick={() => open(date, tier, earned)}>Ouvrir</Button>
          </div>
        </div>
      ))}
      <Section title="Ce soir" aside={`${formatMinutes(minutes)} de travail`}>
        <ul className="overflow-hidden rounded-2xl bg-surface-2">
          {lines.map((l) => (
            <li key={l.label} aria-current={l === here ? 'step' : undefined} className={`flex min-h-11 items-center justify-between gap-3 px-4 ${l === here ? 'bg-sunken font-semibold' : ''}`}>
              <span className="shrink-0">{l.label}</span>
              <span className={`text-right text-[15px] tabular-nums ${l.bad ? 'text-danger' : 'text-gain'}`}>{l.words}</span>
            </li>
          ))}
        </ul>
        {day.opened && <p className="mt-2 px-1 text-[15px] text-muted">Ouvert. Ce que tu travailles encore s’y ajoute tout seul.</p>}
      </Section>
      <Section title="Bâtiment offert" aside={day.gifted ? 'Posé' : earnsGift(city.feat) ? 'Gagné' : undefined}>
        <ul className="grid gap-3 px-1">
          {goals.map((g) => (
            <li key={g.label}>
              <p className="mb-1.5 flex justify-between gap-3 text-[15px]"><span>{g.label}</span><span className="tabular-nums text-muted">{formatMinutes(Math.min(g.done, g.goal))} sur {formatMinutes(g.goal)}</span></p>
              <Gauge done={g.done} goal={g.goal} label={g.label} gold={g.done >= g.goal} />
            </li>
          ))}
        </ul>
        <ul className="mt-4 flex flex-wrap gap-2">
          {gifts.flatMap(({ from, kinds }) => kinds.map((kind) => (
            <li key={kind} className={`flex w-[4.5rem] flex-col items-center text-center text-[12px] leading-tight ${minutes >= from ? '' : 'opacity-60'}`}>
              <BuildingPicture kind={kind} size={52} />{buildingLabels[kind].name}{from > GIFT.minutes && <span className="text-muted">{formatMinutes(from)}</span>}
            </li>
          )))}
        </ul>
      </Section>
    </Sheet>
  )
}
