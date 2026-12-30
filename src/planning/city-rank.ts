/** Niveau de la ville : chaque chantier compte, rien ne le fait redescendre. Fonctions pures. */
import type { CityState } from '../domain/schema'
import { firstCity, type Price } from './city-rules'

/** Un bâtiment, un niveau ou des grands travaux : un chantier chacun. */
export const sitesOf = ({ plots, works }: Pick<CityState, 'plots' | 'works'>) => [...plots.map((p) => p.level), ...Object.values(works)].reduce((a, b) => a + b, 0)
const START = sitesOf(firstCity())
/** Chantiers pour passer au niveau suivant : trois au début, un de plus à chaque fois. */
export const rankStep = (rank: number) => 2 + rank

const sitesFor = (rank: number) => Array.from({ length: rank - 1 }, (_, i) => rankStep(i + 1)).reduce((a, b) => a + b, START)
/** Avancée vers le niveau suivant. */
export function rankProgress(state: CityState): { rank: number; done: number; goal: number } {
  const rank = state.rank ?? 1
  const goal = rankStep(rank)
  return { rank, goal, done: Math.max(0, Math.min(goal, sitesOf(state) - sitesFor(rank))) }
}

/** Récompense en arrivant à ce niveau. */
export const rankGain = (rank: number): Price => ({
  coins: 150 * rank,
  metal: 8 + 4 * rank,
  gears: 1 + Math.floor(rank / 3),
})
/** Un terrain s'ouvre tous les trois niveaux, en plus de ceux des chapitres. */
export const RANK_LAND = 3
export const landFrom = (rank = 1) => Math.floor(rank / RANK_LAND)

/** Fait monter la ville autant que ses chantiers le permettent, et verse les récompenses. */
export function promote(state: CityState) {
  for (let { rank, done, goal } = rankProgress(state); done >= goal; { rank, done, goal } = rankProgress(state)) {
    state.rank = rank + 1
    const gain = rankGain(state.rank)
    state.coins += gain.coins
    state.metal += gain.metal
    state.gears += gain.gears
  }
}
