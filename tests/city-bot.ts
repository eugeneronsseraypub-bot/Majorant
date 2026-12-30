/** Joueur automatique : il travaille, décide et construit comme quelqu'un d'attentif, sans calcul savant. Sert à juger l'équilibre sur des mois. */
import { addDays } from '../src/domain/dates'
import type { BuildingId, CityMove, CityReport, NewEntity, Workspace } from '../src/domain/schema'
import { canHarvest, cityOf, refusal, type City } from '../src/planning/city'
import { chestItem, giftKinds } from '../src/planning/city-chest'
import { cardOf } from '../src/planning/city-decisions'
import { buildPrice, workPrice } from '../src/planning/city-rules'
import { expected, harvestOf, isBroken, jobsIn, placesIn, smokeIn, steamNeed, steamRate, tradeLeft, tradePrice } from '../src/planning/city-sim'
import { attempt, chapter, skill, workspace } from './factories'

type Decided = CityMove extends infer M ? (M extends CityMove ? Omit<NewEntity<M>, 'date'> & { date?: string } : never) : never
export interface Season {
  days: { date: string; people: number; trust: number; coins: number; metal: number; vivres: number; gears: number; built: number; levels: number; plots: number; rank: number; report: CityReport }[]
  city: City
  ws: Workspace
}
export interface Player {
  /** Minutes de travail du jour n (0 : le premier). */
  minutes: (n: number) => number
  /** Il ouvre la ville ce jour-là. */
  plays?: (n: number) => boolean
  /** Compétences prouvées par semaine. */
  proofs?: number
  tier?: 0 | 1 | 2
}

export function season(start: string, length: number, { minutes, plays = () => true, proofs = 4, tier = 1 }: Player): Season {
  let seq = 0
  const ws = workspace({
    chapters: Array.from({ length: 20 }, (_, i) => chapter({ id: `c${i}` })),
    skills: Array.from({ length: 160 }, (_, i) => skill({ id: `k${i}`, chapterId: `c${Math.floor(i / 8)}` })),
  })
  const stamp = (date: string, time: string) => {
    const iso = new Date(new Date(`${date}T${time}`).getTime() + seq++ % 60000).toISOString()
    return { createdAt: iso, updatedAt: iso }
  }
  ws.city.push({ id: 'fondation', kind: 'fondation', date: start, ...stamp(start, '08:00:00') })
  const days: Season['days'] = []
  const typical = Array.from({ length: 7 }, (_, i) => minutes(i)).reduce((a, b) => a + b, 0) / 7
  let proven = 0
  let built = 0
  let city!: City
  for (let n = 0; n < length; n++) {
    const date = addDays(start, n)
    const look = (time: string) => (city = cityOf({ ...ws }, new Date(new Date(`${date}T${time}`).getTime() + 59000), 2)!)
    built = 0
    const act = (time: string, move: Decided) => {
      const full = { ...move, date: move.date ?? date, id: `m${seq}`, ...stamp(date, time) } as CityMove
      if (refusal(city, full)) return false
      ws.city.push(full)
      look(time)
      return true
    }
    const total = minutes(n)
    for (const [i, time] of ['17:00:00', '19:00:00', '21:00:00'].entries()) {
      const part = Math.round(total / 3)
      if (part > 0) {
        const hard = i === 2 && proven < 160 && (n + 1) * (proofs / 7) > proven
        ws.attempts.push(attempt({ id: `a${seq}`, date, minutes: part, result: hard ? 'reussi' : 'partiel', stage: hard && proven % 5 === 4 ? 'difficile' : 'application', skillIds: hard ? [`k${proven++}`] : [], ...stamp(date, time) }))
      }
      look(time)
      if (plays(n)) built += turn(city, () => city, (m) => act(time, m), tier, i === 2, typical)
    }
    look('22:00:00')
    for (const day of city.toSettle) ws.city.push({ id: `jour-${day.date}`, kind: 'jour', ...day, ...stamp(date, '22:00:00') })
    // Le journal reste court : ce qui est arrêté ne sert plus.
    const { state } = city.game
    days.push({ date, people: state.people, trust: state.trust, coins: state.coins, metal: state.metal, vivres: state.vivres, gears: state.gears, built, levels: state.plots.reduce((s, p) => s + p.level, 0), plots: city.plots, rank: state.rank ?? 1, report: city.tonight })
  }
  return { days, city, ws }
}

function turn(_: City, now: () => City, act: (m: Decided) => boolean, tier: 0 | 1 | 2, last: boolean, minutes: number): number {
  let built = 0
  const state = () => now().game.state
  const full = state().plots.filter((p) => canHarvest(harvestOf(state(), p))).map((p) => p.n)
  if (full.length > 0) act({ kind: 'recolter', plots: full })
  const { card, decided } = now().game.day
  if (card && !decided) {
    const options = cardOf(card, state().people)!.options
    const score = options.map(({ effect: e }) => (e.trust ?? 0) * 25 + (e.coins ?? 0) + (e.metal ?? 0) * 15 + (e.vivres ?? 0) * 8 + (e.people ?? 0) * 30 - (e.wear ?? 0) * 12 + (e.mod ? (e.mod.factor - 1) * e.mod.days * 250 : 0))
    for (const [option] of score.map((s, i) => [i, s] as const).sort((a, b) => b[1] - a[1])) if (act({ kind: 'decision', card, option })) break
  }
  const offer = state().contract?.offers.find((o) => o.tier === tier)
  if (offer && !state().contract!.chosen) act({ kind: 'contrat', offer })
  for (const p of state().plots) if (p.wear >= 60) act({ kind: 'reparer', plot: p.n })
  if (last) for (const c of now().chests) act({ kind: 'coffre', date: c.date, item: chestItem(c.date, c.tier, new Set(state().decor)) ?? undefined })
  if (last) for (const g of now().gifts) place(now(), g, act)
  if (state().vivres < state().people && tradeLeft(now().game) > 0) {
    const missing = Math.ceil(state().people - state().vivres)
    act({ kind: 'commerce', good: 'vivres', quantity: Math.min(missing, tradeLeft(now().game), Math.floor(state().coins / tradePrice(now().game.day.date, 'vivres').buy)) })
  }
  // Trop de pièces, pas assez de métal : il en achète.
  if (tradeLeft(now().game) > 0 && state().metal < 60 && state().coins > 2500) act({ kind: 'commerce', good: 'metal', quantity: Math.min(tradeLeft(now().game), Math.floor(state().coins / 2 / tradePrice(now().game.day.date, 'metal').buy)) })
  for (let i = 0; i < 12; i++) {
    const move = wish(now(), minutes)
    if (!move || !act(move)) break
    built++
  }
  return built
}

/** Bâtiment offert : sur un terrain libre, sinon un niveau de plus. */
function place(city: City, gift: City['gifts'][number], act: (m: Decided) => boolean) {
  const kinds = giftKinds(gift.minutes)
  const free = Array.from({ length: city.plots }, (_, n) => n).find((n) => !city.game.state.plots.some((p) => p.n === n))
  const own = city.game.state.plots.filter((p) => kinds.includes(p.kind) && !isBroken(p)).sort((a, b) => a.level - b.level)[0]
  if (free !== undefined) act({ kind: 'poser', date: gift.date, plot: free, building: kinds[0]! })
  else if (own) act({ kind: 'poser', date: gift.date, plot: own.n, building: own.kind })
}

/** Le manque le plus pressant d'abord. Trop de machines pour la vapeur : une chaudière, pas une machine de plus. */
function wish(city: City, minutes: number): Decided | null {
  const { game, plots } = city
  const { state } = game
  const made = expected(game, minutes)
  const need = state.plots.reduce((s, p) => s + steamNeed(p), 0)
  const steam = minutes * steamRate(game)
  const free = Array.from({ length: plots }, (_, n) => n).filter((n) => !state.plots.some((p) => p.n === n))
  const metalGoal = 1.5 * buildPrice('etable', Math.max(1, ...state.plots.map((p) => p.level)) - 1).metal
  // Chaque besoin en proportion de ce qu'il faudrait : le plus petit passe devant.
  const ratios: [BuildingId, number][] = [
    ['etable', made.vivres / (state.people * 1.1)],
    ['fonderie', made.metal / metalGoal],
    ['immeuble', placesIn(state) / (state.people + 6)],
    ['marche', jobsIn(state) / (state.people * 0.95)],
  ]
  const steamed = steam / need
  const list = ratios.filter(([, r]) => r < 1).sort((x, y) => x[1] - y[1]).map(([kind]) => kind)
  // Trop de machines pour la vapeur : une chaudière d'abord.
  if (steamed < 0.95 && list[0] !== 'immeuble') list.unshift('chaudiere')
  if (state.plots.some((p) => p.kind === 'immeuble' && smokeIn(state, Math.floor(p.n / 4)) > 0)) list.push('parc')
  if (state.plots.filter((p) => p.wear > 40).length > 1) list.push('atelier')
  for (const kind of new Set([...list, 'gare', 'marche', 'entrepot', 'atelier', 'parc', 'immeuble', 'chaudiere'] as BuildingId[])) {
    const urgent = list.includes(kind)
    const have = state.plots.filter((p) => p.kind === kind && !isBroken(p)).sort((a, b) => a.level - b.level)[0]
    const site = free.find((n) => (kind === 'immeuble' || kind === 'parc' ? n % 8 < 4 : n % 8 >= 4)) ?? free[0]
    const moves: Decided[] = []
    if (site !== undefined && (urgent || !have) && (!have || have.level > 2)) moves.push({ kind: 'construire', plot: site, building: kind })
    if (have) moves.push({ kind: 'ameliorer', plot: have.n })
    for (const m of moves) if (refusal(city, { ...m, id: 'x', date: game.day.date, createdAt: '', updatedAt: '' } as CityMove) === null) return m
    if (urgent && list[0] === kind) break
  }
  const cheap = (['arbres', 'lampes', 'rues', 'train', 'monument'] as const).map((w) => ({ w, p: workPrice(w, state.works[w]) })).filter(({ p }) => p.coins <= state.coins * 0.3 && p.metal <= state.metal * 0.5 && p.gears <= state.gears)
  return cheap[0] ? { kind: 'travaux', item: cheap[0].w } : null
}
