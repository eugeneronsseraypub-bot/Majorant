/**
 * Le soir de la ville : ce que la journée rapporte ou coûte, selon le seul travail noté. Fonctions pures.
 * Moins d'une heure coûte cher, moins de deux heures un peu ; au-delà, chaque minute de plus grossit le coffre.
 * Une vraie grande soirée offre un bâtiment.
 */
import type { ISODate } from '../domain/dates'
import { decorIds, type BuildingId, type DecorId } from '../domain/schema'
import { randomFrom } from './city-random'
import { CHEST_MINUTES, chestRates, decorRarity, EVENING_SINCE, GIFT, gifts, itemChance, losses, MAX_DAY_MINUTES, rarityOdds, SMALL_CITY, type ChestTier, type Price, type Rarity } from './city-rules'

/** Une grande ville gagne et perd davantage : la récompense garde son poids toute l'année. */
export const sizeOf = (people: number) => 1 + Math.max(0, people - SMALL_CITY) / 60

/** Avant la nouvelle règle, un coffre se gagnait dès une heure : ceux qui l'ont été restent gagnés. */
const chestFrom = (date: ISODate) => (date < EVENING_SINCE ? CHEST_MINUTES.simple / 2 : CHEST_MINUTES.simple)

/** Null : pas assez de travail noté pour un coffre. */
export function chestTier(date: ISODate, minutes: number): ChestTier | null {
  if (minutes < chestFrom(date)) return null
  return minutes >= CHEST_MINUTES.grand ? 'grand' : minutes >= CHEST_MINUTES.beau ? 'beau' : 'simple'
}

export function chestGain(date: ISODate, minutes: number, people: number): Price {
  if (chestTier(date, minutes) === null) return { coins: 0, metal: 0, gears: 0 }
  const more = Math.min(minutes, MAX_DAY_MINUTES) - CHEST_MINUTES.simple
  const { coins, metal } = chestRates
  return {
    coins: Math.round(Math.max(coins.least, coins.first + coins.perMinute * more) * sizeOf(people)),
    metal: Math.round(Math.max(metal.least, metal.first + metal.perMinute * more) * sizeOf(people)),
    gears: Math.max(0, Math.floor((more + CHEST_MINUTES.simple) / 60) - 1),
  }
}

export interface Loss {
  coins: number
  metal: number
  /** Usure ajoutée à chaque machine. */
  wear: number
}
/** Ce que coûte une soirée trop courte ; null si elle ne coûte rien. */
export function lossOf(date: ISODate, minutes: number, people: number): Loss | null {
  const loss = date < EVENING_SINCE ? undefined : losses.find((l) => minutes < l.under)
  return loss ? { coins: Math.round(loss.coins * sizeOf(people)), metal: Math.round(loss.metal * sizeOf(people)), wear: loss.wear } : null
}

/** Objet trouvé dans le coffre, en plus du reste : un soir sur deux. La date fixe le tirage, un objet nouveau passe avant un doublon. */
export function chestItem(date: ISODate, tier: ChestTier, owned: ReadonlySet<DecorId>): DecorId | null {
  const random = randomFrom(`objet:${date}`)
  if (random() >= itemChance) return null
  const odds = rarityOdds[tier]
  let roll = random() * 100
  const rarity = (Object.keys(odds) as Rarity[]).find((r) => (roll -= odds[r]) < 0) ?? 'commun'
  const all = decorIds.filter((id) => decorRarity[id] === rarity)
  const fresh = all.filter((id) => !owned.has(id))
  const pool = fresh.length > 0 ? fresh : all
  return pool[Math.floor(random() * pool.length)]!
}

/** Une journée vue par le jeu : le total, le plus long moment sans coupure, le temps passé sur des exercices. */
export interface Feat {
  minutes: number
  longest: number
  practice: number
}
/** Bâtiment offert : longtemps, d'affilée, et sur des exercices, réussis ou ratés. */
export const earnsGift = (feat: Feat) => feat.minutes >= GIFT.minutes && feat.longest >= GIFT.longest && feat.practice >= GIFT.practice
/** Bâtiments au choix : plus la journée est longue, plus il y en a. */
export const giftKinds = (minutes: number): BuildingId[] => gifts.filter((g) => minutes >= g.from).flatMap((g) => g.kinds)
