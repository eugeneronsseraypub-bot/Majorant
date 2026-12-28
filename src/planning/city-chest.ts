/** Coffre du soir : sa taille dépend du travail noté, son contenu d'un tirage fixé par la date. Fonctions pures. */
import type { ISODate } from '../domain/dates'
import { decorIds, type DecorId } from '../domain/schema'
import { randomFrom } from './city-random'
import { chestContent, CHEST_MINUTES, decorRarity, duplicateMetal, FREE_GOAL_MINUTES, rarityOdds, type ChestTier, type Rarity } from './city-rules'

/** Null : pas assez de travail noté pour un coffre. */
export function chestTier(minutes: number, goal: number): ChestTier | null {
  if (minutes >= (goal > 0 ? goal : FREE_GOAL_MINUTES)) return 'grand'
  return minutes >= CHEST_MINUTES.beau ? 'beau' : minutes >= CHEST_MINUTES.simple ? 'simple' : null
}

/** Coffre suivant et minutes qui manquent ; null au plus grand. */
export function nextChest(minutes: number, goal: number): { tier: ChestTier; missing: number } | null {
  const tier = chestTier(minutes, goal)
  if (tier === 'grand') return null
  const next = tier === null ? 'simple' : tier === 'simple' ? 'beau' : 'grand'
  return { tier: next, missing: (next === 'grand' ? (goal > 0 ? goal : FREE_GOAL_MINUTES) : CHEST_MINUTES[next]) - minutes }
}

/**
 * Les deux objets entre lesquels choisir. La date fixe le tirage : fermer et rouvrir le coffre ne change rien.
 * Un objet pas encore possédé passe avant un doublon de même rareté.
 */
export function chestOffers(date: ISODate, tier: ChestTier, owned: ReadonlySet<DecorId>): [DecorId, DecorId] {
  const random = randomFrom(`${date}:${tier}`)
  const pick = (excluded?: DecorId): DecorId => {
    const odds = rarityOdds[tier]
    let roll = random() * 100
    const rarity = (Object.keys(odds) as Rarity[]).find((r) => (roll -= odds[r]) < 0) ?? 'commun'
    const all = decorIds.filter((id) => decorRarity[id] === rarity && id !== excluded)
    const fresh = all.filter((id) => !owned.has(id))
    const pool = fresh.length > 0 ? fresh : all
    return pool[Math.floor(random() * pool.length)]!
  }
  const first = pick()
  return [first, pick(first)]
}

/** Contenu d'un coffre une fois l'objet choisi. */
export function chestGain(tier: ChestTier, item: DecorId, owned: ReadonlySet<DecorId>) {
  const { coins, metal, gears } = chestContent[tier]
  return { coins, gears, metal: metal + (owned.has(item) ? duplicateMetal[decorRarity[item]] : 0) }
}
