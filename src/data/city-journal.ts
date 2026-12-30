/**
 * Écrit dans le journal de la ville. Chaque décision relit le journal dans sa transaction et vérifie qu'elle est permise :
 * deux appuis rapides ne paient pas deux fois, un écran en retard n'ouvre pas un coffre déjà ouvert.
 */
import { toISODate, type ISODate } from '../domain/dates'
import type { BuildingId, CityMove, CityOffer, GoodId, NewEntity, SteamMode, Workspace, WorkId } from '../domain/schema'
import { cityOf, refusal, type City } from '../planning/city'
import { chestItem } from '../planning/city-chest'
import type { Demand } from '../planning/drive'
import { db } from './db'
import { createId } from './id'

type NewMove = CityMove extends infer M ? (M extends CityMove ? NewEntity<M> : never) : never
type Decided = NewMove extends infer M ? (M extends NewMove ? Omit<M, 'date' | 'demo'> : never) : never

const stamp = (move: NewMove, id: string, now: Date, demo: boolean): CityMove =>
  ({ ...move, id, createdAt: now.toISOString(), updatedAt: now.toISOString(), ...(demo && { demo }) }) as CityMove

/** `ws` : l'espace affiché ; seul le journal est relu, le travail noté ne change pas pendant un appui. */
async function change(ws: Workspace, now: Date, demand: Demand, build: (city: City) => { id: string; move: NewMove }[]): Promise<void> {
  await db.transaction('rw', db.city, async () => {
    const moves = await db.city.toArray()
    const city = cityOf({ ...ws, city: moves.sort((a, b) => a.createdAt.localeCompare(b.createdAt)) }, now, demand)
    if (!city) throw new Error('La ville n’est pas encore fondée.')
    const demo = moves.some((m) => m.kind === 'fondation' && m.demo === true)
    // Deux décisions dans la même milliseconde gardent leur ordre.
    const after = Math.max(now.getTime(), ...moves.filter((m) => m.kind !== 'jour').map((m) => Date.parse(m.createdAt) + 1).filter((t) => t - now.getTime() < 1000))
    await db.city.bulkPut(
      build(city).map(({ id, move }) => {
        const written = stamp(move, id, move.kind === 'jour' ? now : new Date(after), demo)
        const no = refusal(city, written)
        if (no) throw new Error(no)
        return written
      }),
    )
  })
}

/** Fonde la ville. Sans effet si elle l'est déjà. Fondée sur la démonstration, elle partira avec elle. */
export async function foundCity(now = new Date()): Promise<void> {
  await db.transaction('rw', db.city, db.subjects, async () => {
    if (await db.city.get('fondation')) return
    const demo = (await db.subjects.filter((s) => s.demo === true).count()) > 0
    await db.city.add(stamp({ kind: 'fondation', date: toISODate(now) }, 'fondation', now, demo))
  })
}

export interface Chief {
  ws: Workspace
  demand?: Demand
  now?: Date
}
/** L'identifiant dit ce qui ne se fait qu'une fois ; le reste peut se répéter. */
const decide = ({ ws, demand = 2, now = new Date() }: Chief, move: Decided, id: string = createId()) =>
  change(ws, now, demand, () => [{ id, move: { ...move, date: toISODate(now) } as NewMove }])

/** Vide ces bâtiments dans la réserve, en une seule écriture. */
export const collect = (chief: Chief, plots: number[]) => decide(chief, { kind: 'recolter', plots })
export const build = (chief: Chief, plot: number, building: BuildingId) => decide(chief, { kind: 'construire', plot, building })
export const improve = (chief: Chief, plot: number) => decide(chief, { kind: 'ameliorer', plot })
export const demolish = (chief: Chief, plot: number) => decide(chief, { kind: 'demolir', plot })
export const repair = (chief: Chief, plot: number) => decide(chief, { kind: 'reparer', plot })
export const setSteam = (chief: Chief, plot: number, mode: SteamMode) => decide(chief, { kind: 'regler', plot, mode })
export const startWork = (chief: Chief, item: WorkId) => decide(chief, { kind: 'travaux', item })
/** Positif : acheter. Négatif : vendre. */
export const trade = (chief: Chief, good: GoodId, quantity: number) => decide(chief, { kind: 'commerce', good, quantity })
export const settleCard = (chief: Chief, card: string, option: number) => decide(chief, { kind: 'decision', card, option }, `decision-${toISODate(chief.now ?? new Date())}`)

export const signContract = ({ ws, demand = 2, now = new Date() }: Chief, offer: CityOffer) =>
  change(ws, now, demand, ({ game }) => {
    const { contract } = game.state
    if (!contract?.offers.some((o) => o.tier === offer.tier && o.kind === offer.kind && o.target === offer.target)) throw new Error('Ce contrat n’est plus proposé.')
    return [{ id: `contrat-${contract.week}`, move: { kind: 'contrat', date: toISODate(now), offer } }]
  })

/** Ouvre le coffre gagné le jour `date`. Le travail noté ensuite ce jour-là s'y ajoute tout seul. */
export const openChest = ({ ws, demand = 2, now = new Date() }: Chief, date: ISODate) =>
  change(ws, now, demand, ({ chests, game }) => {
    const chest = chests.find((c) => c.date === date)
    if (!chest) throw new Error('Ce coffre est déjà ouvert.')
    const item = chestItem(date, chest.tier, new Set(game.state.decor))
    return [{ id: `coffre-${date}`, move: { kind: 'coffre', date, ...(item && { item }) } }]
  })

/** Pose le bâtiment offert par la journée `date`, ou ajoute un niveau au même bâtiment. */
export const placeGift = ({ ws, demand = 2, now = new Date() }: Chief, date: ISODate, plot: number, building: BuildingId) =>
  change(ws, now, demand, () => [{ id: `cadeau-${date}`, move: { kind: 'poser', date, plot, building } }])

/** Arrête les journées qu'on ne peut plus compléter. */
export const settleCity = ({ ws, demand = 2, now = new Date() }: Chief) =>
  change(ws, now, demand, (city) => city.toSettle.map((day) => ({ id: `jour-${day.date}`, move: { kind: 'jour', ...day } })))
