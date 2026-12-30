/** La ville : ce que le travail produit, ce que la nuit prend, ce qu'une décision change, et ce que le journal garde. */
import Dexie from 'dexie'
import { strToU8, zipSync } from 'fflate'
import { beforeEach, describe, expect, it } from 'vitest'
import { createBackup, deleteAllData, readBackup, restoreBackup } from '../src/backup/backup-service'
import { mergeRecord } from '../src/backup/merge'
import { build, collect, demolish, foundCity, improve, openChest, placeGift, repair, setSteam, settleCard, settleCity, signContract, startWork, trade } from '../src/data/city-journal'
import { db, MajorantDatabase } from '../src/data/db'
import { clearDemo, loadDemo } from '../src/data/demo'
import { loadWorkspace, subjects } from '../src/data/repositories'
import { addDays } from '../src/domain/dates'
import { rankName } from '../src/domain/city-labels'
import { cityStateSchema, decorIds, defaultSettings, type BuildingId, type CityMove, type CityPlot, type CityState, type DecorId } from '../src/domain/schema'
import { emptyAbout } from '../src/pedagogy/acquaintance'
import { cityOf, landOf, refusal, type City } from '../src/planning/city'
import { chestGain, chestItem, chestTier, earnsGift, giftKinds, lossOf } from '../src/planning/city-chest'
import { CARD_MEMORY, cardCount, cardOf, drawCard } from '../src/planning/city-decisions'
import { landFrom, rankGain, rankProgress } from '../src/planning/city-rank'
import { buildPrice, decorRarity, duplicateMetal, firstCity, FIRST_PLOTS, HOUSE_PLACES, itemChance, LOSS_DAYS, LUCK, NIGHT_SHARE, rarityOdds, streakBonus, type ChestTier } from '../src/planning/city-rules'
import { causesOf, copyOf, harvestOf, heatOf, isLucky, MIN_PEOPLE, morning, night, play, refundOf, repairPrice, steamIn, tradeLeft, tradePrice, wealthOf, type Game } from '../src/planning/city-sim'
import { alertsOf, effectWords } from '../src/planning/city-view'
import { attempt, chapter, deadline, errorEntry, skill, subject, task, workspace } from './factories'

// Lundi 4 janvier 2027. Objectif réglé : trois heures en semaine, cinq le week-end.
const day1 = '2027-01-04'
const day = (n: number) => addDays(day1, n - 1)
const at = (date: string, time = '19:00') => new Date(`${date}T${time}:00`)
const stamps = (when: Date) => ({ createdAt: when.toISOString(), updatedAt: when.toISOString() })
const founded: CityMove = { id: 'fondation', kind: 'fondation', date: day1, ...stamps(at(day1, '08:00')) }
/** Travail noté, sans preuve de compétence. */
const worked = (date: string, minutes: number, time = '19:00') => attempt({ date, minutes, result: 'partiel', ...stamps(at(date, time)) })
const ws = (v: Parameters<typeof workspace>[0] = {}) => workspace({ city: [founded], ...v })
const see = (w: ReturnType<typeof ws>, now: Date, demand?: 1 | 2 | 3) => cityOf(w, now, demand) as City

const plot = (n: number, kind: BuildingId, v: Partial<CityPlot> = {}): CityPlot => ({ n, kind, level: 1, wear: 0, mode: 'normal', paid: { coins: 0, metal: 0 }, ...v })
/** Une matinée sans carte ni contrat, pour ne mesurer qu'une chose à la fois. */
function open(state: Partial<CityState> = {}, goal = 180): Game {
  const game = morning({ ...firstCity(), ...state }, day(2), () => goal)
  game.day.card = null
  return game
}
const after = (game: Game, minutes: number) => {
  steamIn(game, minutes)
  return game
}
const move = (m: object) => ({ ...founded, ...m }) as CityMove
const base = (id: string) => (g: Game) => causesOf(g).find((c) => c.id === id)!.value

describe('le travail fait tourner la ville', () => {
  it('n’existe pas avant la fondation, et ne gagne rien à être ouverte', () => {
    expect(cityOf(workspace({ attempts: [worked(day1, 120)] }), at(day1))).toBeNull()
    const [morning1, evening1] = [see(ws(), at(day1, '09:00')), see(ws(), at(day1, '23:00'))]
    expect(evening1.game).toEqual(morning1.game)
    expect(evening1.game.state.coins).toBe(firstCity().coins)
  })

  it('compte chaque minute notée, réussie ou ratée, exercice, tâche ou révision', () => {
    const failed = { ...worked(day1, 30), result: 'echec' as const }
    const done = task({ completedAt: at(day1).toISOString(), estimatedMinutes: 60, spentMinutes: 30 })
    const [a, b] = [see(ws({ attempts: [failed] }), at(day1, '20:00')), see(ws({ tasks: [done] }), at(day1, '20:00'))]
    expect(a.game.day).toMatchObject({ minutes: 30, steam: 30 })
    expect(b.game.state).toEqual(a.game.state)
    // Rien n'entre en réserve tant que ce n'est pas ramassé.
    expect(a.game.state.coins).toBe(firstCity().coins)
    expect(wealthOf(a.game.state, 'coins')).toBeGreaterThan(firstCity().coins)
  })

  it('ne compte pas le travail d’avant la fondation, ni au-delà d’une journée crédible', () => {
    const before = { ...worked(day1, 90), ...stamps(at(day1, '07:00')) }
    expect(see(ws({ attempts: [before] }), at(day1)).game.day.minutes).toBe(0)
    expect(after(open(), 3000).day.steam).toBe(14 * 60)
  })

  it('sert d’abord les machines prioritaires, et ne perd pas la vapeur en trop', () => {
    const plots = [plot(0, 'immeuble', { mode: 'priorite' }), plot(4, 'etable'), plot(5, 'fonderie')]
    const little = after(open({ plots }), 5)
    expect(little.day).toMatchObject({ used: { 0: 5 }, made: { metal: 0, vivres: 0 } })
    expect(heatOf(little)).toBe(1)
    const plenty = after(open({ plots }), 180)
    expect(plenty.day.spare).toBe(180 - 5 - 12 - 24)
    // Une machine construite ensuite prend la vapeur restée dans les tuyaux.
    play(plenty, { ...founded, kind: 'construire', plot: 6, building: 'fonderie' })
    expect(plenty.day.spare).toBe(180 - 5 - 12 - 48)
  })

  it('n’applique une construction qu’à ce qui suit', () => {
    const move = (time: string): CityMove => ({ id: 'x', kind: 'construire', plot: 6, building: 'chaudiere', date: day1, ...stamps(at(day1, time)) })
    const attempts = [worked(day1, 60, '12:00')]
    const steam = (time: string) => see(ws({ attempts, city: [founded, move(time)] }), at(day1, '23:00')).game.day.steam
    expect([steam('13:00'), steam('11:00')]).toEqual([60, 69])
  })

  it('produit moins sans ouvriers ou à l’arrêt, davantage près d’un entrepôt', () => {
    const metal = (v: Partial<CityState>) => after(open({ people: 24, ...v }), 180).day.made.metal
    const full = metal({ plots: [plot(4, 'fonderie')] })
    expect(metal({ plots: [plot(4, 'fonderie')], people: 4 })).toBe(full / 2)
    expect(metal({ plots: [plot(4, 'fonderie', { mode: 'arret' })] })).toBe(0)
    expect(metal({ plots: [plot(4, 'fonderie', { wear: 100 })] })).toBe(0)
    expect(metal({ plots: [plot(4, 'fonderie'), plot(5, 'entrepot')] })).toBeCloseTo(full * 1.15)
    expect(metal({ plots: [plot(4, 'fonderie'), plot(8, 'entrepot')] })).toBe(full)
  })
})

describe('la nuit', () => {
  const report = (game: Game, first = false) => night(game, first)

  it('attire des habitants quand tout va bien, en vire quand ils ont faim', () => {
    expect(report(after(open(), 180)).people).toBeGreaterThan(12)
    const starving = report(after(open({ vivres: 0, plots: [plot(0, 'immeuble', { level: 2 }), plot(5, 'fonderie')] }), 180))
    expect(starving).toMatchObject({ report: { hungry: 12 } })
    expect(starving.people).toBeLessThan(12)
    expect(starving.trust).toBeLessThan(firstCity().trust)
  })

  it('ne loge jamais plus de monde qu’il n’y a de places', () => {
    const state = report(after(open({ trust: 100, people: HOUSE_PLACES * 2 - 1 }), 180))
    expect(state.people).toBe(HOUSE_PLACES * 2)
  })

  it('use les machines, plus encore dans le froid, jusqu’à la panne ; l’atelier les soigne', () => {
    const wear = (minutes: number, more: CityPlot[] = []) => report(after(open({ plots: [plot(0, 'immeuble'), plot(5, 'fonderie', { wear: 50, level: 3 }), ...more] }), minutes)).plots.find((p) => p.n === 5)!.wear
    expect(wear(180)).toBe(55)
    expect(wear(0)).toBeGreaterThan(wear(180))
    expect(wear(180, [plot(6, 'atelier', { level: 2 })])).toBeLessThan(50)
    const broken = report(after(open({ plots: [plot(0, 'immeuble'), plot(5, 'fonderie', { wear: 98 })] }), 180))
    expect(broken.report!.broken).toEqual([5])
  })

  it('juge la journée : faible ou vide, la confiance baisse ; bonne, elle monte', () => {
    const trust = (minutes: number, goal = 180) => report(after(open({}, goal), minutes))
    expect([trust(180), trust(119), trust(0), trust(0, 0)].map((s) => s.report!.grade)).toEqual(['bonne', 'faible', 'vide', 'calme'])
    const change = [trust(180), trust(119), trust(0)].map((s) => s.report!.trust)
    expect(change[0]).toBeGreaterThan(0)
    expect(change[0]).toBeGreaterThan(change[1]!)
    expect(change[1]).toBeGreaterThan(change[2]!)
    expect(change[2]).toBeLessThan(0)
  })

  it('ne prend rien un jour calme : épreuve, « À plat », « Du stress », jour réglé à zéro', () => {
    const hard = { attempts: [worked(day1, 200)] }
    const free = [
      ws({ ...hard, deadlines: [deadline({ kind: 'ds', date: day(2) })] }),
      ws({ ...hard, settings: { ...defaultSettings, about: { ...emptyAbout, days: [{ date: day(2), form: 'a_plat' as const }] } } }),
      ws({ ...hard, settings: { ...defaultSettings, about: { ...emptyAbout, days: [{ date: day(2), form: 'stress' as const }] } } }),
    ]
    for (const w of free) {
      const [before, next] = [see(w, at(day(2), '08:00')).game.state, see(w, at(day(3), '08:00')).game.state]
      expect(next.report!.grade).toBe('calme')
      expect(next.trust).toBeGreaterThanOrEqual(before.trust)
      expect(next.people).toBeGreaterThanOrEqual(before.people)
      expect(next.vivres).toBeGreaterThanOrEqual(before.vivres)
      expect(next.plots.map((p) => p.wear)).toEqual(before.plots.map((p) => p.wear))
    }
    expect(see(ws({ ...hard, settings: { ...defaultSettings, weekdayMinutes: 0 } }), at(day(3), '08:00')).game.state.report!.grade).toBe('calme')
  })

  it('garde ses règles même si Jarvis est réglé sur « Douce », depuis le coffre du soir', () => {
    const short = ws({ attempts: [worked(day1, 200), worked(day(2), 30)] })
    expect(see(short, at(day(3), '08:00'), 1).game.state).toEqual(see(short, at(day(3), '08:00'), 2).game.state)
    expect(see(short, at(day(3), '08:00'), 1).game.state.report).toMatchObject({ grade: 'faible', lost: { coins: expect.any(Number) } })
    const old = { ...founded, date: '2026-12-28', ...stamps(at('2026-12-28', '08:00')) }
    expect(see(ws({ city: [old] }), at('2026-12-30', '08:00'), 1).game.state.report!.grade).toBe('calme')
  })

  it('ne punit ni le jour de la fondation, ni un exercice raté', () => {
    expect(see(ws(), at(day(2))).game.state.report).toMatchObject({ grade: 'calme', hungry: 0, quota: null })
    const failed = Array.from({ length: 6 }, () => ({ ...worked(day(2), 30), result: 'echec' as const }))
    expect(see(ws({ attempts: failed }), at(day(3))).game.state.report!.grade).toBe('bonne')
  })

  it('endort la ville après une longue absence : elle ne perd plus rien', () => {
    const states = [LOSS_DAYS + 1, LOSS_DAYS + 2, 30].map((n) => see(ws(), at(day(n + 1), '08:00')).game.state)
    expect(states[0]!.trust).toBeLessThan(firstCity().trust)
    expect(states[2]).toMatchObject({ people: states[1]!.people, trust: states[1]!.trust, vivres: states[1]!.vivres, coins: states[1]!.coins })
    expect(states[2]!.people).toBeGreaterThanOrEqual(MIN_PEOPLE)
  })

  it('dit pourquoi les habitants sont contents ou non', () => {
    expect(base('fumee')(open({ plots: [plot(0, 'immeuble'), plot(1, 'fonderie')] }))).toBeLessThan(0)
    expect(base('fumee')(open({ plots: [plot(0, 'immeuble'), plot(1, 'fonderie'), plot(2, 'parc')] }))).toBe(-0)
    expect(base('logement')(open({ people: 60 }))).toBeLessThan(0)
    expect(base('chomage')(open({ people: 60 }))).toBeLessThan(0)
    expect(base('pannes')(open({ plots: [plot(5, 'fonderie', { wear: 100 })] }))).toBe(-5)
  })
})

describe('devoirs', () => {
  it('fixe chaque jour un quota que l’objectif de travail suffit à tenir, et le paie une fois', () => {
    const game = open()
    const { quota } = game.day
    expect(quota).toMatchObject({ done: false })
    steamIn(game, 180)
    const coins = game.state.coins
    expect(game.day.quota!.done).toBe(true)
    steamIn(game, 1)
    expect(game.state.coins - coins).toBeLessThan(10)
    expect(night(game)).toMatchObject({ quotaRun: 1, report: { quota: 'tenu' } })
    expect(night(open())).toMatchObject({ quotaRun: -1, report: { quota: 'rate' } })
    expect(open({}, 0).day.quota).toBeNull()
  })

  it('propose trois contrats différents, de plus en plus ambitieux, et adapte une semaine entamée', () => {
    const offers = (date: string) => morning(firstCity(), date, () => 180).state.contract!.offers
    const week = offers(day1)
    expect(week.map((o) => o.tier)).toEqual([0, 1, 2])
    expect(new Set(week.map((o) => o.kind)).size).toBe(3)
    expect(week[2]!.coins).toBeGreaterThan(week[0]!.coins)
    const late = offers(day(6))
    for (const kind of ['metal', 'vivres', 'quotas']) {
      const [full, short] = [week, late].map((list) => list.find((o) => o.kind === kind))
      if (full && short && full.tier <= short.tier) expect(short.target).toBeLessThanOrEqual(full.target * 2)
    }
  })

  it('paie un contrat tenu tout de suite, et fait perdre la confiance s’il est raté le dimanche', () => {
    const offer = { kind: 'metal' as const, tier: 1, target: 10, coins: 900, gears: 3 }
    const game = open()
    play(game, { ...founded, kind: 'contrat', offer })
    const before = game.state.trust
    steamIn(game, 180)
    expect(game.state).toMatchObject({ gears: 3, contract: { done: true } })
    expect(game.state.trust).toBeGreaterThan(before)

    const sunday = morning({ ...firstCity(), contract: { week: day1, offers: [offer], chosen: { ...offer, target: 9999 }, progress: 0, done: false } }, day(7), () => 180)
    const kept = copyOf(sunday)
    kept.state.contract!.done = true
    expect([night(sunday), night(kept)].map((s) => s.report!.contract)).toEqual(['rate', 'tenu'])
    expect(sunday.state.trust).toBeLessThan(kept.state.trust)
    expect(morning(sunday.state, day(8), () => 180).state.contract).toMatchObject({ week: day(8), chosen: null })
  })
})

describe('décisions', () => {
  it('tire une carte par jour, sans la revoir trop vite', () => {
    let state = firstCity()
    const seen: string[] = []
    for (let n = 1; n <= 60; n++) {
      const card = drawCard(day(n), state)!
      expect(seen.slice(-CARD_MEMORY)).not.toContain(card)
      seen.push(card)
      state = { ...state, seen: [card, ...state.seen].slice(0, CARD_MEMORY) }
    }
    expect(new Set(seen).size).toBeGreaterThan(CARD_MEMORY)
    expect(cardCount).toBeGreaterThanOrEqual(30)
  })

  it('laisse toujours un choix qui ne coûte ni pièces, ni métal, ni vivres', () => {
    for (let n = 1; n <= 400; n++) {
      const state = { ...firstCity(), trust: n % 100, vivres: (n * 7) % 90, plots: [...firstCity().plots, plot(6, 'gare'), plot(7, 'marche'), plot(2, 'parc'), plot(3, 'chaudiere', { wear: 80 })] }
      const card = cardOf(drawCard(day(n), state)!, state.people)!
      expect(card.options.length).toBeGreaterThanOrEqual(2)
      expect(card.options.some((o) => (o.effect.coins ?? 0) >= 0 && (o.effect.metal ?? 0) >= 0 && (o.effect.vivres ?? 0) >= 0), card.title).toBe(true)
      for (const o of card.options) expect(effectWords(o.effect)).not.toMatch(/undefined|NaN/)
    }
  })

  it('applique un effet qui dure, puis l’oublie', () => {
    const game = open()
    game.day.card = 'cadences'
    play(game, { ...founded, kind: 'decision', card: 'cadences', option: 0 })
    expect(game.state.mods).toEqual([{ effect: 'metal', factor: 1.4, until: day(4) }])
    expect(after(game, 180).day.made.metal).toBeGreaterThan(after(open(), 180).day.made.metal * 1.3)
    let state = night(game)
    for (let n = 3; n <= 4; n++) state = night(morning(state, day(n), () => 180))
    expect(state.mods).toEqual([])
  })
})

describe('chantiers et commerce', () => {
  const city = (v: Partial<CityState> = {}, minutes = 0): City => ({ ...see(ws(), at(day1)), game: after(open({ coins: 5000, metal: 200, ...v }), minutes) })

  it('refuse ce qui est impossible, avec la raison', () => {
    const c = city()
    expect(refusal(c, move({ kind: 'construire', plot: 0, building: 'parc' }))).toContain('déjà construit')
    expect(refusal(c, move({ kind: 'construire', plot: FIRST_PLOTS, building: 'parc' }))).toContain('pas encore ouvert')
    expect(refusal(c, move({ kind: 'construire', plot: 2, building: 'parc' }))).toBeNull()
    expect(refusal(city({ coins: 100, metal: 0 }), move({ kind: 'construire', plot: 2, building: 'gare' }))).toBe('Il te manque 1000 pièces et 25 de métal.')
    expect(refusal(c, move({ kind: 'ameliorer', plot: 3 }))).toContain('rien ici')
    expect(refusal(city({ plots: [plot(0, 'fonderie', { wear: 100 })] }), move({ kind: 'ameliorer', plot: 0 }))).toContain('Répare')
    expect(refusal(c, move({ kind: 'reparer', plot: 0 }))).toContain('Rien à réparer')
    expect(refusal(c, move({ kind: 'coffre', date: day1, item: 'banc' }))).toContain('déjà ouvert')
    expect(refusal(c, move({ kind: 'commerce', good: 'metal', quantity: 1 }))).toContain('trains')
  })

  it('rend une partie du prix quand on démolit, et libère le terrain', () => {
    const { game } = city({ coins: 3000, metal: 100, plots: [] })
    play(game, move({ kind: 'construire', plot: 0, building: 'gare' }))
    const built = game.state.plots[0]!
    expect(refundOf(built)).toEqual({ coins: 440, metal: 10 })
    play(game, move({ kind: 'demolir', plot: 0 }))
    expect(game.state).toMatchObject({ plots: [], coins: 3000 - 1100 + 440, metal: 100 - 25 + 10 })
  })

  it('n’échange que ce que les trains peuvent porter, et jamais à profit le même jour', () => {
    const c = city({ plots: [plot(0, 'gare', { level: 2 })], people: 20 }, 180)
    expect(tradeLeft(c.game)).toBe(28)
    play(c.game, move({ kind: 'commerce', good: 'metal', quantity: 20 }))
    expect(tradeLeft(c.game)).toBe(8)
    for (let n = 1; n <= 100; n++) for (const good of ['metal', 'vivres'] as const) expect(tradePrice(day(n), good).buy).toBeGreaterThan(tradePrice(day(n), good).sell)
  })

  it('demande plus cher pour une machine en panne que pour un entretien', () => {
    expect(repairPrice(plot(0, 'fonderie', { wear: 100 })).coins).toBeGreaterThan(2 * repairPrice(plot(0, 'fonderie', { wear: 80 })).coins)
  })

  it('monte les prix sans jamais s’arrêter', () => {
    const prices = Array.from({ length: 60 }, (_, level) => buildPrice('fonderie', level))
    expect(prices.every((p, i) => Number.isSafeInteger(p.coins) && (i === 0 || p.coins > prices[i - 1]!.coins) && p.gears <= 4)).toBe(true)
  })

  it('prévient de ce qui presse, le plus grave d’abord', () => {
    const c = city({ vivres: 0, plots: [plot(0, 'immeuble'), plot(5, 'fonderie', { wear: 100 })] })
    const alerts = alertsOf({ ...c, tonight: night(copyOf(c.game)).report! })
    expect(alerts.slice(0, 2).map((a) => a.id)).toEqual(['panne', 'faim'])
    expect(alerts[0]).toMatchObject({ go: { plot: 5 }, urgent: true })
  })
})

describe('terrains et engrenages', () => {
  const program = { subjects: [subject({ id: 's' })], chapters: [chapter({ id: 'c', subjectId: 's' })], skills: ['k1', 'k2', 'k3', 'k4'].map((id) => skill({ id, chapterId: 'c' })) }
  const proof = (id: string, v = {}) => attempt({ date: day1, skillIds: [id], ...v })

  it('garde ouvert un terrain déjà construit, même si le travail qui l’avait gagné est retiré', () => {
    const state = { ...firstCity(), plots: [...firstCity().plots, plot(FIRST_PLOTS + 2, 'parc')] }
    const w = ws({ city: [founded, move({ id: `jour-${day1}`, kind: 'jour', minutes: 0, goal: 0, state })] })
    expect(see(w, at(day(2))).plots).toBe(FIRST_PLOTS + 3)
  })

  it('ouvre un terrain quand un chapitre est lancé, un autre quand il est fini', () => {
    const plots = (...ids: string[]) => landOf({ ...program, attempts: ids.map((id) => proof(id)) })
    expect(plots('k1', 'k2')).toEqual({ plots: FIRST_PLOTS, nextPlots: [{ chapterId: 'c', missing: 1 }], proven: 2 })
    expect(plots('k1', 'k2', 'k3')).toEqual({ plots: FIRST_PLOTS + 1, nextPlots: [{ chapterId: 'c', missing: 1 }], proven: 3 })
    expect(plots('k1', 'k2', 'k3', 'k4')).toEqual({ plots: FIRST_PLOTS + 2, nextPlots: [], proven: 4 })
    // Un échec ensuite ne referme rien ; un essai aidé n'ouvre rien.
    expect(landOf({ ...program, attempts: [...['k1', 'k2', 'k3'].map((id) => proof(id)), proof('k1', { result: 'echec' })] }).plots).toBe(FIRST_PLOTS + 1)
    expect(landOf({ ...program, attempts: ['k1', 'k2', 'k3'].map((id) => proof(id, { autonomy: 'indice' })) }).plots).toBe(FIRST_PLOTS)
  })

  it('donne des engrenages pour un exercice difficile réussi seul et une erreur vraiment corrigée', () => {
    const gears = (v: Parameters<typeof ws>[0], n = 4) => see(ws({ ...program, ...v }), at(day(n))).game.state.gears
    expect(gears({ attempts: [proof('k1', { stage: 'difficile' }), attempt({ date: '2027-01-03', stage: 'difficile', skillIds: ['k1'] })] })).toBe(1)
    const error = errorEntry({ skillIds: ['k2'], ...stamps(at(day1, '08:30')), nextReviewOn: null })
    const fix = (n: number, targetId: string) => attempt({ date: day(n), targetId, skillIds: ['k2'], ...stamps(at(day(n))) })
    expect(gears({ errors: [error], attempts: [fix(1, 'a')] })).toBe(0)
    expect(gears({ errors: [error], attempts: [fix(1, 'a'), fix(4, 'b')] })).toBe(2)
  })
})

describe('soirée : coffre, malus et bâtiment offert', () => {
  it('gros malus sous une heure, petit malus sous deux heures, puis un coffre qui grossit à chaque minute', () => {
    expect([lossOf(day1, 0, 12), lossOf(day1, 59, 12)]).toEqual([{ coins: 250, metal: 15, wear: 20 }, { coins: 250, metal: 15, wear: 20 }])
    expect([lossOf(day1, 60, 12), lossOf(day1, 119, 12)]).toEqual([{ coins: 80, metal: 5, wear: 0 }, { coins: 80, metal: 5, wear: 0 }])
    expect(lossOf(day1, 120, 12)).toBeNull()
    expect([119, 120, 180, 240, 300].map((m) => chestGain(day1, m, 12))).toEqual([
      { coins: 0, metal: 0, gears: 0 }, { coins: 200, metal: 10, gears: 1 }, { coins: 500, metal: 25, gears: 2 }, { coins: 800, metal: 40, gears: 3 }, { coins: 1100, metal: 55, gears: 4 },
    ])
    expect(chestGain(day1, 181, 12).coins).toBeGreaterThan(chestGain(day1, 180, 12).coins)
    // Une grande ville gagne et perd davantage.
    expect([chestGain(day1, 180, 72).coins, lossOf(day1, 30, 72)!.coins]).toEqual([1000, 500])
    expect([119, 120, 180, 240].map((m) => chestTier(day1, m))).toEqual([null, 'simple', 'beau', 'grand'])
  })

  it('fait payer la nuit une soirée trop courte, jamais un jour calme ni une ville endormie', () => {
    const rich = { coins: 1000, metal: 60 }
    const cost = (minutes: number, goal = 180, state: Partial<CityState> = rich) => {
      const game = after(open(state, goal), minutes)
      const evening = night(copyOf(game))
      return { lost: evening.report!.lost, coins: Math.round(game.state.coins - evening.coins), wear: evening.plots.find((p) => p.kind === 'fonderie')?.wear ?? 0 }
    }
    expect(cost(59)).toMatchObject({ lost: { coins: 250, metal: 15 }, coins: 250 })
    expect(cost(60)).toMatchObject({ lost: { coins: 80, metal: 5 }, coins: 80 })
    expect(cost(120).lost).toBeUndefined()
    expect(cost(59).wear).toBeGreaterThan(cost(60).wear + 15)
    expect(cost(0, 0).lost).toBeUndefined()
    expect(cost(0, 180, { ...rich, emptyDays: LOSS_DAYS }).lost).toBeUndefined()
    // On ne perd que ce qu'on a.
    expect(cost(0, 180, { coins: 40, metal: 3 }).lost).toEqual({ coins: 40, metal: 3 })
    // Laisser ses pièces dans les bâtiments ne les met pas à l'abri.
    const hidden = { coins: 0, metal: 0, plots: [plot(0, 'immeuble', { ready: { coins: 400, metal: 0 } })] }
    expect(cost(0, 180, hidden).lost).toEqual({ coins: 250, metal: 0 })
  })

  it('ne punit ni la fondation, ni les jours d’avant la règle', () => {
    expect(see(ws({ attempts: [worked(day1, 20)] }), at(day(2))).game.state.report).toMatchObject({ grade: 'calme' })
    expect(see(ws({ attempts: [worked(day1, 20)] }), at(day(2))).game.state.report!.lost).toBeUndefined()
    expect(lossOf('2026-12-30', 0, 12)).toBeNull()
    // Un coffre gagné sous l'ancienne règle reste gagné.
    expect([chestTier('2026-12-30', 70), chestGain('2026-12-30', 70, 12).coins]).toEqual(['simple', 80])
  })

  it('attend sans expirer, un seul par jour', () => {
    const w = ws({ attempts: [worked(day(1), 60), worked(day(2), 240), worked(day(4), 130)] })
    expect(see(w, at(day(5))).chests).toMatchObject([{ date: day(2), tier: 'grand', minutes: 240 }, { date: day(4), tier: 'simple', minutes: 130 }])
  })

  it('ouvert tôt, il continue de verser ce qui est travaillé ensuite', () => {
    const opened: CityMove = { id: `coffre-${day1}`, kind: 'coffre', date: day1, ...stamps(at(day1, '18:30')) }
    const attempts = [worked(day1, 130, '18:00'), worked(day1, 70, '21:00')]
    const [early, late] = [see(ws({ attempts, city: [founded, opened] }), at(day1, '22:00')), see(ws({ attempts, city: [founded, { ...opened, ...stamps(at(day1, '21:30')) }] }), at(day1, '22:00'))]
    expect(early.chests).toEqual([])
    expect(early.game.state.coins).toBeCloseTo(late.game.state.coins, 1)
    expect(early.game.state.gears).toBe(late.game.state.gears)
    // Ouvert avant deux heures ou jamais ouvert : rien de plus.
    expect(late.game.state.coins - see(ws({ attempts }), at(day1, '22:00')).game.state.coins).toBeCloseTo(600, 1)
  })

  it('offre un bâtiment après trois heures, dont deux d’affilée et la moitié en exercices', () => {
    const feat = { minutes: 180, longest: 120, practice: 90 }
    expect(earnsGift(feat)).toBe(true)
    for (const short of [{ minutes: 179 }, { longest: 119 }, { practice: 89 }]) expect(earnsGift({ ...feat, ...short })).toBe(false)
    expect(giftKinds(180)).toEqual(['etable', 'immeuble', 'parc', 'entrepot'])
    expect(giftKinds(300)).toHaveLength(9)
    expect(see(ws({ attempts: [worked(day1, 180)] }), at(day1, '22:00')).gifts).toEqual([{ date: day1, minutes: 180 }])
    // En trois morceaux séparés, ce n'est plus d'affilée.
    const split = [worked(day1, 60, '10:00'), worked(day1, 60, '14:00'), worked(day1, 60, '19:00')]
    expect(see(ws({ attempts: split }), at(day1, '22:00')).gifts).toEqual([])
    // Non posé, il attend.
    const waiting = see(ws({ attempts: [worked(day1, 200)] }), at(day(5)))
    expect(waiting.gifts).toEqual([{ date: day1, minutes: 200 }])
    expect(alertsOf(waiting).find((a) => a.id === 'cadeau')).toMatchObject({ go: { plot: 2 } })
  })

  it('agrandit un bâtiment du même genre quand la place manque, et ne le rembourse pas', () => {
    const w = ws({ attempts: [worked(day1, 180)] })
    const city = see(w, at(day1, '22:00'))
    const put = (v: Partial<Extract<CityMove, { kind: 'poser' }>>): CityMove => ({ id: 'x', kind: 'poser', date: day1, plot: 4, building: 'etable', ...stamps(at(day1, '22:00')), ...v })
    expect(refusal(city, put({}))).toBeNull()
    expect(refusal(city, put({ plot: 5 }))).toBe('Ce terrain est déjà construit.')
    expect(refusal(city, put({ plot: 40 }))).toBe('Ce terrain n’est pas encore ouvert.')
    expect(refusal(city, put({ date: day(2) }))).toBe('Ce bâtiment est déjà posé.')
    const before = refundOf(city.game.state.plots.find((p) => p.n === 4)!)
    play(city.game, put({}))
    const grown = city.game.state.plots.find((p) => p.n === 4)!
    expect(grown.level).toBe(2)
    expect(refundOf(grown)).toEqual(before)
  })

  it('trouve un objet un soir sur deux, toujours le même pour un jour donné', () => {
    const all = Array.from({ length: 2000 }, (_, n) => day(n + 1))
    expect(Math.abs(all.filter((d) => chestItem(d, 'simple', new Set())).length / all.length - itemChance)).toBeLessThan(0.04)
    for (const tier of ['simple', 'beau', 'grand'] as const satisfies ChestTier[]) {
      expect(Object.values(rarityOdds[tier]).reduce((a, b) => a + b)).toBe(100)
      const found = all.map((d) => chestItem(d, tier, new Set())).filter((id) => id !== null)
      expect(all.map((d) => chestItem(d, tier, new Set())).filter((id) => id !== null)).toEqual(found)
      for (const rarity of ['commun', 'rare', 'epique'] as const) expect(Math.abs((100 * found.filter((id) => decorRarity[id] === rarity).length) / found.length - rarityOdds[tier][rarity])).toBeLessThan(5)
    }
    const owned = new Set<DecorId>(decorIds.filter((id) => id !== 'neige' && id !== 'banc' && id !== 'verger'))
    for (const d of all.slice(0, 60)) expect(owned.has(chestItem(d, 'grand', owned) ?? 'neige')).toBe(false)
  })

  it('garde un objet choisi autrefois, et change un doublon en métal', () => {
    const chest = (item: DecorId): CityMove => ({ id: 'x', kind: 'coffre', date: day(2), item, ...stamps(at(day(2))) })
    const game = open()
    game.state.chests = [{ date: day1, tier: 'beau' }, { date: day(2), tier: 'simple' }]
    const metal = game.state.metal
    play(game, { ...chest('verger'), date: day1 })
    expect(game.state).toMatchObject({ decor: ['verger'], metal: metal + 25, chests: [{ date: day(2) }] })
    game.day.date = day(3)
    play(game, chest('verger'))
    expect(game.state).toMatchObject({ decor: ['verger'], metal: metal + 25 + 10 + duplicateMetal.rare, chests: [] })
  })
})

describe('journées arrêtées', () => {
  it('laisse hier ouvert et arrête ce qui précède', () => {
    const w = ws({ attempts: [worked(day(1), 200), worked(day(2), 100)] })
    expect(see(w, at(day(2))).toSettle).toEqual([])
    expect(see(w, at(day(4))).toSettle.map((d) => d.date)).toEqual([day(1), day(2)])
  })

  it('ne réécrit plus le passé, sauf si du travail est retrouvé', () => {
    const attempts = [worked(day(1), 200), worked(day(2), 10)]
    const settled = see(ws({ attempts }), at(day(4))).toSettle.map((d): CityMove => ({ id: `jour-${d.date}`, kind: 'jour', ...d, ...stamps(at(day(4))) }))
    const city = [founded, ...settled]
    const now = at(day(4), '08:00')
    const kept = see(ws({ city, attempts }), now)
    expect(kept.toSettle).toEqual([])
    // Réglage changé, travail effacé : rien ne bouge avant hier.
    const changed = see(ws({ city, attempts: attempts.slice(1), settings: { ...defaultSettings, weekdayMinutes: 600 } }), now)
    expect(changed.toSettle).toEqual([])
    const found = see(ws({ city, attempts: [...attempts, worked(day(2), 190)] }), now)
    expect(found.toSettle).toMatchObject([{ date: day(2), minutes: 200, goal: 180, state: { report: { grade: 'bonne' } } }])
  })

  it('compte au soir d’hier un travail noté ce matin', () => {
    const forgotten = { ...worked(day(2), 180), ...stamps(at(day(3), '08:00')) }
    expect(see(ws({ attempts: [forgotten] }), at(day(3), '09:00')).game.state.report).toMatchObject({ date: day(2), grade: 'bonne' })
  })
})

describe('récolte', () => {
  const total = (g: Game) => [wealthOf(g.state, 'coins'), wealthOf(g.state, 'metal')].map(Math.round)

  it('garde ce qui est déjà construit quand les gains baissent', () => {
    const later = open({ coins: 10, metal: 0 })
    play(later, move({ kind: 'construire', plot: 2, building: 'gare' }))
    expect(later.state).toMatchObject({ coins: 0, metal: 0 })
    expect(later.state.plots.at(-1)).toMatchObject({ n: 2, kind: 'gare', level: 1 })
  })

  it('attend dans les bâtiments, sans jamais se perdre ni se compter deux fois', () => {
    const game = after(open(), 120)
    expect(game.state.plots.map((p) => [p.n, (p.ready?.coins ?? 0) > 0, (p.ready?.metal ?? 0) > 0])).toEqual([[0, true, false], [1, true, false], [4, true, false], [5, false, true]])
    const before = total(game)
    play(game, move({ kind: 'recolter', plots: [0, 5] }))
    expect(total(game)).toEqual(before)
    expect(game.state.plots.filter((p) => p.ready).map((p) => p.n)).toEqual([1, 4])
    // Le travail noté ensuite remplit de nouveau ; la fonderie, elle, a déjà toute sa vapeur du jour.
    after(game, 30)
    expect(game.state.plots.filter((p) => p.ready).map((p) => p.n)).toEqual([0, 1, 4])
  })

  it('laisse sur place le métal qui ne tient pas en réserve', () => {
    const game = open({ metal: 115, plots: [plot(5, 'fonderie', { ready: { coins: 0, metal: 30, gold: true } })] })
    play(game, move({ kind: 'recolter', plots: [5] }))
    expect(game.state).toMatchObject({ metal: 120, plots: [{ ready: { coins: 0, metal: 25 } }] })
    expect(harvestOf(game.state, game.state.plots[0]!)).toEqual({ coins: 0, metal: 0, gold: false })
  })

  it('remplit encore la nuit, selon la journée, et pas après une journée vide', () => {
    const nightOf = (minutes: number) => night(after(open(), minutes)).report!.night
    expect(nightOf(0)).toBeUndefined()
    expect(nightOf(240)!.coins).toBeGreaterThan(nightOf(120)!.coins * 1.8)
    const game = after(open(), 180)
    const [coins] = total(game)
    const { night: extra, coins: made } = night(game).report!
    expect(extra!.coins).toBeCloseTo(made * NIGHT_SHARE, 0)
    expect(total(game)[0]! - coins!).toBeGreaterThanOrEqual(Math.floor(extra!.coins))
  })

  it('paie avec ce qui attend si la réserve a changé après coup', () => {
    const game = open({ coins: 100, plots: [plot(0, 'immeuble', { ready: { coins: 500, metal: 0 } })] })
    play(game, move({ kind: 'construire', plot: 1, building: 'immeuble' }))
    expect(total(game)[0]).toBe(150)
  })

  it('dore quelques bâtiments, tirés par la date', () => {
    const draws = Array.from({ length: 400 }, (_, n) => isLucky(day(n), n % 8))
    expect(draws).toEqual(Array.from({ length: 400 }, (_, n) => isLucky(day(n), n % 8)))
    expect(draws.filter(Boolean).length / 400).toBeGreaterThan(LUCK.chance * 0.6)
    expect(draws.filter(Boolean).length / 400).toBeLessThan(LUCK.chance * 1.5)
    const n = Array.from({ length: 200 }, (_, k) => k).find((k) => isLucky(day(2), k))!
    const [plain, gold] = [after(open({ plots: [plot(0, 'immeuble')] }), 60), after(open({ plots: [plot(n, 'immeuble')] }), 60)]
    expect(isLucky(day(2), 0)).toBe(false)
    expect(gold.state.plots[0]!.ready!.coins).toBeCloseTo(plain.state.plots[0]!.ready!.coins * LUCK.factor, 0)
    expect(gold.state.plots[0]!.ready!.gold).toBe(true)
    // Le quota et les comptes du jour ne changent pas.
    expect(gold.day.made.coins).toBe(plain.day.made.coins)
  })
})

describe('élan et niveaux', () => {
  it('monte avec les bonnes journées, retombe sinon, et attend pendant une journée calme', () => {
    const streak = (minutes: number, from: number, goal = 180) => night(after(open({ streak: from }, goal), minutes)).streak
    expect([streak(120, 3), streak(60, 5), streak(0, 5), streak(0, 5, 0)]).toEqual([4, 2, 0, 5])
    expect([0, 4, 10, 40].map(streakBonus)).toEqual([0, 0.08, 0.2, 0.2])
    expect(after(open({ streak: 5 }), 60).day.made.coins).toBeCloseTo(after(open(), 60).day.made.coins * (1 + streakBonus(5)), 1)
  })

  it('monte d’un niveau après assez de chantiers, récompense une fois et ne redescend jamais', () => {
    const game = open({ coins: 5000 })
    expect(rankProgress(game.state)).toEqual({ rank: 1, done: 0, goal: 3 })
    for (const n of [2, 3]) play(game, move({ kind: 'construire', plot: n, building: 'parc' }))
    expect(rankProgress(game.state)).toEqual({ rank: 1, done: 2, goal: 3 })
    const { coins, gears } = game.state
    play(game, move({ kind: 'construire', plot: 6, building: 'parc' }))
    expect(rankProgress(game.state)).toEqual({ rank: 2, done: 0, goal: 4 })
    expect(game.state).toMatchObject({ coins: coins - 350 + rankGain(2).coins, gears: gears + rankGain(2).gears })
    play(game, move({ kind: 'demolir', plot: 6 }))
    play(game, move({ kind: 'construire', plot: 6, building: 'parc' }))
    expect(game.state.rank).toBe(2)
    expect(game.state.gears).toBe(gears + rankGain(2).gears)
  })

  it('rattrape les niveaux d’une ville commencée avant qu’ils existent, et ouvre un terrain tous les trois', () => {
    const { rank: _, ...old } = firstCity()
    const plots = Array.from({ length: 6 }, (_, n) => plot(n, 'immeuble', { level: 3 }))
    const city = open({ ...old, rank: undefined, plots }).state
    expect(city.rank).toBe(4)
    expect(city.coins).toBe(old.coins + rankGain(2).coins + rankGain(3).coins + rankGain(4).coins)
    expect([1, 2, 3, 6].map(landFrom)).toEqual([0, 0, 1, 2])
    expect(rankName(1)).toBe('Hameau')
    expect(rankName(99)).toBe('Capitale')
  })
})

describe('journal', () => {
  beforeEach(deleteAllData)
  const evening = at(day1, '21:00')
  const start = async () => {
    await foundCity(at(day1, '08:00'))
    await db.attempts.bulkAdd([worked(day1, 180, '12:00')])
    return { ws: await loadWorkspace(), now: evening }
  }
  const now = async (when = evening) => cityOf(await loadWorkspace(), when)!

  it('fonde une seule fois', async () => {
    await Promise.all([foundCity(at(day1)), foundCity(at(day(2)))])
    expect(await db.city.toArray()).toMatchObject([{ id: 'fondation', kind: 'fondation', date: day1 }])
  })

  it('enregistre chaque décision, et un double appui ne construit pas deux fois', async () => {
    const chief = await start()
    await collect(chief, [0, 1, 4, 5])
    await expect(collect(chief, [0, 1, 4, 5])).rejects.toThrow('Rien à ramasser')
    const twice = await Promise.allSettled([build(chief, 6, 'etable'), build(chief, 6, 'etable'), build(chief, 7, 'parc')])
    expect(twice.map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled'])
    await improve(chief, 6)
    await setSteam(chief, 5, 'arret')
    await startWork(chief, 'arbres')
    await demolish(chief, 7)
    await expect(repair(chief, 5)).rejects.toThrow('Rien à réparer')
    await expect(trade(chief, 'metal', 5)).rejects.toThrow('trains')
    const { game } = await now()
    expect(game.state.plots.map((p) => [p.n, p.kind, p.level, p.mode])).toEqual([[0, 'immeuble', 1, 'priorite'], [1, 'immeuble', 1, 'priorite'], [4, 'etable', 1, 'priorite'], [5, 'fonderie', 1, 'arret'], [6, 'etable', 2, 'priorite']])
    expect(game.state.works.arbres).toBe(1)
    expect(cityStateSchema.parse(game.state)).toEqual(game.state)
  })

  it('ne signe qu’un contrat proposé et ne tranche la décision qu’une fois', async () => {
    const chief = await start()
    const { game } = await now()
    const [offer] = game.state.contract!.offers
    await expect(signContract(chief, { ...offer!, target: 1 })).rejects.toThrow('plus proposé')
    await signContract(chief, offer!)
    await expect(signContract(chief, offer!)).rejects.toThrow()
    const free = cardOf(game.day.card!, game.state.people)!.options.findIndex((o) => (o.effect.coins ?? 0) >= 0 && (o.effect.metal ?? 0) >= 0 && (o.effect.vivres ?? 0) >= 0)
    await settleCard(chief, game.day.card!, free)
    await expect(settleCard(chief, game.day.card!, free)).rejects.toThrow('déjà prise')
    expect((await now()).game).toMatchObject({ state: { contract: { chosen: offer } }, day: { decided: true } })
  })

  it('ouvre un coffre une fois', async () => {
    const chief = await start()
    const before = (await now()).game.state
    const item = chestItem(day1, 'beau', new Set())
    await openChest(chief, day1)
    await expect(openChest(chief, day1)).rejects.toThrow('déjà ouvert')
    const city = await now()
    expect(city.chests).toEqual([])
    expect(city.game.state).toMatchObject({ coins: before.coins + 500, metal: before.metal + 25, gears: before.gears + 2, decor: item ? [item] : [] })
  })

  it('pose un bâtiment offert une seule fois, sans le payer', async () => {
    const chief = await start()
    const { coins } = (await now()).game.state
    await expect(placeGift(chief, day1, 6, 'gare')).rejects.toThrow('pas offert')
    const twice = await Promise.allSettled([placeGift(chief, day1, 6, 'etable'), placeGift(chief, day1, 7, 'etable')])
    expect(twice.map((r) => r.status)).toEqual(['fulfilled', 'rejected'])
    const city = await now()
    expect(city.gifts).toEqual([])
    expect(city.game.state).toMatchObject({ coins })
    expect(city.game.state.plots.at(-1)).toMatchObject({ n: 6, kind: 'etable', level: 1, paid: { coins: 0, metal: 0 } })
    // Le lendemain, il n'est pas offert une deuxième fois.
    expect((await now(at(day(2)))).gifts).toEqual([])
  })

  it('arrête les journées passées sans changer la ville', async () => {
    const chief = await start()
    await build(chief, 6, 'fonderie')
    const later = at(day(5))
    const before = await now(later)
    await settleCity({ ws: await loadWorkspace(), now: later })
    const settled = await now(later)
    expect(settled.game).toEqual(before.game)
    expect(settled.toSettle).toEqual([])
    expect((await db.city.toArray()).filter((m) => m.kind === 'jour')).toHaveLength(3)
  })

  it('se sauvegarde, se restaure et part avec la démonstration', async () => {
    await startWork(await start(), 'arbres')
    await settleCity({ ws: await loadWorkspace(), now: at(day(4)) })
    const saved = await db.city.toArray()
    const backup = await readBackup(await createBackup({ includeDocuments: true, now: evening }))
    await deleteAllData()
    await restoreBackup(backup, 'fusionner')
    await restoreBackup(backup, 'fusionner')
    expect(await db.city.toArray()).toEqual(saved)

    await deleteAllData()
    await loadDemo(day1)
    await foundCity(at(day1))
    await startWork({ ws: await loadWorkspace(), now: evening }, 'arbres')
    await clearDemo()
    expect(await db.city.count()).toBe(0)
  })

  it('fusionne en gardant la première décision et la journée la mieux remplie', () => {
    const settled = (minutes: number): CityMove => ({ id: 'jour', kind: 'jour', date: day(2), minutes, goal: 180, state: firstCity(), ...stamps(at(day(4))) })
    const [short, long] = [settled(20), settled(150)]
    expect([mergeRecord('city', short, long), mergeRecord('city', long, short)]).toEqual([long, null])
    const work = (n: number): CityMove => ({ id: 'a', kind: 'travaux', item: 'arbres', date: day(n), ...stamps(at(day(n))) })
    expect([mergeRecord('city', work(2), work(1)), mergeRecord('city', work(1), work(2))]).toEqual([work(1), null])
  })

  it('ouvre une base et une sauvegarde de la version 13 sans rien perdre', async () => {
    const old = new Dexie('avant-ville')
    old.version(13).stores({ subjects: 'id', signals: 'id, date', settings: 'id' })
    const maths = subject({ id: 'm' })
    await old.table('subjects').add(maths)
    old.close()
    const opened = new MajorantDatabase('avant-ville')
    expect([await opened.subjects.toArray(), await opened.city.count()]).toEqual([[maths], 0])
    opened.close()
    await Dexie.delete('avant-ville')

    await subjects.create({ name: 'Maths', color: 'bleu', weight: 5, order: 1 })
    const data = { ...(await loadWorkspace()), city: undefined }
    const manifest = { app: 'majorant', formatVersion: 1, schemaVersion: 13, exportedAt: '2026-12-28T00:00:00.000Z', includesDocuments: false }
    const zip = zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), 'data.json': strToU8(JSON.stringify(data)) })
    const backup = await readBackup(new Blob([zip as BlobPart]))
    expect(backup.data).toMatchObject({ city: [], subjects: [{ name: 'Maths' }] })
  })
})
