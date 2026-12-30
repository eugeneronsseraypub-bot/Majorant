/** Ce que l'écran de la ville dit : effets d'un choix, raisons de la confiance, et ce qui demande une décision. Fonctions pures. */
import { buildingLabels, modLabels } from '../domain/city-labels'
import { formatMinutes } from '../domain/dates'
import type { BuildingId, CityPlot, CityState } from '../domain/schema'
import { canHarvest, type City } from './city'
import { giftKinds } from './city-chest'
import type { Effect } from './city-decisions'
import { BOILER_BONUS, buildings, CHEST_MINUTES, DEPOT_BONUS, EVENING_SINCE, firstCity, FOOD_OUT, HOUSE_PLACES, MARKET_COINS, METAL_OUT, PARK_SMOKE, REPAIR_OUT, STORE_PER_LEVEL, TRADE_OUT, TRUST_LEAVE, type Price } from './city-rules'
import { harvestOf, isBroken, placesIn, steamNeed, type CauseId, type Game } from './city-sim'

const signed = (n: number) => `${n > 0 ? '+' : '−'}${Math.abs(n).toLocaleString('fr-FR')}`
const some = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('fr-FR')} ${n > 1 ? many : one}`

export const priceWords = ({ coins, metal, gears }: Price) =>
  [coins > 0 && some(coins, 'pièce'), metal > 0 && `${metal} de métal`, gears > 0 && some(gears, 'engrenage')].filter((x) => x !== false).join(', ') || 'Gratuit'

/** Effets annoncés avant de choisir : jamais de mauvaise surprise. */
export function effectWords(e: Effect): string {
  const parts = [
    e.coins && `${signed(e.coins)} pièces`,
    e.metal && `${signed(e.metal)} métal`,
    e.vivres && `${signed(e.vivres)} vivres`,
    e.people && `${signed(e.people)} habitants`,
    e.trust && `${signed(e.trust)} confiance`,
    e.wear && `${signed(e.wear)} d’usure`,
    e.mod && `${signed(Math.round((e.mod.factor - 1) * 100))} % ${modLabels[e.mod.effect]}, ${some(e.mod.days, 'jour')}`,
  ].filter((x) => typeof x === 'string')
  return parts.join(' · ') || 'Rien ne change'
}

/** Ce que donne un bâtiment à ce niveau, à pleine vapeur. */
export function outputWords(kind: BuildingId, level: number): string {
  const { jobs, steam } = buildings[kind]
  const made: Record<BuildingId, string> = {
    immeuble: `${HOUSE_PLACES * level} habitants`,
    etable: `${FOOD_OUT * level} vivres par jour`,
    fonderie: `${METAL_OUT * level} de métal par jour`,
    gare: `${TRADE_OUT * level} échanges par jour`,
    chaudiere: `+${Math.round(BOILER_BONUS * level * 100)} % de vapeur`,
    entrepot: `+${STORE_PER_LEVEL * level} de réserve, +${Math.round(DEPOT_BONUS * 100)} % pour les voisines`,
    parc: `${PARK_SMOKE * level} fumées avalées`,
    atelier: `${REPAIR_OUT * level} d’usure en moins par nuit`,
    marche: `${MARKET_COINS * level} pièces par jour`,
  }
  return [made[kind], jobs > 0 && `${jobs * level} emploi${jobs * level > 1 ? 's' : ''}`, steam > 0 && `${steam * level} de vapeur`].filter((x) => x !== false).join(' · ')
}

export const causeWords: Record<CauseId, { good: string; bad: string }> = {
  base: { good: 'Départ', bad: 'Départ' },
  travail: { good: 'Machines bien menées', bad: 'Trop peu de travail noté' },
  faim: { good: 'Tout le monde mange', bad: 'Des habitants ont faim' },
  froid: { good: 'Immeubles chauffés', bad: 'Immeubles froids' },
  logement: { good: 'Un toit pour tous', bad: 'Pas assez de logements' },
  chomage: { good: 'Du travail pour tous', bad: 'Trop peu d’emplois' },
  fumee: { good: 'Air propre', bad: 'Fumée près des immeubles' },
  cadre: { good: 'Belle ville', bad: 'Belle ville' },
  quota: { good: 'Quotas tenus', bad: 'Quota pas tenu' },
  pannes: { good: 'Aucune panne', bad: 'Machines en panne' },
}

/** Où poser un bâtiment offert : un terrain libre, sinon un bâtiment du même genre à agrandir. */
export function giftPlot({ game, plots, gifts }: City): number {
  const { state } = game
  const free = Array.from({ length: plots }, (_, n) => n).find((n) => !state.plots.some((p) => p.n === n))
  const kinds = giftKinds(gifts[0]?.minutes ?? 0)
  return free ?? state.plots.find((p) => kinds.includes(p.kind) && !isBroken(p))?.n ?? 0
}

export interface Ready {
  plot: number
  coins: number
  metal: number
  gold: boolean
  /** Il reste du métal que la réserve ne peut pas prendre. */
  full: boolean
}
/** Bâtiments où quelque chose attend d'être ramassé. */
export const readyIn = ({ game: { state } }: City): Ready[] =>
  state.plots.flatMap((p) => {
    const got = harvestOf(state, p)
    const full = (p.ready?.metal ?? 0) - got.metal >= 1
    return canHarvest(got) || full ? [{ plot: p.n, ...got, full }] : []
  })
/** « 120 pièces, 8 de métal ». */
export const harvestWords = ({ coins, metal }: Pick<Ready, 'coins' | 'metal'>) => priceWords({ coins: Math.floor(coins), metal: Math.floor(metal), gears: 0 })

export type Place = { plot: number } | 'devoirs' | 'commerce' | 'coffre' | 'ville' | 'recolte'
export interface Alert {
  id: string
  text: string
  urgent: boolean
  go: Place
}

const WORN = 70
/** Vapeur reçue et demandée aujourd'hui par les machines allumées. */
export function steamOf({ state, day }: Game): { got: number; need: number } {
  const sum = (f: (p: CityPlot) => number) => Math.round(state.plots.reduce((total, p) => total + f(p), 0))
  return { got: sum((p) => Math.min(steamNeed(p), day.used[p.n] ?? 0)), need: sum(steamNeed) }
}

export type BubbleIcon = 'panne' | 'froid' | 'usure' | 'coffre' | 'decision' | 'plus' | 'pieces' | 'metal'
/** Ce que le dessin montre. Les bulles sont au-dessus d'un terrain, ou de la place si `plot` est nul. */
export interface CityScene {
  state: CityState
  plots: number
  /** Étages de la tour de l'horloge. */
  stage: number
  lit: (plot: CityPlot) => boolean
  bubbles: { plot: number | null; icon: BubbleIcon; urgent: boolean; gold?: boolean }[]
}
/** `taken` : bâtiments qu'on vient de toucher, avant même que ce soit écrit. */
export function sceneOf(city: City, taken: ReadonlySet<number> = new Set()): CityScene {
  const { game, plots, proven, chests } = city
  const { state, day } = game
  const calm = day.goal === 0
  // Avant le premier travail noté, les machines dorment : la ville s'éveille avec toi.
  const lit = (p: CityPlot) => {
    if (isBroken(p) || p.mode === 'arret') return false
    const need = steamNeed(p)
    return calm || (need > 0 ? (day.used[p.n] ?? 0) >= need * 0.5 : day.steam > 0)
  }
  const bubbles: CityScene['bubbles'] = []
  if (chests.length > 0) bubbles.push({ plot: null, icon: 'coffre', urgent: false })
  if (day.card && !day.decided) bubbles.push({ plot: null, icon: 'decision', urgent: false })
  const ready = new Map(readyIn(city).filter((r) => !taken.has(r.plot)).map((r) => [r.plot, r]))
  for (const p of state.plots) {
    const full = ready.get(p.n)
    if (isBroken(p)) bubbles.push({ plot: p.n, icon: 'panne', urgent: true })
    if (full) bubbles.push({ plot: p.n, icon: p.kind === 'fonderie' ? 'metal' : 'pieces', urgent: false, gold: full.gold })
    else if (isBroken(p)) continue
    else if (p.wear >= WORN) bubbles.push({ plot: p.n, icon: 'usure', urgent: false })
    else if (!calm && day.steam > 0 && p.kind === 'immeuble' && !lit(p)) bubbles.push({ plot: p.n, icon: 'froid', urgent: true })
  }
  const free = Array.from({ length: plots }, (_, n) => n).filter((n) => !state.plots.some((p) => p.n === n))
  if (state.coins >= Math.min(...Object.values(buildings).map((b) => b.coins))) for (const n of free) bubbles.push({ plot: n, icon: 'plus', urgent: false })
  return { state, plots, stage: Math.min(9, Math.floor(Math.sqrt(proven * 1.2))), lit, bubbles }
}

/** Une ville prospère, montrée avant la fondation : elle n'est à personne. */
export function showcase(): CityScene {
  const kinds: BuildingId[] = ['immeuble', 'immeuble', 'parc', 'marche', 'etable', 'fonderie', 'chaudiere', 'atelier', 'gare', 'immeuble', 'entrepot', 'fonderie', 'immeuble', 'parc', 'etable', 'immeuble']
  const state: CityState = {
    ...firstCity(), people: 90, trust: 85, works: { rues: 4, lampes: 5, arbres: 6, train: 2, monument: 5 }, decor: ['fontaine', 'banc', 'fanion', 'parterre', 'kiosque', 'oiseaux', 'dirigeable'],
    plots: kinds.map((kind, n) => ({ n, kind, level: 1 + ((n * 5) % 6), wear: 0, mode: 'normal', paid: { coins: 0, metal: 0 } })),
  }
  return { state, plots: 16, stage: 4, lit: () => true, bubbles: [] }
}

/** Ce qui attend le chef de la ville, le plus grave d'abord. */
export function alertsOf(city: City): Alert[] {
  const { game, tonight, chests } = city
  const { state, day } = game
  const list: Alert[] = []
  const add = (id: string, urgent: boolean, go: Place, text: string) => list.push({ id, urgent, go, text })
  const label = (p: CityPlot) => buildingLabels[p.kind].name
  const broken = state.plots.filter(isBroken)
  const calm = day.goal === 0
  if (broken[0]) add('panne', true, { plot: broken[0].n }, broken.length > 1 ? `${broken.length} machines en panne` : `${label(broken[0])} en panne`)
  if (tonight.hungry > 0 && !calm) add('faim', true, 'commerce', `${some(tonight.hungry, 'habitant')} sans repas ce soir`)
  if (state.trust < TRUST_LEAVE + 5) add('confiance', true, 'ville', 'Des habitants veulent partir')
  if (state.people > placesIn(state)) add('toit', true, 'ville', `${some(state.people - placesIn(state), 'habitant')} sans logement`)
  const worn = state.plots.filter((p) => !isBroken(p) && p.wear >= WORN).sort((a, b) => b.wear - a.wear)
  if (worn[0]) add('usure', false, { plot: worn[0].n }, worn.length > 1 ? `${worn.length} machines près de la panne` : `${label(worn[0])} près de la panne`)
  const ready = readyIn(city).filter(canHarvest)
  if (ready.length > 0) add('recolte', false, 'recolte', `À ramasser : ${harvestWords(ready.reduce((sum, r) => ({ coins: sum.coins + r.coins, metal: sum.metal + r.metal }), { coins: 0, metal: 0 }))}`)
  if (city.gifts.length > 0) add('cadeau', false, { plot: giftPlot(city) }, city.gifts.length > 1 ? `${city.gifts.length} bâtiments offerts à poser` : 'Un bâtiment offert à poser')
  if (chests.length > 0) add('coffre', false, 'coffre', chests.length > 1 ? `${chests.length} coffres à ouvrir` : 'Un coffre à ouvrir')
  if (day.card && !day.decided) add('decision', false, 'devoirs', 'Une décision à prendre')
  if (state.contract && !state.contract.chosen && state.contract.offers.length > 0) add('contrat', false, 'devoirs', 'Contrat de la semaine à signer')
  const missing = CHEST_MINUTES.simple - city.feat.minutes
  if (missing > 0 && !calm && !city.isFirst && day.date >= EVENING_SINCE) add('soir', false, 'coffre', `Encore ${formatMinutes(missing)} avant le coffre du soir`)
  return list
}
