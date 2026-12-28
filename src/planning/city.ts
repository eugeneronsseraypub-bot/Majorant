/**
 * La ville telle qu'elle est maintenant : le travail noté et les décisions du journal `city`, rejoués par
 * `city-sim.ts`. Rien ne se gagne en ouvrant l'application. Fonctions pures.
 *
 * Une journée reste ouverte jusqu'à la fin du lendemain, le temps de noter un oubli. Ensuite la ville de ce soir-là
 * est gardée dans le journal (`jour`) : changer un réglage, le barème ou effacer un chapitre ne réécrit plus le passé.
 * Seul du travail retrouvé, venu d'un autre appareil par exemple, la rouvre.
 */
import { addDays, toISODate, type ISODate } from '../domain/dates'
import type { CityMove, CityReport, CityState, ErrorEntry, Workspace } from '../domain/schema'
import { errorState } from '../pedagogy/error-cycle'
import { isProof, STAGE_RANK } from '../pedagogy/mastery'
import { nextChest, chestTier } from './city-chest'
import { cardOf } from './city-decisions'
import { buildings, buildPrice, canPay, CHAPTER_START, FIRST_PLOTS, firstCity, GEARS_PER_FIXED_ERROR, GEARS_PER_HARD_PROOF, workPrice, type ChestTier, type Price } from './city-rules'
import { causesOf, copyOf, isBroken, morning, night, play, repairPrice, steamIn, tradeLeft, tradePrice, type Cause, type Game } from './city-sim'
import { goalOn, type Demand } from './drive'

export type SettledDay = Pick<Extract<CityMove, { kind: 'jour' }>, 'date' | 'minutes' | 'goal' | 'state'>

export interface City {
  since: ISODate
  /** `state.gears` compte ici les engrenages gagnés par le travail. */
  game: Game
  /** Terrains ouverts, et chapitres qui en ouvriront un : le plus avancé d'abord. */
  plots: number
  nextPlots: { chapterId: string; missing: number }[]
  /** Compétences prouvées : la tour de l'horloge grandit avec elles et ne rétrécit jamais. */
  proven: number
  causes: Cause[]
  /** Ce que donnerait la nuit si plus rien n'était noté aujourd'hui. */
  tonight: CityReport
  /** Coffres à ouvrir, du plus ancien au plus récent ; celui du jour en dernier. */
  chests: { date: ISODate; tier: ChestTier }[]
  /** Prochain coffre du jour ; null si le plus grand est atteint, ou celui du jour déjà ouvert. */
  nextChest: ReturnType<typeof nextChest>
  toSettle: SettledDay[]
}

type Step = { at: number } & ({ minutes: number } | { move: CityMove })

/** Travail noté par jour : même décompte que `doneMinutesOn`, lu une seule fois. */
function notesByDay(ws: Workspace): Map<ISODate, { at: number; minutes: number }[]> {
  const days = new Map<ISODate, { at: number; minutes: number }[]>()
  const add = (date: ISODate, stamp: string, minutes: number) => {
    // Noté le lendemain, le travail compte pour le soir du jour où il a été fait.
    const at = clampTo(date, Date.parse(stamp))
    const list = days.get(date)
    if (list) list.push({ at, minutes })
    else days.set(date, [{ at, minutes }])
  }
  for (const a of ws.attempts) add(a.date, a.createdAt, a.minutes ?? 0)
  for (const r of ws.reviews) add(r.date, r.createdAt, r.minutes)
  for (const t of ws.tasks) if (t.completedAt !== null) add(toISODate(new Date(t.completedAt)), t.completedAt, t.spentMinutes ?? t.estimatedMinutes)
  return days
}
const clampTo = (date: ISODate, at: number) => Math.min(Date.parse(`${date}T23:59:59.999`), Math.max(Date.parse(`${date}T00:00:00`), at))

/** Null tant que la ville n'est pas fondée. */
export function cityOf(ws: Workspace, now: Date, demand: Demand = 2): City | null {
  const founded = ws.city.find((m) => m.kind === 'fondation')
  if (!founded) return null
  const today = toISODate(now)
  // Une horloge reculée ne doit pas laisser la ville sans journée.
  const last = today < founded.date ? founded.date : today
  const notes = notesByDay(ws)
  const minutesOn = (date: ISODate) => (notes.get(date) ?? []).reduce((sum, n) => sum + n.minutes, 0)
  const settled = new Map<ISODate, SettledDay>()
  const moves = new Map<ISODate, CityMove[]>()
  for (const move of ws.city) {
    if (move.kind === 'jour') settled.set(move.date, move)
    else {
      const date = toISODate(new Date(move.createdAt))
      moves.set(date, [...(moves.get(date) ?? []), move])
    }
  }
  const goalOf = (date: ISODate) => settled.get(date)?.goal ?? goalOn(ws, date, demand)

  let state = firstCity()
  let date = founded.date
  // Une demi-minute de marge : une somme refaite dans un autre ordre ne rouvre rien.
  for (let known = settled.get(date); known && date < last && minutesOn(date) <= known.minutes + 0.5; known = settled.get(date)) {
    state = known.state
    date = addDays(date, 1)
  }
  const toSettle: SettledDay[] = []
  let game: Game
  for (;;) {
    game = morning(state, date, goalOf)
    const steps: Step[] = [...(notes.get(date) ?? []), ...(moves.get(date) ?? []).map((move) => ({ at: Date.parse(move.createdAt), move }))]
    for (const step of steps.sort((a, b) => a.at - b.at)) {
      if ('move' in step) play(game, step.move)
      // Le jour de la fondation, seul compte ce qui est noté après elle.
      else if (step.at >= Date.parse(founded.createdAt)) steamIn(game, step.minutes)
    }
    if (date >= last) break
    state = night(game, date === founded.date)
    if (date < addDays(last, -1)) toSettle.push({ date, minutes: minutesOn(date), goal: game.day.goal, state })
    date = addDays(date, 1)
  }

  const tonight = night(copyOf(game), date === founded.date).report!
  const causes = causesOf(game)
  game.state.gears += gearsFrom(ws, founded.date)
  const { day } = game
  const tier = day.opened ? null : chestTier(day.minutes, day.goal)
  return {
    since: founded.date, game, causes, tonight, toSettle, ...landOf(ws),
    chests: [...game.state.chests, ...(tier ? [{ date, tier }] : [])],
    nextChest: day.opened ? null : nextChest(day.minutes, day.goal),
  }
}

/** Engrenages : exercices difficiles réussis seul et erreurs vraiment corrigées depuis la fondation. */
function gearsFrom(ws: Workspace, since: ISODate): number {
  const hard = ws.attempts.filter((a) => a.date >= since && a.targetType === 'exercice' && isProof(a) && STAGE_RANK[a.stage] >= STAGE_RANK.difficile).length
  const linked = ws.errors.filter((e) => e.skillIds.length > 0)
  const earlier = { ...ws, attempts: ws.attempts.filter((a) => a.date < since) }
  const isFixed = (e: ErrorEntry, data: Workspace) => errorState(e, data).phase === 'corrigee'
  return hard * GEARS_PER_HARD_PROOF + linked.filter((e) => isFixed(e, ws) && !isFixed(e, earlier)).length * GEARS_PER_FIXED_ERROR
}

/** Terrains ouverts par les chapitres : un quand il est lancé, un autre quand il est fini. Une compétence prouvée une fois compte, même si un échec la fragilise. */
export function landOf({ chapters, skills, attempts }: Pick<Workspace, 'chapters' | 'skills' | 'attempts'>): Pick<City, 'plots' | 'nextPlots' | 'proven'> {
  const proven = new Set(attempts.filter((a) => a.targetType === 'exercice' && isProof(a) && STAGE_RANK[a.stage] >= STAGE_RANK.application).flatMap((a) => a.skillIds))
  const own = new Map<string, { total: number; done: number }>()
  for (const s of skills) {
    const c = own.get(s.chapterId) ?? { total: 0, done: 0 }
    own.set(s.chapterId, { total: c.total + 1, done: c.done + Number(proven.has(s.id)) })
  }
  let plots = FIRST_PLOTS
  const nextPlots: City['nextPlots'] = []
  for (const { id } of chapters) {
    const c = own.get(id)
    if (!c) continue
    const start = Math.min(CHAPTER_START, c.total)
    plots += Number(c.done >= start) + Number(c.done === c.total && c.total > start)
    if (c.done < c.total) nextPlots.push({ chapterId: id, missing: (c.done < start ? start : c.total) - c.done })
  }
  return { plots, nextPlots: nextPlots.sort((a, b) => a.missing - b.missing), proven: skills.filter((s) => proven.has(s.id)).length }
}

/** Ce qui empêche une décision, en une phrase ; null si elle est possible. L'écran grise le bouton, le journal refuse. */
export function refusal(city: City, move: CityMove): string | null {
  const { game, plots } = city
  const { state, day } = game
  const plot = 'plot' in move ? state.plots.find((p) => p.n === move.plot) : undefined
  const short = (price: Price) => (canPay(state, price) ? null : `Il te manque ${missingOf(state, price)}.`)
  switch (move.kind) {
    case 'construire':
      return plot ? 'Ce terrain est déjà construit.' : move.plot >= plots ? 'Ce terrain n’est pas encore ouvert.' : short(buildPrice(move.building, 0))
    case 'ameliorer':
      return !plot ? 'Il n’y a rien ici.' : isBroken(plot) ? 'Répare-le d’abord.' : short(buildPrice(plot.kind, plot.level))
    case 'demolir':
      return !plot ? 'Il n’y a rien ici.' : null
    case 'reparer':
      return !plot || plot.wear <= 0 ? 'Rien à réparer.' : short(repairPrice(plot))
    case 'regler':
      return !plot || buildings[plot.kind].steam === 0 ? 'Il ne demande pas de vapeur.' : null
    case 'travaux':
      return short(workPrice(move.item, state.works[move.item] ?? 0))
    case 'commerce': {
      if (move.quantity === 0) return 'Choisis une quantité.'
      if (Math.abs(move.quantity) > tradeLeft(game)) return 'Les trains sont pleins pour aujourd’hui.'
      if (move.quantity < 0) return state[move.good] >= -move.quantity ? null : 'Tu n’en as pas assez.'
      return short({ coins: move.quantity * tradePrice(day.date, move.good).buy, metal: 0, gears: 0 })
    }
    case 'decision': {
      if (day.decided || day.card !== move.card) return 'Cette décision est déjà prise.'
      const effect = cardOf(move.card, state.people)?.options[move.option]?.effect
      if (!effect) return 'Ce choix n’existe pas.'
      const cost = (n = 0) => Math.max(0, -n)
      return state.vivres < cost(effect.vivres) ? 'Il te manque des vivres.' : short({ coins: cost(effect.coins), metal: cost(effect.metal), gears: 0 })
    }
    case 'contrat':
      return !state.contract || state.contract.chosen ? 'Le contrat de la semaine est déjà signé.' : null
    case 'coffre':
      return city.chests.some((c) => c.date === move.date) ? null : 'Ce coffre est déjà ouvert.'
    case 'fondation':
    case 'jour':
      return null
  }
}

function missingOf(state: CityState, price: Price): string {
  const parts = [
    price.coins > state.coins && `${Math.ceil(price.coins - state.coins)} pièces`,
    price.metal > state.metal && `${Math.ceil(price.metal - state.metal)} de métal`,
    price.gears > state.gears && `${price.gears - state.gears} engrenage${price.gears - state.gears > 1 ? 's' : ''}`,
  ].filter((x) => x !== false)
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} et ${parts.at(-1)}` : parts.join('')
}
