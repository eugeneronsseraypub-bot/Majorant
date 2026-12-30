/**
 * La ville, jour après jour. Trois choses la font avancer, dans l'ordre où elles arrivent : une note de travail
 * (`steamIn`), une décision de l'étudiant (`play`), et la nuit (`night`). Rien ici ne lit l'heure ni la base.
 * Les fonctions modifient la partie reçue : `copyOf` avant d'essayer quelque chose.
 */
import { addDays, weekdayOf, type ISODate } from '../domain/dates'
import type { BuildingId, CityMove, CityOffer, CityPlot, CityReport, CityState, DayGrade, GoodId, ModEffect } from '../domain/schema'
import { chestGain, chestTier, earnsGift, lossOf, type Feat } from './city-chest'
import { cardOf, CARD_MEMORY, drawCard, type Effect } from './city-decisions'
import { randomFrom } from './city-random'
import { promote } from './city-rank'
import {
  ARRIVALS, BLOCK, blockOf, BOILER_BONUS, BROKEN_FACTOR, buildings, buildPrice, BUY_FACTOR, COINS_BASE, COINS_PER_PERSON, CHEST_MINUTES, contractTiers, decorCharm, decorRarity, duplicateMetal, firstMode,
  DEMOLISH_REFUND, DEPOT_BONUS, EMPTY_DAY_LEAVE, FOOD_OUT, HOUSE_PLACES, LOSS_DAYS, LUCK, MARKET_CLIENTS, MARKET_COINS, MAX_DAY_MINUTES, METAL_OUT, MONUMENT_BONUS, NIGHT_SHARE, PARK_SMOKE,
  PILOT_AFTER, PILOT_STEAM, QUOTA_COINS, QUOTA_SHARE, REPAIR, REPAIR_OUT, SHORT_DAY_TRUST, SPARE_STEAM_COINS, STORE_BASE, STORE_PER_LEVEL, streakBonus, taxOf, TRADE_OUT, tradePrices, TRAIN_TRADE,
  TRUST_ARRIVE, TRUST_BASE, TRUST_FALL, TRUST_LEAVE, TRUST_RISE, GOOD_DAY_MINUTES, WEAR_COLD, WEAR_RUN, workPrice, type Price,
} from './city-rules'

export interface Quota {
  good: GoodId
  target: number
  coins: number
  done: boolean
}
/** Ce qui repart de zéro chaque matin. */
export interface Day extends Omit<Feat, 'minutes'> {
  date: ISODate
  /** Minutes visées ; zéro : rien n'est exigé, la ville ne peut rien perdre. */
  goal: number
  minutes: number
  steam: number
  /** Vapeur dont aucune machine n'a encore voulu. */
  spare: number
  /** Vapeur reçue par terrain. */
  used: Record<number, number>
  made: Record<GoodId | 'coins', number>
  quota: Quota | null
  card: string | null
  decided: boolean
  /** Le coffre du jour est ouvert : il n'y en aura pas d'autre. */
  opened: boolean
  /** Le bâtiment offert du jour est posé. */
  gifted: boolean
  traded: number
}
export interface Game {
  state: CityState
  day: Day
}

export const copyOf = (game: Game): Game => structuredClone(game)
const cents = (n: number) => Math.round(n * 100) / 100
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n))
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)

// Lecture de la ville

export const isBroken = (plot: CityPlot) => plot.wear >= 100
const isOn = (plot: CityPlot) => plot.mode !== 'arret' && !isBroken(plot)
export const levelsOf = (state: CityState, kind: BuildingId, only: (p: CityPlot) => boolean = () => true) => sum(state.plots.filter((p) => p.kind === kind && only(p)).map((p) => p.level))
export const steamNeed = (plot: CityPlot) => (isOn(plot) ? buildings[plot.kind].steam * plot.level : 0)
export const placesIn = (state: CityState) => levelsOf(state, 'immeuble') * HOUSE_PLACES
export const jobsIn = (state: CityState) => sum(state.plots.filter(isOn).map((p) => buildings[p.kind].jobs * p.level))
export const storeOf = (state: CityState) => STORE_BASE + STORE_PER_LEVEL * levelsOf(state, 'entrepot')
/** Part des postes occupés : sans ouvriers, une machine tourne moins. */
export const staffOf = (state: CityState) => Math.min(1, state.people / Math.max(1, jobsIn(state)))
const factorOf = ({ state, day }: Game, effect: ModEffect) => state.mods.filter((m) => m.effect === effect && m.until >= day.date).reduce((f, m) => f * m.factor, 1)
/** Fumée qui reste dans un quartier, une fois absorbée par les parcs. */
export const smokeIn = (state: CityState, block: number) => {
  const near = state.plots.filter((p) => blockOf(p.n) === block)
  return Math.max(0, sum(near.map((p) => (p.kind === 'parc' ? -PARK_SMOKE : buildings[p.kind].smoke) * p.level)))
}
export const hasDepot = (state: CityState, plot: CityPlot) => state.plots.some((p) => p.kind === 'entrepot' && blockOf(p.n) === blockOf(plot.n))
export const steamRate = (game: Game) => (1 + BOILER_BONUS * levelsOf(game.state, 'chaudiere', isOn)) * factorOf(game, 'vapeur')
const momentum = (state: CityState) => 1 + streakBonus(state.streak)
const monumentBonus = (state: CityState) => 1 + MONUMENT_BONUS * state.works.monument
export const coinRate = (game: Game) => (COINS_BASE + COINS_PER_PERSON * game.state.people) * taxOf(game.state.trust) * factorOf(game, 'pieces') * monumentBonus(game.state) * momentum(game.state)
export const heatOf = ({ state, day }: Game) => {
  const need = sum(state.plots.filter((p) => p.kind === 'immeuble').map((p) => buildings.immeuble.steam * p.level))
  return need === 0 ? 1 : sum(state.plots.filter((p) => p.kind === 'immeuble').map((p) => day.used[p.n] ?? 0)) / need
}
/** Quantité encore échangeable aujourd'hui : les trains ne roulent qu'avec la vapeur reçue. */
export const tradeLeft = ({ state, day }: Game) => {
  const stations = state.plots.filter((p) => p.kind === 'gare' && isOn(p))
  const run = sum(stations.map((p) => ((TRADE_OUT * p.level + TRAIN_TRADE * state.works.train) * (day.used[p.n] ?? 0)) / steamNeed(p)))
  return Math.max(0, Math.floor(run + 0.001) - day.traded)
}
export function tradePrice(date: ISODate, good: GoodId): { sell: number; buy: number } {
  const [low, high] = tradePrices[good]
  const sell = low + Math.round(randomFrom(`prix:${good}:${date}`)() * (high - low))
  return { sell, buy: Math.ceil(sell * BUY_FACTOR) }
}
export const repairPrice = (plot: CityPlot): Price => {
  const share = (plot.wear / 100) * plot.level * (isBroken(plot) ? BROKEN_FACTOR : 1)
  return { coins: Math.ceil((REPAIR.coins * share) / 10) * 10, metal: Math.ceil(REPAIR.metal * share), gears: 0 }
}
/** Ce qu'une démolition rend. */
export const refundOf = (plot: CityPlot) => ({ coins: Math.floor(plot.paid.coins * DEMOLISH_REFUND), metal: Math.floor(plot.paid.metal * DEMOLISH_REFUND) })

// Production

type Kept = 'coins' | 'metal'
export const isLucky = (date: ISODate, plot: number) => randomFrom(`or:${date}:${plot}`)() < LUCK.chance

/** Laisse une production dans son bâtiment, jusqu'à ce qu'on vienne la ramasser. */
function leave({ day }: Game, plot: CityPlot, good: Kept, amount: number) {
  if (amount <= 0) return
  const lucky = isLucky(day.date, plot.n)
  const { coins = 0, metal = 0, gold } = plot.ready ?? {}
  plot.ready = { coins, metal, ...((gold || lucky) && { gold: true as const }) }
  plot.ready[good] = cents(plot.ready[good] + amount * (lucky ? LUCK.factor : 1))
}
/** Les habitants paient dans tous les bâtiments ouverts ; le métal reste aux fonderies. */
function spread(game: Game, good: Kept, amount: number) {
  const { state } = game
  const open = state.plots.filter((p) => isOn(p) && (p.kind === 'fonderie') === (good === 'metal'))
  const total = sum(open.map((p) => p.level))
  if (total === 0) state[good] = cents(state[good] + amount)
  else for (const p of open) leave(game, p, good, (amount * p.level) / total)
}
/** Ce qu'un appui sur ce bâtiment ferait entrer en réserve. Le métal qui n'y tient pas reste sur place. */
export function harvestOf(state: CityState, { ready }: CityPlot): { coins: number; metal: number; gold: boolean } {
  return { coins: ready?.coins ?? 0, metal: Math.min(ready?.metal ?? 0, Math.max(0, storeOf(state) - state.metal)), gold: ready?.gold === true }
}
function harvest(state: CityState, plot: CityPlot) {
  if (!plot.ready) return
  const { coins, metal } = harvestOf(state, plot)
  state.coins = cents(state.coins + coins)
  state.metal = cents(state.metal + metal)
  const rest = cents(plot.ready.metal - metal)
  if (rest > 0) plot.ready = { coins: 0, metal: rest }
  else delete plot.ready
}
/** Tout ce que la ville possède, ramassé ou non. */
export const wealthOf = (state: CityState, good: Kept) => state[good] + sum(state.plots.map((p) => p.ready?.[good] ?? 0))
/** Paie avec la réserve, puis avec ce qui attend dans les bâtiments. Jamais sous zéro : un travail effacé après coup peut laisser moins que prévu. */
function spend(state: CityState, good: Kept, amount: number) {
  let due = amount
  const take = (have: number) => {
    const part = Math.min(have, due)
    due -= part
    return cents(have - part)
  }
  state[good] = take(state[good])
  for (const p of state.plots) if (p.ready && due > 0) p.ready[good] = take(p.ready[good])
}

/** `plot` : le bâtiment qui a produit. Sans lui, c'est toute la ville qui paie. */
function gain(game: Game, good: GoodId | 'coins', amount: number, plot?: CityPlot) {
  const { state, day } = game
  day.made[good] = cents(day.made[good] + amount)
  // Les vivres vont droit à la réserve : un oubli ne doit affamer personne.
  if (good === 'vivres') state.vivres = cents(Math.min(Math.max(storeOf(state), state.vivres), state.vivres + amount))
  else if (plot) leave(game, plot, good, amount)
  else spread(game, good, amount)
  if (good === 'coins') return
  advance(game, good, amount)
  const { quota } = day
  if (quota?.good === good && !quota.done && day.made[good] >= quota.target) {
    quota.done = true
    state.coins = cents(state.coins + quota.coins)
  }
}

function produce(game: Game, plot: CityPlot, share: number) {
  const { state } = game
  const work = plot.level * share * staffOf(state) * (hasDepot(state, plot) ? 1 + DEPOT_BONUS : 1)
  if (plot.kind === 'etable') gain(game, 'vivres', FOOD_OUT * work * factorOf(game, 'vivres'))
  else if (plot.kind === 'fonderie') gain(game, 'metal', METAL_OUT * work * factorOf(game, 'metal') * momentum(state), plot)
  else if (plot.kind === 'marche') {
    const clients = Math.min(1, state.people / (MARKET_CLIENTS * levelsOf(state, 'marche', isOn)))
    gain(game, 'coins', MARKET_COINS * plot.level * share * staffOf(state) * clients * taxOf(state.trust) * factorOf(game, 'pieces') * monumentBonus(state) * momentum(state), plot)
  }
}

/** Répartit la vapeur : les machines prioritaires d'abord, puis les autres à parts égales de leur besoin. */
function run(game: Game, incoming: number) {
  const { state, day } = game
  day.steam = cents(day.steam + incoming)
  let left = day.spare + incoming
  for (const mode of ['priorite', 'normal'] as const) {
    const open = state.plots.filter((p) => p.mode === mode).map((plot) => ({ plot, need: steamNeed(plot) - (day.used[plot.n] ?? 0) })).filter((x) => x.need > 0.001)
    const total = sum(open.map((x) => x.need))
    if (total === 0 || left <= 0) continue
    const share = Math.min(1, left / total)
    for (const { plot, need } of open) {
      day.used[plot.n] = (day.used[plot.n] ?? 0) + need * share
      produce(game, plot, (need * share) / steamNeed(plot))
    }
    left = Math.max(0, left - total * share)
  }
  day.spare = cents(left)
}

const worked = (day: Pick<Day, 'minutes'>) => Math.round(day.minutes)
function receive(state: CityState, gain: Price, already: Price = { coins: 0, metal: 0, gears: 0 }) {
  state.coins = cents(state.coins + gain.coins - already.coins)
  state.metal = cents(state.metal + gain.metal - already.metal)
  state.gears += gain.gears - already.gears
}
/** Minutes d'un coffre gardé. Les plus anciens n'ont que leur taille. */
export const chestMinutes = ({ tier, minutes }: CityState['chests'][number]) => minutes ?? CHEST_MINUTES[tier]

/** Travail noté : de la vapeur et des pièces, réussi ou raté. */
export function steamIn(game: Game, minutes: number) {
  const { state, day } = game
  const kept = Math.max(0, Math.min(minutes, MAX_DAY_MINUTES - day.minutes))
  const before = worked(day)
  day.minutes += minutes
  // Ouvert tôt, le coffre du jour continue de verser : on ne regrette pas de l'avoir ouvert.
  if (day.opened) receive(state, chestGain(day.date, worked(day), state.people), chestGain(day.date, before, state.people))
  gain(game, 'coins', kept * coinRate(game))
  run(game, kept * steamRate(game))
}

// Quota et contrats

/** Production d'une journée de `minutes` de travail, avec la ville telle qu'elle est. */
export function expected(game: Game, minutes: number): Record<GoodId, number> {
  const trial = copyOf(game)
  trial.day = emptyDay(game.day.date, 0)
  steamIn(trial, minutes)
  return { metal: trial.day.made.metal, vivres: trial.day.made.vivres }
}

function quotaOf(game: Game): Quota | null {
  const { goal, date } = game.day
  if (goal === 0) return null
  const made = expected(game, goal)
  const half = expected(game, goal / 2)
  const target = (g: GoodId) => Math.floor(made[g] * QUOTA_SHARE)
  const goods = (['metal', 'vivres'] as const).filter((g) => made[g] >= 4)
  // Un quota qu'une demi-journée suffit à remplir n'en est pas un, sauf si la ville ne fait rien d'autre.
  const real = goods.filter((g) => half[g] < target(g))
  const pool = real.length > 0 ? real : goods
  const good = pool[Math.floor(randomFrom(`quota:${date}`)() * pool.length)]
  return good ? { good, target: target(good), coins: scaled(QUOTA_COINS, game.state), done: false } : null
}
const scaled = (coins: number, state: CityState) => Math.round((coins * (1 + state.people / 60)) / 10) * 10
export const mondayOf = (date: ISODate) => addDays(date, 1 - weekdayOf(date))

/** Trois contrats, du plus sûr au plus ambitieux, chacun d'un genre différent. `goals` : minutes visées d'ici dimanche, jour par jour. */
export function offersFor(game: Game, goals: number[]): CityOffer[] {
  const days = goals.filter((g) => g > 0)
  if (days.length === 0) return []
  const { state, day } = game
  const made = expected(game, sum(days) / days.length)
  const target: Record<CityOffer['kind'], (tier: 0 | 1 | 2) => number> = {
    metal: (t) => Math.round(made.metal * days.length * contractTiers[t].share),
    vivres: (t) => Math.round(made.vivres * days.length * contractTiers[t].share),
    quotas: (t) => Math.min(days.length, Math.round(days.length * contractTiers[t].share)),
    chantiers: (t) => [2, 4, 6][t]!,
    habitants: (t) => [3, 6, 10][t]!,
  }
  const random = randomFrom(`contrats:${mondayOf(day.date)}`)
  const kinds = (Object.keys(target) as CityOffer['kind'][]).filter((k) => (k !== 'metal' && k !== 'vivres') || made[k] >= 4)
  return ([0, 1, 2] as const).map((tier) => {
    const [kind] = kinds.splice(Math.floor(random() * kinds.length), 1)
    return { kind: kind!, tier, target: Math.max(1, target[kind!](tier)), coins: scaled(contractTiers[tier].coins, state), gears: contractTiers[tier].gears }
  })
}

function advance({ state }: Game, kind: CityOffer['kind'], amount: number) {
  const { contract } = state
  if (!contract?.chosen || contract.done || contract.chosen.kind !== kind) return
  contract.progress = Math.max(0, cents(contract.progress + amount))
  if (contract.progress < contract.chosen.target) return
  contract.done = true
  state.coins = cents(state.coins + contract.chosen.coins)
  state.gears += contract.chosen.gears
  state.trust = clamp(state.trust + contractTiers[contract.chosen.tier as 0 | 1 | 2].win, 0, 100)
}

// Décisions de l'étudiant

const pay = (state: CityState, price: Price) => {
  spend(state, 'coins', price.coins)
  spend(state, 'metal', price.metal)
  state.gears -= price.gears
}
function change({ state, day }: Game, effect: Effect) {
  const { mod } = effect
  for (const good of ['coins', 'metal'] as const) {
    const n = effect[good] ?? 0
    if (n < 0) spend(state, good, -n)
    else state[good] = cents(state[good] + n)
  }
  state.vivres = Math.max(0, cents(state.vivres + (effect.vivres ?? 0)))
  state.people = Math.max(MIN_PEOPLE, state.people + (effect.people ?? 0))
  state.trust = clamp(state.trust + (effect.trust ?? 0), 0, 100)
  // Une décision use les machines, elle n'en casse aucune : la panne vient de la nuit.
  if (effect.wear) for (const p of state.plots) if (buildings[p.kind].machine && !isBroken(p)) p.wear = clamp(p.wear + effect.wear, 0, 99)
  if (mod) state.mods.push({ effect: mod.effect, factor: mod.factor, until: addDays(day.date, mod.days - 1) })
}

/** Applique une décision, puis fait monter la ville si ce chantier y suffit. Elle a été vérifiée quand il l'a prise (`refusal`) : ici, elle passe toujours. */
export function play(game: Game, move: CityMove) {
  apply(game, move)
  promote(game.state)
}
function apply(game: Game, move: CityMove) {
  const { state, day } = game
  const plot = 'plot' in move ? state.plots.find((p) => p.n === move.plot) : undefined
  switch (move.kind) {
    case 'recolter':
      for (const p of state.plots) if (move.plots.includes(p.n)) harvest(state, p)
      return
    case 'construire': {
      if (plot) return
      const price = buildPrice(move.building, 0)
      pay(state, price)
      state.plots.push({ n: move.plot, kind: move.building, level: 1, wear: 0, mode: firstMode(move.building), paid: { coins: price.coins, metal: price.metal } })
      advance(game, 'chantiers', 1)
      return run(game, 0)
    }
    case 'ameliorer': {
      if (!plot) return
      const price = buildPrice(plot.kind, plot.level)
      pay(state, price)
      plot.level++
      plot.paid = { coins: plot.paid.coins + price.coins, metal: plot.paid.metal + price.metal }
      advance(game, 'chantiers', 1)
      return run(game, 0)
    }
    case 'demolir': {
      if (!plot) return
      harvest(state, plot)
      const back = refundOf(plot)
      state.coins = cents(state.coins + back.coins)
      state.metal = cents(state.metal + back.metal)
      state.plots = state.plots.filter((p) => p !== plot)
      delete day.used[plot.n]
      return
    }
    case 'reparer':
      if (!plot) return
      pay(state, repairPrice(plot))
      plot.wear = 0
      return run(game, 0)
    case 'regler':
      if (!plot) return
      plot.mode = move.mode
      return run(game, 0)
    case 'travaux':
      pay(state, workPrice(move.item, state.works[move.item] ?? 0))
      state.works[move.item] = (state.works[move.item] ?? 0) + 1
      return advance(game, 'chantiers', 1)
    case 'commerce': {
      const { sell, buy } = tradePrice(day.date, move.good)
      state[move.good] = Math.max(0, cents(state[move.good] + move.quantity))
      if (move.quantity > 0) spend(state, 'coins', move.quantity * buy)
      else state.coins = cents(state.coins - move.quantity * sell)
      day.traded += Math.abs(move.quantity)
      return
    }
    case 'decision': {
      day.decided = true
      const option = cardOf(move.card, state.people)?.options[move.option]
      if (option) change(game, option.effect)
      return
    }
    case 'contrat':
      if (state.contract) state.contract = { ...state.contract, chosen: move.offer, progress: 0, done: false }
      return
    case 'coffre': {
      const isToday = move.date === day.date
      const kept = state.chests.find((c) => c.date === move.date)
      if (isToday) day.opened = true
      state.chests = state.chests.filter((c) => c.date !== move.date)
      receive(state, chestGain(move.date, isToday ? worked(day) : kept ? chestMinutes(kept) : 0, state.people))
      if (!move.item) return
      if (!state.decor.includes(move.item)) state.decor.push(move.item)
      else if (isToday || kept) state.metal = cents(state.metal + duplicateMetal[decorRarity[move.item]])
      return
    }
    case 'poser': {
      if (move.date === day.date) day.gifted = true
      state.gifts = (state.gifts ?? []).filter((g) => g.date !== move.date)
      // Offert : la démolition n'en rend rien.
      if (plot) plot.level++
      else state.plots.push({ n: move.plot, kind: move.building, level: 1, wear: 0, mode: firstMode(move.building), paid: { coins: 0, metal: 0 } })
      advance(game, 'chantiers', 1)
      return run(game, 0)
    }
    case 'fondation':
    case 'jour':
  }
}

// Le jour et la nuit

/** Un noyau d'habitants ne part jamais. */
export const MIN_PEOPLE = 4

const emptyDay = (date: ISODate, goal: number): Day => ({
  date, goal, minutes: 0, longest: 0, practice: 0, steam: 0, spare: 0, used: {}, made: { metal: 0, vivres: 0, coins: 0 }, quota: null, card: null, decided: false, opened: false, gifted: false, traded: 0,
})

/** Matin : quota, carte du jour, et trois contrats au début de la semaine. `goalOf` : minutes visées un jour donné. */
export function morning(previous: CityState, date: ISODate, goalOf: (date: ISODate) => number): Game {
  const state = structuredClone(previous)
  promote(state)
  const game: Game = { state, day: emptyDay(date, goalOf(date)) }
  const week = mondayOf(date)
  if (state.contract?.week !== week) {
    const goals = Array.from({ length: 8 - weekdayOf(date) }, (_, i) => goalOf(addDays(date, i)))
    state.contract = { week, offers: offersFor(game, goals), chosen: null, progress: 0, done: false }
  }
  game.day.quota = quotaOf(game)
  game.day.card = drawCard(date, state)
  return game
}

export type CauseId = 'base' | 'travail' | 'faim' | 'froid' | 'logement' | 'chomage' | 'fumee' | 'cadre' | 'quota' | 'pannes'
export interface Cause {
  id: CauseId
  value: number
}
/** Ce qui rend les habitants contents ou non, ce soir. La somme est la confiance vers laquelle la ville va. */
export function causesOf(game: Game): Cause[] {
  const { state, day } = game
  const { people, plots } = state
  const calm = day.goal === 0
  const fed = Math.min(1, state.vivres / people)
  const heat = heatOf(game)
  const places = placesIn(state)
  const homeless = Math.max(0, people - places) / people
  const idle = Math.max(0, people - jobsIn(state)) / people
  const houses = levelsOf(state, 'immeuble')
  const smoked = houses === 0 ? 0 : sum(plots.filter((p) => p.kind === 'immeuble').map((p) => p.level * Math.min(1, smokeIn(state, blockOf(p.n)) / BLOCK))) / houses
  const charm = 5 * levelsOf(state, 'parc') + state.works.rues + state.works.lampes + state.works.arbres + 5 * state.works.monument + sum(state.decor.map((d) => decorCharm[decorRarity[d]]))
  const run = day.quota ? (day.quota.done ? Math.max(1, state.quotaRun + 1) : -1) : state.quotaRun
  return [
    { id: 'base', value: TRUST_BASE },
    { id: 'travail', value: -SHORT_DAY_TRUST[gradeOf(day)] },
    { id: 'faim', value: calm || fed >= 1 ? 12 : -Math.round(35 * (1 - fed)) },
    { id: 'froid', value: calm || heat >= 0.99 ? 8 : -Math.round(20 * (1 - heat)) },
    { id: 'logement', value: homeless > 0 ? -Math.round(30 * homeless) - 4 : 4 },
    { id: 'chomage', value: idle < 0.1 ? 6 : -Math.round(25 * idle) },
    { id: 'fumee', value: -Math.round(24 * smoked) },
    { id: 'cadre', value: Math.min(20, Math.round((60 * charm) / people)) },
    { id: 'quota', value: run > 0 ? Math.min(10, 2 * run) : run < 0 ? -10 : 0 },
    { id: 'pannes', value: -Math.min(20, 5 * plots.filter(isBroken).length) },
  ]
}

export const gradeOf = ({ minutes, goal }: Pick<Day, 'minutes' | 'goal'>): DayGrade => (goal === 0 ? 'calme' : worked({ minutes }) >= GOOD_DAY_MINUTES ? 'bonne' : minutes > 0 ? 'faible' : 'vide')

/**
 * La nuit : la veilleuse, le repas, l'usure, la confiance, les arrivées et les départs, puis les comptes.
 * Une journée calme (épreuve, repos, « À plat ») ne coûte rien : ni repas, ni usure, ni départ, ni quota.
 * `first` : jour de la fondation, rarement complet, qui ne compte pas contre la ville.
 */
export function night(game: Game, first = false): CityState {
  const { state, day } = game
  const real = gradeOf(day)
  const grade: DayGrade = first && real !== 'bonne' ? 'calme' : real
  const calm = grade === 'calme'
  const before = { people: state.people, trust: state.trust }
  state.emptyDays = grade === 'vide' ? state.emptyDays + 1 : 0
  /** Après une longue absence, la ville dort : elle ne perd plus rien. */
  const asleep = state.emptyDays > LOSS_DAYS
  let hungry = 0
  const broken: number[] = []
  let contract: CityReport['contract'] = null
  let lost: CityReport['lost']
  let extra: CityReport['night']
  const streak = state.streak ?? 0
  if (!calm) state.streak = grade === 'bonne' ? streak + 1 : grade === 'faible' ? Math.floor(streak / 2) : 0

  if (!asleep) {
    run(game, PILOT_STEAM * PILOT_AFTER[state.report?.grade ?? 'bonne'])
    gain(game, 'coins', day.spare * SPARE_STEAM_COINS)
    if (day.minutes > 0) {
      extra = { coins: cents(day.made.coins * NIGHT_SHARE), metal: cents(day.made.metal * NIGHT_SHARE) }
      spread(game, 'coins', extra.coins)
      spread(game, 'metal', extra.metal)
    }
    const loss = calm ? null : lossOf(day.date, worked(day), state.people)
    if (loss) {
      lost = { coins: Math.min(loss.coins, Math.floor(wealthOf(state, 'coins'))), metal: Math.min(loss.metal, Math.floor(wealthOf(state, 'metal'))) }
      change(game, { coins: -lost.coins, metal: -lost.metal, wear: loss.wear })
    }
    const causes = causesOf(game)
    const target = clamp(sum(causes.map((c) => c.value)), 0, 100)
    state.trust = cents(clamp(state.trust + clamp(target - state.trust, calm ? 0 : -TRUST_FALL, TRUST_RISE), 0, 100))

    const eaten = Math.min(state.vivres, state.people)
    if (!calm) {
      hungry = state.people - Math.floor(eaten)
      state.vivres = cents(state.vivres - eaten)
      wearOut(game, broken)
    }
    const places = placesIn(state)
    const leaving = calm ? 0 : Math.ceil(hungry * 0.15) + Math.ceil(Math.max(0, state.people - places) * 0.5) + (state.trust < TRUST_LEAVE ? Math.ceil(state.people * 0.04) : 0) + (grade === 'vide' ? Math.ceil(state.people * EMPTY_DAY_LEAVE) : 0)
    const stations = sum(state.plots.filter((p) => p.kind === 'gare' && isOn(p)).map((p) => (p.level * (day.used[p.n] ?? 0)) / steamNeed(p)))
    // Sans travail, aucun train n'arrive.
    const coming = hungry > 0 || grade === 'vide' || state.trust < TRUST_ARRIVE ? 0 : Math.round((ARRIVALS.least + state.people * ARRIVALS.share + stations + (state.trust - TRUST_ARRIVE) / ARRIVALS.perTrust) * factorOf(game, 'arrivees'))
    const people = Math.max(MIN_PEOPLE, state.people - leaving + clamp(places - state.people, 0, coming))
    advance(game, 'habitants', people - state.people)
    state.people = people

    if (day.quota && !calm) state.quotaRun = day.quota.done ? Math.max(0, state.quotaRun) + 1 : Math.min(0, state.quotaRun) - 1
    if (day.quota?.done) advance(game, 'quotas', 1)
  }
  if (weekdayOf(day.date) === 7 && state.contract?.chosen) {
    contract = state.contract.done ? 'tenu' : 'rate'
    if (contract === 'rate' && !asleep) state.trust = clamp(state.trust - contractTiers[state.contract.chosen.tier as 0 | 1 | 2].fail, 0, 100)
  }
  const minutes = worked(day)
  const tier = chestTier(day.date, minutes)
  if (tier && !day.opened) state.chests.push({ date: day.date, tier, minutes })
  if (!day.gifted && earnsGift({ ...day, minutes })) state.gifts = [...(state.gifts ?? []), { date: day.date, minutes }]
  state.mods = state.mods.filter((m) => m.until > day.date)
  if (day.card) state.seen = [day.card, ...state.seen].slice(0, CARD_MEMORY)
  state.report = {
    date: day.date, grade, minutes: day.minutes, metal: day.made.metal, vivres: day.made.vivres, coins: day.made.coins, people: state.people - before.people,
    trust: cents(state.trust - before.trust), hungry, quota: day.quota && !calm && !asleep ? (day.quota.done ? 'tenu' : 'rate') : null, contract, broken, ...(lost && { lost }), ...(extra && { night: extra }),
    streak: { from: streak, to: state.streak ?? 0 },
  }
  return state
}

/** Une machine s'use en tournant, et plus encore si la vapeur lui manque : les tuyaux gèlent. Les ateliers soignent les plus usées. */
function wearOut(game: Game, broken: number[]) {
  const { state, day } = game
  const share = (p: CityPlot) => (steamNeed(p) > 0 ? Math.min(1, (day.used[p.n] ?? 0) / steamNeed(p)) : 1)
  let care = sum(state.plots.filter((p) => p.kind === 'atelier' && isOn(p)).map((p) => REPAIR_OUT * p.level * share(p))) * staffOf(state)
  const machines = state.plots.filter((p) => buildings[p.kind].machine && isOn(p))
  for (const p of machines) p.wear = Math.min(100, cents(p.wear + WEAR_RUN * share(p) + (share(p) < 0.5 ? WEAR_COLD : 0)))
  for (const p of machines.sort((a, b) => b.wear - a.wear)) {
    const fixed = Math.min(care, p.wear)
    care -= fixed
    p.wear = cents(p.wear - fixed)
    if (isBroken(p)) broken.push(p.n)
  }
}
