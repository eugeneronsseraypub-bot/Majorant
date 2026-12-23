/** Jarvis apprend des actes : jamais sans assez d'exemples, et ce qu'il apprend change ce qu'il dit. */
import { readFileSync } from 'node:fs'
import Dexie from 'dexie'
import { strToU8, zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBackup, deleteAllData, readBackup, restoreBackup } from '../src/backup/backup-service'
import { MajorantDatabase } from '../src/data/db'
import { clearDemo, loadDemo } from '../src/data/demo'
import { savePrefs } from '../src/data/jarvis-store'
import { loadWorkspace } from '../src/data/repositories'
import { collectReceived, forgetSignals, recordSignal } from '../src/data/signals'
import { addDays } from '../src/domain/dates'
import { relayReminderSchema } from '../src/domain/relay'
import type { Signal } from '../src/domain/schema'
import { defaultPrefs } from '../src/pedagogy/mascot'
import { coachMessages, visitTimes } from '../src/planning/coach'
import { buildDossier } from '../src/planning/dossier'
import { quitLines } from '../src/planning/drive'
import { eveningMessages } from '../src/planning/evening'
import { beforeStop, habitsOf, provenLines, stopToExplain, triedLines, usualStart } from '../src/planning/habits'
import { quitWord } from '../src/planning/word'
import { attempt, chapter, exercise, signal, skill, slot, subject, workspace } from './factories'

// Mardi 22 décembre 2026.
const today = '2026-12-22'
const now = new Date(`${today}T20:00:00`)
const iso = (date: string, time: string) => new Date(`${date}T${time}:00`).toISOString()
const seen = (date: string, time: string, v: Partial<Signal> = {}) => signal({ date, createdAt: iso(date, time), ...v })
const classes = [1, 2, 3, 4, 5].map((weekday) => slot({ weekday, end: '17:00' }))
/** Les cinq derniers jours de cours avant aujourd'hui. */
const schoolDays = ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-21']
const has = (signals: Signal[], id: string) => habitsOf(workspace({ signals, slots: classes }), today).find((h) => h.id === id)

describe('habitudes', () => {
  it('ne dit rien sans données, ni en dessous du seuil', () => {
    expect(habitsOf(workspace(), today)).toEqual([])
    const four = schoolDays.slice(0, 4).map((d) => seen(d, '19:10'))
    expect(has(four, 'debut_cours')).toBeUndefined()
    // Aujourd'hui n'est pas fini : il ne complète pas les cinq jours.
    expect(has([...four, seen(today, '19:10')], 'debut_cours')).toBeUndefined()
  })

  it('trouve l’heure du premier travail, sans mélanger jours de cours et jours libres', () => {
    const signals = schoolDays.flatMap((d, i) => [seen(d, `19:${10 + i}`), seen(d, '21:30')])
    expect(has(signals, 'debut_cours')).toMatchObject({ text: 'Les jours de cours, tu commences vers 19\u00a0h\u00a010.', basis: '5 jours notés' })
    expect(has(signals, 'debut_libre')).toBeUndefined()
    // Un essai noté compte depuis son début, minuit passé appartient à la veille.
    const attempts = schoolDays.map((date) => attempt({ date, createdAt: iso(date, '20:00'), minutes: 60 }))
    expect(usualStart(workspace({ attempts, slots: classes, signals: [seen('2026-12-17', '00:30')] }), today, false)).toEqual({ minutes: 19 * 60, days: 5 })
  })

  it('sait quand il lâche, pourquoi, et ce qu’il évite', () => {
    const stops = schoolDays.map((d, i) => seen(d, '20:00', { kind: 'arret', stayed: false, minutes: 38 + i }))
    expect(has(stops, 'arret')).toMatchObject({ text: expect.stringContaining('40\u00a0min'), basis: '5 arrêts' })
    const reasons = (['difficulte', 'difficulte', 'fatigue', 'difficulte', 'imprevu'] as const).map((reason, i) => seen(schoolDays[i]!, '20:01', { kind: 'raison', reason }))
    expect(has(reasons, 'raison')).toMatchObject({ text: 'Tu arrêtes surtout quand ça devient difficile.', basis: '3 fois sur 4' })
    const avoided = ['Physique', 'Physique', 'Maths', 'Physique'].map((text, i) => seen(schoolDays[i]!, '19:00', { kind: 'evite', text }))
    expect(has(avoided, 'evite')?.text).toContain('Physique')
    const ws = workspace({ signals: stops })
    expect([beforeStop(ws, today, 20), beforeStop(ws, today, 60)]).toEqual([null, null])
    expect(beforeStop(ws, today, 38)).toBeTruthy()
  })

  it('oublie ce qui date de plus de six semaines', () => {
    expect(has(schoolDays.map((d) => seen(addDays(d, -49), '19:10')), 'debut_cours')).toBeUndefined()
  })

  it('demande une seule fois pourquoi il s’est arrêté, aujourd’hui ou hier', () => {
    const stop = seen('2026-12-21', '20:00', { kind: 'arret', stayed: false, minutes: 20 })
    expect(stopToExplain(workspace({ signals: [stop] }), today)).toBe(stop)
    expect(stopToExplain(workspace({ signals: [stop, seen(today, '08:00', { kind: 'raison' })] }), today)).toBeNull()
    expect(stopToExplain(workspace({ signals: [stop] }), '2026-12-23')).toBeNull()
    expect(stopToExplain(workspace({ signals: [{ ...stop, stayed: true }] }), today)).toBeNull()
  })
})

describe('ce qui marche', () => {
  const [good, bad] = [quitLines[0]!, quitLines[1]!]
  const kept = (text: string, stayed: boolean, time: string) => seen('2026-12-21', time, { kind: 'arret', text, stayed, minutes: 30 })
  const learned = workspace({ signals: [kept(good, true, '19:00'), kept(good, true, '19:30'), kept(bad, false, '20:00'), kept(bad, false, '20:30'), kept(bad, false, '21:00')] })

  it('compte un message comme suivi si du travail commence dans la demi-heure, et ne juge pas trop tôt', () => {
    const message = (time: string) => seen(today, time, { kind: 'message', slot: 'relance', text: 'Allez.' })
    const lines = triedLines(workspace({ signals: [message('17:00'), message('18:00'), seen(today, '18:20'), message('19:45')] }), now.getTime())
    expect(lines.map((l) => l.worked)).toEqual([false, true])
  })

  it('redit plus souvent ce qui a marché, retire ce qui échoue trois fois', () => {
    const lines = provenLines(learned, quitLines)
    expect(lines.filter((l) => l === good)).toHaveLength(2)
    expect(lines).not.toContain(bad)
    expect(lines.some((l, i) => l === lines[(i + 1) % lines.length])).toBe(false)
    expect(provenLines(workspace(), quitLines)).toBe(quitLines)
    const said = Array.from({ length: 60 }, (_, rank) => quitWord(learned, now, 2, null, { rank }))
    expect(said).not.toContain(bad)
    expect(said.filter((l) => l === good).length).toBeGreaterThan(60 / quitLines.length)
  })

  it('ne se retrouve jamais sans rien à dire', () => {
    const failed = workspace({ signals: quitLines.flatMap((text) => ['19:00', '19:30', '20:00'].map((time) => kept(text, false, time))) })
    expect(provenLines(failed, quitLines)).toEqual(quitLines)
  })

  it('passe juste avant son heure un jour libre', () => {
    const saturdays = ['2026-11-28', '2026-11-29', '2026-12-05', '2026-12-06', '2026-12-12']
    const at = (time: string) => visitTimes(workspace({ slots: classes, signals: saturdays.map((d) => seen(d, time)) }), '2026-12-26', '20:00')
    expect(at('09:30')).toEqual(['09:10', '15:00'])
    expect(at('14:00')).toEqual(['10:30', '13:40'])
    expect(visitTimes(workspace({ slots: classes }), '2026-12-26', '20:00')).toEqual(['10:30', '15:00'])
  })

  it('chaque message part avec son moment et sa phrase, dans les limites du relais', () => {
    const ws = workspace({ subjects: [subject({ id: 's' })], chapters: [chapter({ id: 'c', status: 'en_cours' })], skills: [skill({ id: 'k' })], exercises: [exercise({ skillIds: ['k'] })] })
    const messages = [...eveningMessages(ws, new Date(`${today}T09:00:00`), '20:00'), ...coachMessages(ws, new Date(`${today}T09:00:00`), '20:00', { morning: '07:00', nudge: true, review: '22:30' })]
    expect(new Set(messages.map((m) => m.slot))).toEqual(new Set([undefined, 'seance', 'visite', 'relance']))
    for (const m of messages) if (m.said) expect(m.text).toContain(m.said)
    expect(relayReminderSchema.shape.messages.safeParse(messages).success).toBe(true)
  })

  it('Claude lit les effets dans le dossier, sauf si l’étudiant a coupé l’apprentissage', () => {
    const { ce_que_montrent_ses_actes: acts } = buildDossier(learned, now, today)
    expect(acts).toMatchObject({ phrases_qui_l_ont_remis_au_travail: [good], phrases_sans_effet: [bad] })
    expect(buildDossier(learned, now, today, undefined, null, null, 2, false).ce_que_montrent_ses_actes).toBeNull()
  })
})

describe('le journal', () => {
  beforeEach(async () => {
    const stored = new Map<string, string>()
    vi.stubGlobal('window', new EventTarget())
    vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) })
    await deleteAllData()
    savePrefs(defaultPrefs)
  })
  afterEach(() => vi.unstubAllGlobals())
  const signals = async () => (await loadWorkspace()).signals

  it('n’écrit rien si l’étudiant l’a coupé, et s’efface sans toucher au travail', async () => {
    savePrefs({ ...defaultPrefs, learn: false })
    await recordSignal({ kind: 'depart' })
    expect(await signals()).toEqual([])
    savePrefs(defaultPrefs)
    await recordSignal({ kind: 'depart' }, now)
    expect(await signals()).toMatchObject([{ kind: 'depart', date: today }])
    await forgetSignals()
    expect(await signals()).toEqual([])
  })

  it('s’ajoute à une base existante sans y toucher', async () => {
    const name = 'majorant-avant-journal'
    const old = new Dexie(name)
    old.version(8).stores({ subjects: 'id', chapters: 'id, subjectId', attempts: 'id, chapterId, targetId, date', settings: 'id' })
    const kept = [subject({ id: 's' }), chapter({ id: 'c' }), attempt({ id: 'a' })]
    await old.table('subjects').add(kept[0])
    await old.table('chapters').add(kept[1])
    await old.table('attempts').add(kept[2])
    old.close()
    const upgraded = new MajorantDatabase(name)
    expect([await upgraded.subjects.get('s'), await upgraded.chapters.get('c'), await upgraded.attempts.get('a')]).toEqual(kept)
    expect(await upgraded.signals.count()).toBe(0)
    upgraded.close()
    await Dexie.delete(name)
  })

  it('garde quatre mois', async () => {
    await recordSignal({ kind: 'depart' }, new Date('2026-08-01T10:00:00'))
    await recordSignal({ kind: 'depart' }, now)
    expect((await signals()).map((s) => s.date)).toEqual([today])
  })

  it('n’apprend rien de la démonstration', async () => {
    await loadDemo(today)
    await recordSignal({ kind: 'depart' }, now)
    expect(await signals()).toMatchObject([{ demo: true }])
    await clearDemo()
    expect(await signals()).toEqual([])
  })

  it('range une notification une seule fois, et vide la boîte même si elle est illisible', async () => {
    const box = new Map<string, Response>()
    const put = (key: string, body: string) => box.set(key, new Response(body))
    vi.stubGlobal('caches', { open: async () => ({ keys: async () => [...box.keys()], match: async (k: string) => box.get(k), delete: async (k: string) => box.delete(k) }) })
    const received = JSON.stringify({ slot: 'relance', text: 'Allez.', createdAt: iso(today, '20:10') })
    put('a', received)
    put('b', received)
    put('c', 'illisible')
    await collectReceived()
    expect(await signals()).toMatchObject([{ kind: 'message', slot: 'relance', text: 'Allez.', date: today, createdAt: iso(today, '20:10') }])
    expect(box.size).toBe(0)
  })

  it('le service worker affiche la notification, puis note le message, jamais un essai', async () => {
    const listeners = new Map<string, (event: unknown) => void>()
    const noted: { url: string; body: unknown }[] = []
    const shown: string[] = []
    const self = { addEventListener: (type: string, run: (event: unknown) => void) => listeners.set(type, run), registration: { scope: 'https://exemple.test/', showNotification: async (title: string) => void shown.push(title) } }
    const box = { open: async () => ({ put: async (url: string, response: Response) => void noted.push({ url, body: await response.json() }) }) }
    new Function('self', 'caches', readFileSync('public/notifications.js', 'utf8'))(self, box)
    const push = async (message: object) => {
      let done: Promise<unknown> = Promise.resolve()
      listeners.get('push')!({ data: { json: () => message }, waitUntil: (p: Promise<unknown>) => { done = p } })
      await done
    }
    await push({ title: 'Relance', text: 'Allez.\nTD 4', slot: 'relance', said: 'Allez.' })
    await push({ title: 'Bilan', text: 'Aujourd’hui…' })
    expect(shown).toEqual(['Relance', 'Bilan'])
    expect(noted).toMatchObject([{ url: expect.stringContaining('https://exemple.test/recu/'), body: { slot: 'relance', text: 'Allez.' } }])
  })

  it('suit les sauvegardes, et une sauvegarde plus ancienne s’ouvre toujours', async () => {
    await recordSignal({ kind: 'arret', text: 'Reste.', stayed: true, minutes: 12 }, now)
    const before = await signals()
    const backup = await readBackup(await createBackup({ includeDocuments: false }))
    await deleteAllData()
    await restoreBackup(backup, 'fusionner')
    expect(await signals()).toEqual(before)
    const empty = { subjects: [], chapters: [], tasks: [], deadlines: [], slots: [], skills: [], errors: [], documents: [], reviews: [], knowledge: [], exercises: [], attempts: [], settings: null }
    const manifest = { app: 'majorant', formatVersion: 1, schemaVersion: 8, exportedAt: '2026-12-20T00:00:00.000Z', includesDocuments: false }
    const old = new Blob([zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), 'data.json': strToU8(JSON.stringify(empty)) }) as Uint8Array<ArrayBuffer>])
    expect((await readBackup(old)).data.signals).toEqual([])
  })
})
