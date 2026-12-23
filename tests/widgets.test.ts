/** Widgets de l'iPhone : accès limité du relais, puis le vrai script dans une imitation de Scriptable. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Env } from '../relais/src/common'
import worker from '../relais/src/index'
import { deleteAllData } from '../src/backup/backup-service'
import { relayDb } from '../src/data/relay-db'
import { addDays } from '../src/domain/dates'
import type { Workspace } from '../src/domain/schema'
import { syncDossier } from '../src/relay/dossier-service'
import { connectRelay, disconnectRelay } from '../src/relay/relay-service'
import { disconnectDevice } from '../src/relay/reminder-service'
import { createWidgetScript, stopWidgets, widgetAccess, widgetsOutdated } from '../src/relay/widget-service'
import { aboutOf } from '../src/pedagogy/acquaintance'
import { overallProgress, widgetDays } from '../src/planning/widget-days'
import { LINE_MAX, QUOTE_MAX, quoteFor, quotes, quoteThemes, themesFor } from '../src/planning/quotes'
import { dailyWord } from '../src/planning/welcome'
import { attempt, chapter, deadline, errorEntry, skill, subject, task, workspace } from './factories'
import { claude, CODE, fakeEnv, RELAY, signIn, SITE } from './fake-relay'
import { runWidget, texts, type Family, type Phone } from './fake-scriptable'

let env: Env
beforeEach(async () => {
  await deleteAllData()
  await disconnectRelay()
  env = fakeEnv()
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    headers.set('Origin', SITE)
    return worker.fetch(new Request(url, { ...init, headers }), env)
  })
  await connectRelay(`${RELAY}#${CODE}`, 'iPhone')
})
afterEach(() => vi.unstubAllGlobals())

const today = '2027-01-05'
const now = new Date(2027, 0, 5, 19, 0)
const ws = (more: Partial<Workspace> = {}) =>
  workspace({
    subjects: [subject({ id: 'm', name: 'Mathématiques' })],
    chapters: [chapter({ id: 'c', subjectId: 'm', title: 'Limites et continuité', status: 'en_cours' }), chapter({ id: 'n', subjectId: 'm', title: 'Suites réelles', status: 'en_cours' })],
    skills: [skill({ id: 's', chapterId: 'c', label: 'Prolonger par continuité' }), skill({ id: 't', chapterId: 'n', label: 'Suites adjacentes' })],
    attempts: [-2, -1, 0].map((d) => attempt({ chapterId: 'c', skillIds: ['s'], stage: 'application', result: 'reussi', autonomy: 'seul', date: addDays(today, d) })),
    errors: [errorEntry({ chapterId: 'c', category: 'calcul', description: 'Erreur très personnelle', skillIds: ['s'] })],
    deadlines: [
      deadline({ title: 'DS 5', kind: 'ds', subjectId: 'm', date: '2027-01-09', time: '08:00', chapterIds: ['c'], notes: 'note privée' }),
      deadline({ title: 'Khôlle de physique', kind: 'colle', date: '2027-01-06', time: '17:30' }),
    ],
    ...more,
  })

const phone = (at = now): Phone => ({
  files: new Map(),
  now: at,
  // Scriptable n'est pas un navigateur : aucune origine envoyée.
  fetch: async (url, headers) => {
    const response = await worker.fetch(new Request(url, { headers }), env)
    return { status: response.status, text: await response.text() }
  },
})
const show = async (script: string, on: Phone, family: Family, parameter: string | null) => texts((await runWidget(script, on, { family, parameter })).widget)
const tokenIn = (script: string) => /const TOKEN = '([0-9a-f]{64})'/.exec(script)![1]!
const read = (token: string, path = '/widget', method = 'GET') => worker.fetch(new Request(RELAY + path, { method, headers: { Authorization: `Bearer ${token}` } }), env)

describe('accès des widgets', () => {
  it('ne donne que ce que les widgets affichent', async () => {
    const { call } = claude(env, (await signIn(env)).access_token)
    await call('retenir', { sujet: 'difficulte', texte: 'Souvenir secret' })
    await syncDossier(ws(), now, today)
    const body = await (await read(tokenIn(await createWidgetScript()))).text()
    expect(Object.keys(JSON.parse(body) as object).sort()).toEqual(['chapitres', 'defi', 'echeances', 'envoye_le', 'erreurs', 'jour', 'jours', 'progression', 'regularite', 'semaine'])
    expect(body).not.toMatch(/Souvenir secret|très personnelle|note privée|Prolonger/)
    expect(JSON.parse(body)).toMatchObject({ jour: today, erreurs: 1, regularite: { serie: 3 }, chapitres: [{ titre: 'Limites et continuité', competences: 1, testees: 1, erreurs: 1 }, { titre: 'Suites réelles', testees: 0 }] })
  })

  it('refuse un jeton faux, et ne permet ni écriture ni autre lecture', async () => {
    await syncDossier(ws(), now, today)
    const token = tokenIn(await createWidgetScript())
    expect((await read('0'.repeat(64))).status).toBe(401)
    expect((await worker.fetch(new Request(`${RELAY}/widget`), env)).status).toBe(401)
    for (const [path, method] of [['/widget', 'POST'], ['/widgets', 'GET'], ['/widgets', 'POST'], ['/souvenirs', 'GET'], ['/dossier', 'POST'], ['/mcp', 'POST']] as const) {
      expect((await read(token, path, method)).status, `${method} ${path}`).toBeGreaterThanOrEqual(400)
    }
  })

  it('ne garde le jeton nulle part ailleurs que dans le script', async () => {
    const token = tokenIn(await createWidgetScript())
    expect(JSON.stringify(await relayDb.link.toArray())).not.toContain(token)
    expect(JSON.stringify((await env.DB.prepare('SELECT * FROM widgets').all()).results)).not.toContain(token)
  })

  it('coupe l’ancien script quand on en refait un, quand on coupe l’accès, et à la déconnexion', async () => {
    await syncDossier(ws(), now, today)
    const first = tokenIn(await createWidgetScript())
    expect(await widgetAccess()).toMatchObject({ readAt: null })
    expect((await read(first)).status).toBe(200)
    expect((await widgetAccess())!.readAt).not.toBeNull()
    const second = tokenIn(await createWidgetScript())
    expect([(await read(first)).status, (await read(second)).status]).toEqual([401, 200])
    await stopWidgets()
    expect((await read(second)).status).toBe(401)
    expect(await widgetAccess()).toBeNull()
    const third = tokenIn(await createWidgetScript())
    await disconnectDevice()
    expect((await read(third)).status).toBe(401)
  })

  it('montre les données de l’appareil qui a préparé le script, pas celles d’un autre', async () => {
    await syncDossier(ws(), now, today)
    const script = await createWidgetScript()
    await disconnectRelay()
    await connectRelay(`${RELAY}#${CODE}`, 'Ordinateur')
    await syncDossier(ws({ deadlines: [] }), now, today)
    expect((await show(script, phone(), 'small', null)).join(' ')).toContain('Khôlle de physique')
  })
})

describe('script Scriptable', () => {
  const ready = async (data = ws()) => {
    await syncDossier(data, now, today)
    return createWidgetScript()
  }

  it('choisit le widget avec le paramètre, accents et majuscules compris', async () => {
    const script = await ready()
    for (const word of ['epreuves', 'Épreuves', '', null]) expect(await show(script, phone(), 'medium', word)).toContain('Ensuite')
    for (const word of ['regularite', 'Régularité ']) expect((await show(script, phone(), 'medium', word)).join(' ')).toContain('jours d’affilée')
    for (const word of ['maitrise', 'Maîtrise']) expect((await show(script, phone(), 'medium', word)).join(' ')).toContain('À consolider d’abord')
  })

  it('classe les épreuves et compte les jours', async () => {
    const script = await ready()
    expect(await show(script, phone(), 'medium', 'epreuves')).toEqual(['Prochaine', 'Demain', 'Khôlle de physique', 'mer. 6 janv., 17 h 30', 'Ensuite', 'J−4', 'DS 5', 'sam. 9 janv., 8 h'])
    // Le lendemain, sans rouvrir Majorant, le compte est juste.
    expect((await show(script, phone(new Date(2027, 0, 6, 7, 0)), 'small', 'epreuves')).slice(1, 3)).toEqual(['Aujourd’hui', 'Khôlle de physique'])
    expect(await show(script, phone(new Date(2027, 0, 10, 7, 0)), 'small', 'epreuves')).toContain('Rien de prévu')
  })

  it('ne présente jamais un jour inconnu comme un jour sans travail', async () => {
    const script = await ready()
    const later = await runWidget(script, phone(new Date(2027, 0, 8, 12, 0)), { family: 'small', parameter: 'regularite' })
    const shown = texts(later.widget)
    expect(shown).toContain('au 5 janv.')
    // Du 2 au 8 janvier : rien les 2, noté du 3 au 5, puis trois jours inconnus.
    expect(shown.filter((t) => ['○', '●', '·'].includes(t))).toEqual(['○', '●', '●', '●', '·', '·', '·'])
  })

  it('distingue un chapitre fragile d’un chapitre jamais testé', async () => {
    const shown = await show(await ready(), phone(), 'large', 'maitrise')
    expect(shown.indexOf('Limites et continuité')).toBeLessThan(shown.indexOf('Suites réelles'))
    expect(shown).toContain('pas d’essai')
    expect(shown).toContain('1 erreur à corriger')
  })

  it.each(['small', 'medium', 'large', 'accessoryCircular', 'accessoryRectangular', 'accessoryInline'] as const)('s’affiche en %s, avec et sans données', async (family) => {
    const script = await ready()
    for (const word of ['epreuves', 'regularite', 'maitrise', 'bonjour', 'mission', 'progression', 'echeance', 'citation']) expect((await show(script, phone(), family, word)).length).toBeGreaterThan(0)
    await syncDossier(workspace({}), now, today)
    for (const word of ['epreuves', 'regularite', 'maitrise', 'bonjour', 'mission', 'progression', 'echeance', 'citation']) expect((await show(script, phone(), family, word)).length).toBeGreaterThan(0)
  })

  it('garde la dernière copie hors ligne, et l’efface quand l’accès est coupé', async () => {
    const script = await ready()
    const on = phone()
    await show(script, on, 'small', 'epreuves')
    const offline = { ...on, fetch: () => Promise.reject(new Error('hors ligne')) }
    expect(await show(script, offline, 'small', 'epreuves')).toContain('Khôlle de physique')
    expect(await show(script, { ...offline, files: new Map() }, 'small', 'epreuves')).toContain('Hors ligne')
    await stopWidgets()
    expect(await show(script, on, 'small', 'epreuves')).toContain('Accès coupé')
    expect(on.files.size).toBe(0)
  })

  it('le dit quand Majorant n’a encore rien envoyé', async () => {
    expect(await show(await createWidgetScript(), phone(), 'small', null)).toContain('Presque prêt')
  })

  it('signale un script d’avant le nouveau dessin, pas celui qui vient d’être fait', async () => {
    await createWidgetScript()
    expect(widgetsOutdated((await widgetAccess())!)).toBe(false)
    expect(widgetsOutdated({ createdAt: '2026-12-22T11:00:00.000Z', readAt: null })).toBe(true)
  })

  it('dessine un fond sur l’écran d’accueil, jamais sur l’écran verrouillé', async () => {
    const script = await ready()
    expect((await runWidget(script, phone(), { family: 'small' })).widget!.props.backgroundImage).toBeTruthy()
    expect((await runWidget(script, phone(), { family: 'accessoryRectangular' })).widget!.props.backgroundImage).toBeUndefined()
  })

  it('montre la vraie mission, prévue deux jours d’avance, puis avoue ne plus savoir', async () => {
    const script = await ready(ws({ tasks: [task({ title: 'Revoir les suites', subjectId: 'm', plannedFor: today, estimatedMinutes: 20 })] }))
    const shown = await show(script, phone(), 'medium', 'mission')
    expect(shown).toContain('Mission du jour')
    expect(shown.join(' ')).toMatch(/\d+ min/)
    expect(await show(script, phone(new Date(2027, 0, 7, 7, 0)), 'medium', 'mission')).not.toContain('Mission inconnue')
    expect(await show(script, phone(new Date(2027, 0, 8, 7, 0)), 'medium', 'mission')).toContain('Mission inconnue')
    expect((await show(script, phone(new Date(2027, 0, 8, 7, 0)), 'medium', 'citation')).join(' ')).toContain('plus de nouvelles')
  })

  it('calcule la progression sur les chapitres commencés, sans rien inventer', async () => {
    expect(overallProgress(ws(), today)).toEqual({ pct: 25, semaine: 25 })
    expect(overallProgress(ws(), addDays(today, 10))).toEqual({ pct: 25, semaine: 0 })
    expect(overallProgress(ws({ attempts: [] }), today)).toBeNull()
    expect(await show(await ready(), phone(), 'small', 'progression')).toEqual(['Ma progression', '25 %', '+25 points en 7 jours'])
    await syncDossier(ws({ attempts: [] }), now, today)
    expect((await show(await createWidgetScript(), phone(), 'small', 'progression')).join(' ')).not.toContain('%')
  })

  it('n’affiche jamais une confidence dans la citation', () => {
    const base = ws()
    const about = { ...aboutOf(base), facts: [{ id: 'obstacle', text: 'peur secrète', date: today }] }
    const told = { ...base, settings: { ...base.settings, about } }
    expect(JSON.stringify(widgetDays(told, now))).not.toContain('peur secrète')
  })

  it('n’a que des citations courtes, sourcées et uniques', () => {
    const all = Object.values(quotes).flat()
    expect(new Set(all.map((q) => q.texte)).size).toBe(all.length)
    for (const q of all) {
      expect(q.texte.length, q.texte).toBeLessThanOrEqual(QUOTE_MAX)
      expect(q.jarvis.length, q.jarvis).toBeLessThanOrEqual(LINE_MAX)
      expect(q.auteur && q.source).toBeTruthy()
      expect(q.texte + q.jarvis).not.toContain('\'')
    }
  })

  it('choisit la citation selon la journée, une par jour, jamais celle de l’accueil', () => {
    const quiet = ws({ deadlines: [], attempts: [attempt({ chapterId: 'c', result: 'partiel', date: addDays(today, -1) })] })
    expect(themesFor(quiet, today)).toEqual(['resister', 'commencer', 'sens'])
    expect(themesFor(ws(), today)).toEqual(['epreuve'])
    const tired = { ...quiet, settings: { ...quiet.settings, about: { ...aboutOf(quiet), days: [{ date: today, form: 'a_plat' as const }] } } }
    expect(themesFor(tired, today)).toEqual(['souffler'])
    const calm = ws({ deadlines: [], attempts: [] })
    const fortnight = Array.from({ length: 14 }, (_, i) => quoteFor(calm, addDays(today, i)).texte)
    expect(new Set(fortnight).size).toBe(14)
    const home = dailyWord(calm, now, undefined, false)
    expect([home.recap, home.joke, home.cheer].join(' ')).not.toContain(quoteFor(calm, today).texte)
    for (const theme of quoteThemes) expect(quotes[theme].length).toBeGreaterThanOrEqual(5)
  })

  it('rappelle le but dans la citation quand il tient sur la ligne', () => {
    const base = ws({ deadlines: [], attempts: [] })
    const aiming = (text: string) => ({ ...base, settings: { ...base.settings, about: { ...aboutOf(base), facts: [{ id: 'but', text, date: today }] } } })
    const lines = (text: string) => Array.from({ length: 28 }, (_, i) => quoteFor(aiming(text), addDays(today, i)).jarvis)
    expect(lines('piloter')).toContain('Ton pourquoi à toi : piloter.')
    expect(lines('x'.repeat(80)).join(' ')).not.toContain('xxx')
  })

  it('montre la citation entière, son auteur et le mot de Jarvis', async () => {
    const script = await ready()
    const expected = widgetDays(ws(), now)[0]!.citation
    expect(await show(script, phone(), 'medium', 'citation')).toEqual([expected.texte, expected.auteur, expected.jarvis])
    expect(await show(script, phone(), 'small', 'citation')).toEqual([expected.texte, expected.auteur])
    expect((await show(script, phone(), 'accessoryRectangular', 'citation'))[0]).toBe(expected.texte)
  })

  it('reste lisible avec un relais ou une application plus ancienne', async () => {
    const script = await ready()
    const old: Phone = { ...phone(), fetch: async (url, headers) => {
      const { status, text } = await phone().fetch(url, headers)
      const { jours: _, progression: __, ...rest } = JSON.parse(text) as Record<string, unknown>
      return { status, text: JSON.stringify(rest) }
    } }
    expect(await show(script, old, 'medium', 'mission')).toContain('Mission inconnue')
    expect(await show(script, old, 'small', 'progression')).toContain('À venir')
  })

  it('demande une nouvelle lecture juste après minuit', async () => {
    const { refreshAfter } = await runWidget(await ready(), phone(new Date(2027, 0, 5, 23, 50)), { family: 'small' })
    expect(refreshAfter).toEqual(new Date(2027, 0, 6, 0, 1))
  })

  it('propose un essai de chaque widget dans Scriptable', async () => {
    const { menu, widget } = await runWidget(await ready(), phone(), { choice: 2 })
    expect(menu).toEqual(['Quel widget veux-tu voir ?', 'Prochaines épreuves', 'Ma régularité', 'Maîtrise des chapitres', 'Bonjour', 'Mission du jour', 'Ma progression', 'Prochaine échéance', 'Citation du jour'])
    expect(texts(widget)).toContain('À consolider d’abord')
  })
})
