/** Jarvis tient compte de ce qu'on lui confie, sans jamais le réciter. Ses mots viennent de Claude quand le relais est là. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Env } from '../relais/src/common'
import worker from '../relais/src/index'
import { deleteAllData } from '../src/backup/backup-service'
import { savePrefs } from '../src/data/jarvis-store'
import { relayDb } from '../src/data/relay-db'
import { emptyVoice, loadVoiceState, saveVoiceState } from '../src/data/voice-store'
import { addDays } from '../src/domain/dates'
import { defaultSettings, type About } from '../src/domain/schema'
import { repeats } from '../src/domain/voice'
import { emptyAbout, needsOf } from '../src/pedagogy/acquaintance'
import { defaultPrefs } from '../src/pedagogy/mascot'
import { coachMessages } from '../src/planning/coach'
import { eveningMessages } from '../src/planning/evening'
import { shouldAsk, type Voice } from '../src/planning/voice'
import { dailyWord } from '../src/planning/welcome'
import { widgetDays } from '../src/planning/widget-days'
import { cheerFor } from '../src/planning/word'
import { receiveAnswers, sendQuestion } from '../src/relay/chat-service'
import { connectRelay, disconnectRelay } from '../src/relay/relay-service'
import { syncVoice } from '../src/relay/voice-service'
import { attempt, chapter, exercise, skill, subject, workspace } from './factories'
import { claude, CODE, fakeEnv, RELAY, ROUTINE, signIn, SITE } from './fake-relay'

const today = '2026-12-22'
const now = new Date(`${today}T09:00:00`)
const facts = [
  { id: 'but', text: 'Une école de vétérinaire, la meilleure possible', date: today },
  { id: 'pourquoi', text: 'Mes amis avec qui je passe du bon temps, et ma famille qui compte sur moi', date: today },
  { id: 'obstacle', text: 'mon téléphone', date: today },
  { id: 'passion', text: 'l’escalade en falaise', date: today },
  { id: 'recharge', text: 'une balade avec le chien', date: today },
  { id: 'fierte', text: 'Mon premier dix-huit en physique', date: today },
  { id: 'soutien', text: 'que tu me pousses', date: today },
  { id: 'moment', text: 'le matin après le café', date: today },
]
const told = facts.map((f) => f.text)
const known = (v: Partial<About> = {}) =>
  workspace({
    subjects: [subject({ id: 's' })], chapters: [chapter({ id: 'c', title: 'Limites', status: 'en_cours' })], skills: [skill({ id: 'k' })], exercises: [exercise({ skillIds: ['k'] })],
    settings: { ...defaultSettings, about: { ...emptyAbout, name: 'Camille', facts, ...v } },
  })
const days = Array.from({ length: 28 }, (_, i) => addDays(today, i))

describe('ne jamais réciter une confidence', () => {
  it('reconnaît une reprise, pas un sujet voisin', () => {
    expect(repeats('Pense à cette école de vétérinaire, ce soir.', told)).toBe(true)
    expect(repeats('Range ton téléphone.', told)).toBe(true)
    expect(repeats('Ta famille qui compte sur moi, tu te souviens ?', told)).toBe(true)
    expect(repeats('Ce soir, la porte fermée et une seule lampe allumée.', told)).toBe(false)
    expect(repeats('Une question de ton chapitre, avec quelqu’un de ta classe.', told)).toBe(false)
  })

  it('aucune phrase de l’accueil, des notifications ou du widget ne les reprend, sur quatre semaines', () => {
    for (const form of [null, 'a_plat', 'stress'] as const) {
      const ws = known({ days: form ? days.map((date) => ({ date, form })) : [] })
      const said = days.flatMap((date) => [
        ...[9, 15, 20].flatMap((h) => { const w = dailyWord(ws, new Date(`${date}T${String(h).padStart(2, '0')}:00:00`), undefined, false); return [w.recap, w.joke, w.cheer, w.when, w.why] }),
        ...widgetDays(ws, new Date(`${date}T09:00:00`)).map((d) => d.citation.jarvis),
      ])
      const sent = [...eveningMessages(ws, now, '20:00'), ...coachMessages(ws, now, '20:00', { morning: '07:00', nudge: true, review: '22:30' })].map((m) => m.text)
      for (const text of [...said, ...sent]) expect(text && repeats(text, told), String(text)).toBeFalsy()
      expect([...said, ...sent].join(' ')).not.toMatch(/tu m’as dit|tu me l’as dit|tu m’as parlé|ton but/i)
    }
  })

  it('en tient compte : les conseils changent avec les réponses', () => {
    expect(needsOf({ ...emptyAbout, facts }, 0)).toEqual(['bonne_heure', 'ecran', 'entraide', 'soiree', 'apres', 'pousser'])
    expect(needsOf({ ...emptyAbout, facts }, 2)).not.toContain('bonne_heure')
    const said = (ws: ReturnType<typeof known>) => days.flatMap((d) => [0, 1, 2].map((m) => cheerFor(ws, d, m))).join(' ')
    expect(said(known())).toContain('L’écran dans la pièce d’à côté')
    expect(said(known({ facts: [] }))).not.toContain('L’écran dans la pièce d’à côté')
    // Rien n'en paraît sur l'écran verrouillé.
    expect(days.map((d) => cheerFor(known(), d, 1, true)).join(' ')).not.toContain('L’écran dans')
  })
})

describe('mots écrits par Claude', () => {
  const word = (date: string, more = {}) => ({ date, morning: `Matin du ${date}.`, afternoon: 'Une idée d’après-midi.', evening: 'Un geste pour le soir.', done: 'Là, tu as tenu.', more: 'La suite, maintenant.', quit: 'Tu pars parce que c’est dur ?', quote: 'Et si on essayait ?', ...more })
  const voice = (v: Partial<Voice> = {}): Voice => ({ date: today, form: null, days: [word(today)], quotes: {}, ...v })

  it('remplacent les phrases préparées, selon l’heure et le travail noté', () => {
    const ws = known()
    expect([0, 1, 2].map((m) => cheerFor(ws, today, m, false, false, voice()))).toEqual([`Matin du ${today}.`, 'Une idée d’après-midi.', 'Un geste pour le soir.'])
    expect(cheerFor(ws, today, 2, false, true, voice())).toBe('La suite, maintenant.')
    const long = { ...ws, attempts: [attempt({ date: today, minutes: 200 })] }
    expect(cheerFor(long, today, 2, false, true, voice())).toBe('Là, tu as tenu.')
    // Des mots d'avant l'exigence invitaient à s'arrêter : écartés en attendant les nouveaux.
    expect(cheerFor(ws, today, 0, false, false, voice({ days: [word(today, { more: undefined })] }))).not.toBe(`Matin du ${today}.`)
    // Un jour non écrit : retour aux phrases préparées.
    expect(cheerFor(ws, '2026-12-30', 0, false, false, voice())).toBe(cheerFor(ws, '2026-12-30', 0, false, false))
  })

  it('sont écartés s’ils récitent une confidence ou ignorent une mauvaise journée', () => {
    expect(cheerFor(known(), today, 0, false, false, voice({ days: [word(today, { morning: 'Pense à ton école de vétérinaire.' })] }))).not.toContain('vétérinaire')
    const tired = known({ days: [{ date: today, form: 'a_plat' }] })
    expect(cheerFor(tired, today, 0, false, false, voice())).toContain('Une seule chose')
    expect(cheerFor(tired, today, 0, false, false, voice({ form: 'a_plat' }))).toBe(`Matin du ${today}.`)
  })

  it('n’accompagnent que la citation pour laquelle ils ont été écrits', () => {
    const ws = known()
    const { texte, jarvis } = widgetDays(ws, now)[0]!.citation
    expect(widgetDays(ws, now, voice({ quotes: { [today]: 'Une autre citation.' } }))[0]!.citation.jarvis).toBe(jarvis)
    const plain = texte.replace(/\u00a0|\u202f/g, ' ')
    expect(widgetDays(ws, now, voice({ quotes: { [today]: plain } }))[0]!.citation.jarvis.replace(/\u00a0|\u202f/g, ' ')).toBe('Et si on essayait ?')
  })

  it('se demandent une fois par jour, puis quand il se confie, sans insister', () => {
    const ws = known()
    const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000)
    expect(shouldAsk(emptyVoice, ws, today, now)).toBe(true)
    const failed = { ...emptyVoice, failedAt: now.toISOString() }
    expect([shouldAsk(failed, ws, today, at(5)), shouldAsk(failed, ws, today, at(31))]).toEqual([false, true])
  })
})

describe('par le relais', () => {
  let env: Env
  let wakes = 0
  beforeEach(async () => {
    const stored = new Map<string, string>()
    vi.stubGlobal('window', new EventTarget())
    vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) })
    await deleteAllData()
    await disconnectRelay()
    saveVoiceState(emptyVoice)
    savePrefs(defaultPrefs)
    env = fakeEnv()
    wakes = 0
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url === ROUTINE) { wakes++; return new Response('{}') }
      const headers = new Headers(init?.headers)
      headers.set('Origin', SITE)
      return worker.fetch(new Request(url, { ...init, headers }), env)
    })
    await connectRelay(`${RELAY}#${CODE}`, 'iPhone')
  })
  afterEach(() => vi.unstubAllGlobals())

  const written = (date: string, more = {}) => ({ date, matin: 'Ouvre la fenêtre, puis le cahier. Dans cet ordre.', apres_midi: 'Une question, une seule, avant le goûter.', soir: 'La lampe, la feuille, la date en haut. Le reste suivra.', pas_assez: 'Tu appelles ça une soirée ? La suite.', quand_il_lache: 'Tu pars parce que c’est fini, ou parce que c’est dur ?', apres_travail: 'Voilà une journée qui a servi.', citation: 'Et toi, tu commencerais par quoi ?', ...more })

  it('demande, laisse Claude écrire, refuse une confidence recopiée, puis affiche', async () => {
    const ws = known()
    const mcp = claude(env, (await signIn(env)).access_token)
    await syncVoice(ws, now, today)
    expect(wakes).toBe(1)
    const asked = JSON.parse((await mcp.call('prochaine_question')).text) as { id: string; type: string; question: string }
    expect(asked.type).toBe('mots')
    const { jours } = JSON.parse(asked.question) as { jours: { date: string; citation: string }[] }
    expect(jours.map((d) => d.date)).toEqual([today, '2026-12-23', '2026-12-24'])
    // Le dossier est arrivé avant le réveil.
    expect((await mcp.call('lire_dossier')).text).toContain('vétérinaire')

    expect((await mcp.call('repondre', { id: asked.id, texte: 'Bonjour' })).isError).toBe(true)
    const copied = await mcp.call('ecrire_mots', { id: asked.id, jours: [written(today, { soir: 'Pense à cette école de vétérinaire.' })] })
    expect(copied).toMatchObject({ isError: true })
    expect(copied.text).toContain(`${today}, soir`)
    expect((await mcp.call('ecrire_mots', { id: asked.id, jours: [written(today, { citation: 'x'.repeat(65) })] })).isError).toBe(true)
    await syncVoice(ws, now, today)
    expect(loadVoiceState().voice).toBeNull()

    expect((await mcp.call('ecrire_mots', { id: asked.id, jours: jours.map((d) => written(d.date)) })).isError).toBe(false)
    await syncVoice(ws, now, today)
    const { voice, pending } = loadVoiceState()
    expect(pending).toBeNull()
    expect(cheerFor(ws, '2026-12-23', 2, false, false, voice)).toBe('La lampe, la feuille, la date en haut. Le reste suivra.')
    // Ni nouvelle demande, ni message dans le chat.
    await receiveAnswers()
    expect([wakes, await relayDb.messages.count()]).toEqual([1, 0])
  })

  it('redemande le lendemain ou après une confidence, trois fois par jour au plus', async () => {
    const mcp = claude(env, (await signIn(env)).access_token)
    const finish = async () => {
      const { id } = JSON.parse((await mcp.call('prochaine_question')).text) as { id: string }
      await mcp.call('ecrire_mots', { id, jours: [written(today)] })
    }
    for (let i = 0; i < 5; i++) {
      await syncVoice(known({ name: `Camille ${i}` }), now, today)
      if (loadVoiceState().pending) await finish()
      await syncVoice(known({ name: `Camille ${i}` }), now, today)
    }
    expect(wakes).toBe(3)
    await syncVoice(known(), new Date('2026-12-23T09:00:00'), '2026-12-23')
    expect(wakes).toBe(4)
  })

  it('laisse passer d’abord une question du chat', async () => {
    const mcp = claude(env, (await signIn(env)).access_token)
    await syncVoice(known(), now, today)
    await sendQuestion({ text: 'Et la continuité ?', subject: null, photos: [] })
    const next = async () => (JSON.parse((await mcp.call('prochaine_question')).text) as { type: string }).type
    expect([await next(), await next()]).toEqual(['question', 'mots'])
  })

  it('s’arrête avec le réglage', async () => {
    savePrefs({ ...defaultPrefs, ownWords: false })
    await syncVoice(known(), now, today)
    expect(wakes).toBe(0)
  })
})
