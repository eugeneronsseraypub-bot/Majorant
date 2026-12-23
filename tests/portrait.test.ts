/** Le portrait : écrit par Claude quand il y a de quoi, tranché par l'étudiant, jamais récité. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Env } from '../relais/src/common'
import worker from '../relais/src/index'
import { createBackup, deleteAllData, readBackup, restoreBackup } from '../src/backup/backup-service'
import { savePrefs } from '../src/data/jarvis-store'
import { loadPortraitState, savePortraitState } from '../src/data/portrait-store'
import { relayDb } from '../src/data/relay-db'
import { loadWorkspace, tellJarvis } from '../src/data/repositories'
import { addDays } from '../src/domain/dates'
import type { RelayPortrait } from '../src/domain/relay'
import { defaultSettings, type About } from '../src/domain/schema'
import { answered, emptyAbout, mergeAbout, nextQuestion } from '../src/pedagogy/acquaintance'
import { defaultPrefs } from '../src/pedagogy/mascot'
import { buildDossier } from '../src/planning/dossier'
import { emptyPortraitState, judged, portraitWait, shouldDraw, withoutPortrait, withPortrait } from '../src/planning/portrait'
import { basisOf } from '../src/planning/voice'
import { receiveAnswers } from '../src/relay/chat-service'
import { syncPortrait } from '../src/relay/portrait-service'
import { connectRelay, disconnectRelay } from '../src/relay/relay-service'
import { attempt, deadline, workspace } from './factories'
import { claude, CODE, fakeEnv, RELAY, ROUTINE, signIn, SITE } from './fake-relay'

const today = '2026-12-22'
const now = new Date(`${today}T09:00:00`)
const facts = [
  { id: 'but', text: 'Une école de vétérinaire, la meilleure possible', date: '2026-12-01' },
  { id: 'matiere', text: 'la physique', date: '2026-12-01' },
]
const worked = ['2026-12-17', '2026-12-18', '2026-12-21'].map((date) => attempt({ date, createdAt: `${date}T19:00:00.000Z` }))
const known = (v: Partial<About> = {}, attempts = worked) => workspace({ attempts, settings: { ...defaultSettings, about: { ...emptyAbout, name: 'Camille', facts, days: [{ date: today, form: 'ca_va' }], holidayUntil: '2027-01-03', ...v } } })
const trait = (text: string, v = {}) => ({ theme: 'frein' as const, text, proof: 'Quatre arrêts sur cinq suivent un exercice raté.', trust: 'probable' as const, ...v })
const written: RelayPortrait = {
  traits: [trait('Tu lâches quand un calcul ne tombe pas juste.'), trait('Le soir, la physique passe toujours après le reste.', { theme: 'matiere', trust: 'hypothese' })],
  evolution: 'Tu tiens dix minutes de plus qu’au début du mois.',
  talk: 'Poser une question courte marche mieux qu’un constat.',
  questions: [{ text: 'Que fais-tu dans la minute qui suit un calcul faux ?', use: 'C’est là que tout se joue.' }],
}
const [first, second] = written.traits.map((t) => t.text) as [string, string]

describe('quand le demander', () => {
  it('attend un prénom et trois jours notés, puis une semaine et du nouveau', () => {
    expect(portraitWait(known({ name: '' }), today)).toContain('appeler')
    expect(portraitWait(known({}, worked.slice(0, 2)), today)).toBe('Encore 1 jour de travail noté, et il pourra écrire le premier.')
    expect(portraitWait(known({}, worked.map((a) => ({ ...a, demo: true }))), today)).toContain('Encore 3 jours')
    expect(portraitWait(known(), today)).toBeNull()
    const drawn = (date: string) => ({ portrait: { date, ...written, traits: [], questions: [] } })
    expect(portraitWait(known(drawn('2026-12-20')), today)).toBe('Le prochain dans 5 jours.')
    expect(portraitWait(known(drawn('2026-12-15')), today)).toBeNull()
    expect(portraitWait(known(drawn('2026-12-15')), '2026-12-22')).toBeNull()
    expect(portraitWait(known(drawn('2026-12-21')), '2026-12-30')).toContain('Rien de nouveau')
  })

  it('une demande par jour au plus, sans insister après un échec', () => {
    const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000)
    expect(shouldDraw(emptyPortraitState, known(), today, now)).toBe(true)
    expect(shouldDraw({ ...emptyPortraitState, askedOn: today }, known(), today, now, true)).toBe(false)
    const failed = { ...emptyPortraitState, failedAt: now.toISOString() }
    expect([shouldDraw(failed, known(), today, at(5)), shouldDraw(failed, known(), today, at(5), true), shouldDraw(failed, known(), today, at(31))]).toEqual([false, true, true])
    const pending = { ...emptyPortraitState, pending: { id: 'x', at: now.toISOString() }, askedOn: today }
    expect(shouldDraw(pending, known(), today, at(60))).toBe(false)
    expect(shouldDraw(pending, known(), addDays(today, 1), at(25 * 60))).toBe(true)
  })
})

describe('l’étudiant tranche', () => {
  const about = withPortrait(known().settings.about!, written, today)

  it('confirme, refuse, corrige ; un trait refusé ne revient pas', () => {
    expect(judged(about, first, true, today).portrait!.traits.map((t) => t.confirmed)).toEqual([true, false])
    const corrected = judged(judged(about, first, true, today), second, false, today, ' Je la garde pour  le matin. ')
    expect(corrected.portrait!.traits.map((t) => t.text)).toEqual([first])
    expect(corrected.refused).toEqual([{ text: second, truth: 'Je la garde pour le matin.', date: today }])
    const next = withPortrait(corrected, { ...written, evolution: 'Plus régulier.' }, '2026-12-29')
    expect(next.portrait!.traits).toMatchObject([{ text: first, confirmed: true }])
    expect(next.path!.map((p) => p.date)).toEqual([today, '2026-12-29'])
    const { portrait } = buildDossier({ ...known(), settings: { ...defaultSettings, about: next } }, now, today)
    expect(portrait).toMatchObject({ traits: [{ confirme_par_lui: true }], refuses_par_lui: [{ faux: second, vrai: 'Je la garde pour le matin.' }] })
  })

  it('fait réécrire les mots de Jarvis, et s’efface sans toucher aux réponses', () => {
    const ws = (a: About) => workspace({ settings: { ...defaultSettings, about: a } })
    expect(basisOf(ws(about), today)).not.toBe(basisOf(known(), today))
    const cleared = withoutPortrait(judged(about, second, false, today))
    expect([cleared.portrait, cleared.refused, cleared.path]).toEqual([undefined, undefined, undefined])
    expect(cleared.facts).toEqual(facts)
  })

  it('pose les questions de Claude d’abord, et garde leur texte avec la réponse', () => {
    const ws = (a: About) => ({ ...known(), settings: { ...defaultSettings, about: a } })
    const question = nextQuestion(ws(about), today)!
    expect(question).toMatchObject({ text: written.questions[0]!.text, own: true })
    const next = answered(about, question.id, 'je ferme le cahier', today, question.text)
    expect(next.facts.at(-1)).toMatchObject({ text: 'je ferme le cahier', question: question.text })
    expect(nextQuestion(ws(next), today)?.id).toBe('pourquoi')
    expect(buildDossier(ws(next), now, today).a_propos_de_lui.ce_qu_il_a_raconte.at(-1)).toMatchObject({ sujet: question.text })
  })

  it('demande comment une épreuve s’est passée, trois jours au plus', () => {
    const exam = deadline({ id: 'e'.repeat(36), title: 'DS de maths', date: '2026-12-21' })
    const ask = (day: string, a = known().settings.about!) => nextQuestion({ ...known({ ...a, days: [{ date: day, form: 'ca_va' }] }), deadlines: [exam] }, day)
    const question = ask(today)!
    expect(question.text).toContain('DS de maths')
    expect(question.id.length).toBeLessThanOrEqual(40)
    expect(ask('2026-12-25')?.id).not.toBe(question.id)
    expect(ask(today, answered(known().settings.about!, question.id, 'bof', today, question.text))?.id).not.toBe(question.id)
  })

  it('garde le portrait le plus récent quand deux appareils se rejoignent', () => {
    const older = withPortrait(known().settings.about!, { ...written, talk: 'Ancien réglage.' }, '2026-12-10')
    expect(mergeAbout(older, about).portrait!.date).toBe(today)
    expect(mergeAbout(about, older).portrait!.talk).toBe(written.talk)
    expect(mergeAbout(about, older).path!.map((p) => p.date)).toEqual(['2026-12-10', today])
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
    savePortraitState(emptyPortraitState)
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
    await tellJarvis(() => known().settings.about!)
  })
  afterEach(() => vi.unstubAllGlobals())
  const french = (more = {}) => ({
    traits: written.traits.map((t) => ({ theme: t.theme, texte: t.text, preuve: t.proof, confiance: t.trust })), evolution: written.evolution, comment_lui_parler: written.talk,
    questions: written.questions.map((q) => ({ texte: q.text, utilite: q.use })), ...more,
  })

  it('demande, laisse Claude écrire, refuse une confidence recopiée, puis range le portrait', async () => {
    const mcp = claude(env, (await signIn(env)).access_token)
    await syncPortrait(known(), now, today)
    expect(wakes).toBe(1)
    const asked = JSON.parse((await mcp.call('prochaine_question')).text) as { id: string; type: string }
    expect(asked.type).toBe('portrait')
    expect((await mcp.call('repondre', { id: asked.id, texte: 'Bonjour' })).isError).toBe(true)
    const copied = await mcp.call('ecrire_portrait', { id: asked.id, ...french({ comment_lui_parler: 'Lui rappeler cette école de vétérinaire.' }) })
    expect(copied).toMatchObject({ isError: true })
    expect(copied.text).toContain('comment_lui_parler')
    // Nommer la matière qui résiste n'est pas réciter.
    expect((await mcp.call('ecrire_portrait', { id: asked.id, ...french() })).isError).toBe(false)
    await syncPortrait(known(), now, today)
    const { portrait } = (await loadWorkspace()).settings.about!
    expect(portrait).toMatchObject({ date: today, talk: written.talk, traits: [{ text: first, confirmed: false }, { text: second }] })
    expect(loadPortraitState()).toMatchObject({ pending: null, askedOn: today })
    // Rien dans le chat, et rien de plus à demander ce jour-là.
    await receiveAnswers()
    await syncPortrait(await loadWorkspace(), now, today, true)
    expect([wakes, await relayDb.messages.count()]).toEqual([1, 0])
    // Il suit les sauvegardes.
    const backup = await readBackup(await createBackup({ includeDocuments: false }))
    await deleteAllData()
    await restoreBackup(backup, 'fusionner')
    expect((await loadWorkspace()).settings.about!.portrait).toEqual(portrait)
  })

  it('ne demande rien si l’étudiant a coupé l’apprentissage', async () => {
    savePrefs({ ...defaultPrefs, learn: false })
    await syncPortrait(known(), now, today)
    expect(wakes).toBe(0)
  })
})
