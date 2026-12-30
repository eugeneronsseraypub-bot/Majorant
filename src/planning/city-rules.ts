/**
 * Barème de la ville : tous les nombres du jeu, et rien d'autre. Changer l'équilibre se fait ici,
 * puis `tests/city-balance.test.ts` rejoue plusieurs mois.
 */
import type { BuildingId, CityState, DayGrade, DecorId, GoodId, SteamMode, WorkId } from '../domain/schema'

/** Au-delà, une journée notée n'est plus crédible : le surplus ne rapporte rien. */
export const MAX_DAY_MINUTES = 14 * 60

/** Vapeur : une par minute notée, réussie ou ratée. Chaque niveau de chaudière en tire davantage. */
export const BOILER_BONUS = 0.15
/** Veilleuse : la vapeur d'une nuit sans travail. Elle baisse après une journée faible et s'éteint après une journée vide. */
export const PILOT_STEAM = 20
export const PILOT_AFTER = { bonne: 1, calme: 1, faible: 0.5, vide: 0 } as const
/** Pièces pour une vapeur dont aucune machine n'a voulu. */
export const SPARE_STEAM_COINS = 1

/** À partir d'ici, la journée est bonne. */
export const GOOD_DAY_MINUTES = 120
/** Confiance perdue quand les machines ont trop peu tourné. */
export const SHORT_DAY_TRUST: Record<DayGrade, number> = { bonne: 0, calme: 0, faible: 10, vide: 20 }
/** Part des habitants qui partent après une journée sans travail noté, en plus des autres raisons. */
export const EMPTY_DAY_LEAVE = 0.05
/** Une longue absence ne vide pas la ville : au-delà, elle dort sans rien perdre de plus. */
export const LOSS_DAYS = 3

export interface Building {
  coins: number
  metal: number
  /** Vapeur demandée par jour et par niveau. */
  steam: number
  /** Emplois par niveau. */
  jobs: number
  /** Une machine s'use et peut tomber en panne. */
  machine: boolean
  /** Gêne les immeubles du même quartier. */
  smoke: number
}
export const buildings: Record<BuildingId, Building> = {
  immeuble: { coins: 450, metal: 0, steam: 5, jobs: 0, machine: false, smoke: 0 },
  etable: { coins: 450, metal: 0, steam: 12, jobs: 4, machine: true, smoke: 0 },
  fonderie: { coins: 700, metal: 0, steam: 24, jobs: 8, machine: true, smoke: 1 },
  gare: { coins: 1100, metal: 25, steam: 14, jobs: 4, machine: true, smoke: 0 },
  chaudiere: { coins: 1000, metal: 20, steam: 0, jobs: 3, machine: true, smoke: 1 },
  entrepot: { coins: 500, metal: 12, steam: 0, jobs: 2, machine: false, smoke: 0 },
  parc: { coins: 350, metal: 0, steam: 0, jobs: 1, machine: false, smoke: 0 },
  atelier: { coins: 600, metal: 15, steam: 8, jobs: 3, machine: true, smoke: 0 },
  marche: { coins: 800, metal: 15, steam: 10, jobs: 5, machine: true, smoke: 0 },
}
/** Ce que donne un niveau par jour, à pleine vapeur et avec assez d'ouvriers. */
export const HOUSE_PLACES = 12
export const FOOD_OUT = 24
export const METAL_OUT = 16
export const MARKET_COINS = 130
/** Habitants qu'il faut à un marché, par niveau, pour vendre à plein. */
export const MARKET_CLIENTS = 20
export const TRADE_OUT = 14
/** Quantité de plus à échanger par niveau de train, si une gare tourne. */
export const TRAIN_TRADE = 3
export const REPAIR_OUT = 7
export const PARK_SMOKE = 2
/** Un entrepôt dans le quartier : les machines voisines y gagnent. */
export const DEPOT_BONUS = 0.15
export const STORE_BASE = 120
export const STORE_PER_LEVEL = 120

/** Pièces par minute notée : une part fixe, une part versée par les habitants. */
export const COINS_BASE = 5
export const COINS_PER_PERSON = 0.05
/** Un habitant qui te fait confiance paie mieux. */
export const taxOf = (trust: number) => 0.75 + trust / 200
export const MONUMENT_BONUS = 0.02

/** L'équipe de nuit refait cette part de la journée : une récolte attend le matin, d'autant plus belle que la veille a été travaillée. */
export const NIGHT_SHARE = 0.3
/** Un bâtiment est doré certains jours : ce qu'il produit ce jour-là compte plusieurs fois. */
export const LUCK = { chance: 0.1, factor: 3 } as const
/** Élan : ce que chaque bonne journée de suite ajoute aux pièces et au métal. Une journée faible en perd la moitié, une journée vide tout. */
export const STREAK = { step: 0.03, most: 0.3 } as const
export const streakBonus = (streak = 0) => Math.min(STREAK.most, STREAK.step * streak)
/** Bâtiments pleins à partir desquels un seul appui vide tout. */
export const MANY_READY = 10

/** Usure : par jour à pleine vapeur, et en plus si la vapeur a manqué. */
export const WEAR_RUN = 5
export const WEAR_COLD = 9
export const REPAIR = { coins: 90, metal: 4 } as const
/** Une machine déjà en panne coûte plus cher qu'un entretien. */
export const BROKEN_FACTOR = 2

/** Chaque niveau ajoute cette part du premier prix. */
export const LEVEL_STEP = 0.5
export const GEARS_FROM_LEVEL = 3
export const MAX_GEARS = 4
export const DEMOLISH_REFUND = 0.4

export const works: Record<WorkId, { coins: number; step: number; metal: number; gears: number }> = {
  rues: { coins: 200, step: 0.3, metal: 2, gears: 0 },
  lampes: { coins: 180, step: 0.3, metal: 3, gears: 0 },
  arbres: { coins: 150, step: 0.3, metal: 0, gears: 0 },
  train: { coins: 500, step: 0.3, metal: 10, gears: 0 },
  monument: { coins: 1800, step: 0.15, metal: 40, gears: 4 },
}

/** Terrains ouverts à la fondation, puis un par chapitre lancé et un autre par chapitre fini. */
export const FIRST_PLOTS = 8
export const CHAPTER_START = 3
/** Terrains d'un même quartier. */
export const BLOCK = 4
export const blockOf = (n: number) => Math.floor(n / BLOCK)

/** Confiance : point de départ, puis ce qui l'augmente ou la baisse. */
export const TRUST_BASE = 35
export const TRUST_RISE = 6
export const TRUST_FALL = 12
/** Sous ce seuil, des habitants partent ; au-dessus de l'autre, il en arrive. */
export const TRUST_LEAVE = 30
export const TRUST_ARRIVE = 45
/** Habitants qui arrivent chaque nuit : un minimum, une part de la ville, et un de plus pour tant de confiance. */
export const ARRIVALS = { least: 2, share: 0.03, perTrust: 12 } as const

/** Le quota demande cette part de ce que la ville peut produire si l'objectif de travail est tenu. */
export const QUOTA_SHARE = 0.7
export const QUOTA_COINS = 120
/** Contrats, du plus sûr au plus ambitieux. */
export const contractTiers = [
  { share: 0.6, coins: 400, gears: 1, win: 4, fail: 5 },
  { share: 0.9, coins: 900, gears: 3, win: 7, fail: 8 },
  { share: 1.2, coins: 1700, gears: 6, win: 10, fail: 12 },
] as const

/** Prix d'une unité à la gare ; il change chaque jour. */
export const tradePrices: Record<GoodId, readonly [number, number]> = { metal: [13, 23], vivres: [6, 12] }
export const BUY_FACTOR = 1.6

/** Soirées jugées selon ces règles à partir de ce jour : une règle nouvelle ne punit pas le passé. */
export const EVENING_SINCE = '2026-12-31'
export type ChestTier = 'simple' | 'beau' | 'grand'
/** Minutes notées dans la journée pour chaque coffre. */
export const CHEST_MINUTES: Record<ChestTier, number> = { simple: 120, beau: 180, grand: 240 }
/** À deux heures `first`, puis tant par minute de plus : 200 pièces à 2 h, 500 à 3 h, 800 à 4 h. */
export const chestRates = { coins: { first: 200, perMinute: 5, least: 80 }, metal: { first: 10, perMinute: 0.25, least: 4 } } as const
/** Jusqu'à cette taille, la ville reçoit et perd les montants de base. */
export const SMALL_CITY = 12
/** Soirée trop courte. La première ligne qui convient s'applique. */
export const losses = [
  { under: 60, coins: 250, metal: 15, wear: 20 },
  { under: 120, coins: 80, metal: 5, wear: 0 },
] as const
/** Bâtiment offert : minutes notées, plus long moment sans coupure, minutes d'exercices. */
export const GIFT = { minutes: 180, longest: 120, practice: 90 } as const
export const gifts: { from: number; kinds: BuildingId[] }[] = [
  { from: 180, kinds: ['etable', 'immeuble', 'parc', 'entrepot'] },
  { from: 240, kinds: ['fonderie', 'atelier'] },
  { from: 300, kinds: ['gare', 'chaudiere', 'marche'] },
]
/** Un coffre sur deux contient aussi un objet. */
export const itemChance = 0.5
/** Exercice difficile réussi seul, erreur vraiment corrigée. */
export const GEARS_PER_HARD_PROOF = 1
export const GEARS_PER_FIXED_ERROR = 2

export type Rarity = 'commun' | 'rare' | 'epique'
/** Chances de chaque rareté, sur cent. */
export const rarityOdds: Record<ChestTier, Record<Rarity, number>> = {
  simple: { commun: 85, rare: 15, epique: 0 },
  beau: { commun: 50, rare: 42, epique: 8 },
  grand: { commun: 20, rare: 50, epique: 30 },
}
/** Un objet déjà possédé devient du métal. */
export const duplicateMetal: Record<Rarity, number> = { commun: 5, rare: 12, epique: 30 }
/** Ce qu'un objet ajoute au cadre de vie. */
export const decorCharm: Record<Rarity, number> = { commun: 1, rare: 2, epique: 4 }
export const decorRarity: Record<DecorId, Rarity> = {
  banc: 'commun', fanion: 'commun', parterre: 'commun', horloge: 'commun', haie: 'commun', etal: 'commun',
  fontaine: 'rare', kiosque: 'rare', automate: 'rare', bassin: 'rare', verger: 'rare', oiseaux: 'rare',
  dirigeable: 'epique', feux: 'epique', neige: 'epique', aurore: 'epique',
}

export interface Price {
  coins: number
  metal: number
  gears: number
}
const tens = (n: number) => Math.round(n / 10) * 10
/** Prix pour passer du niveau `level` au suivant ; 0 : construire. Tout monte en ligne droite, donc il reste toujours quelque chose à portée. */
export function buildPrice(kind: BuildingId, level: number): Price {
  const { coins, metal } = buildings[kind]
  return {
    coins: tens(coins * (1 + LEVEL_STEP * level)),
    metal: level === 0 ? metal : Math.round((metal || 8) * (0.5 + 0.5 * level)),
    gears: level < GEARS_FROM_LEVEL ? 0 : Math.min(MAX_GEARS, 1 + Math.floor((level - GEARS_FROM_LEVEL) / 2)),
  }
}
export function workPrice(item: WorkId, level: number): Price {
  const w = works[item]
  return { coins: tens(w.coins * (1 + w.step * level)), metal: Math.round(w.metal * (1 + w.step * level)), gears: w.gears }
}
/** Le chauffage et les vivres passent d'abord, sauf ordre contraire. */
export const firstMode = (kind: BuildingId): SteamMode => (kind === 'immeuble' || kind === 'etable' ? 'priorite' : 'normal')
export const canPay = (have: Price, price: Price) => have.coins >= price.coins && have.metal >= price.metal && have.gears >= price.gears

/** La ville le jour de sa fondation : déjà habitée, avec quatre terrains libres. */
export const firstCity = (): CityState => {
  const plot = (n: number, kind: BuildingId) => ({ n, kind, level: 1, wear: 0, mode: firstMode(kind), paid: { coins: buildings[kind].coins, metal: 0 } })
  return {
    coins: 900, metal: 20, vivres: 50, gears: 0, people: 12, trust: 60,
    plots: [plot(0, 'immeuble'), plot(1, 'immeuble'), plot(4, 'etable'), plot(5, 'fonderie')],
    works: { rues: 0, lampes: 0, arbres: 0, train: 0, monument: 0 },
    rank: 1, decor: [], mods: [], contract: null, quotaRun: 0, emptyDays: 0, seen: [], chests: [], report: null,
  }
}
