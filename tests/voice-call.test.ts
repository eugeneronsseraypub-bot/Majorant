/** Dictée et conversation à voix haute : son, silences, voix, limite gratuite, écoute du relais. Le micro lui-même ne se teste que sur un appareil. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ask, endConversation, nextQuestion, prepare } from '../relais/src/chat'
import type { Content, Env } from '../relais/src/common'
import worker from '../relais/src/index'
import { chooseVoice, say, sentences } from '../src/audio/speech'
import { createTurn, QUIET_MS, type TurnState } from '../src/audio/turn'
import { PIECE_SECONDS, resample, SAMPLE_RATE, splitSpeech, toBase64, toWav } from '../src/audio/wav'
import { MAX_AUDIO_LENGTH } from '../src/domain/relay'
import { transcribe } from '../src/relay/dictation-service'
import { connectRelay, disconnectRelay } from '../src/relay/relay-service'
import { claude, CODE, fakeEnv, RELAY, ROUTINE, signIn, SITE } from './fake-relay'

const tone = (seconds: number, level = 0.3) => Float32Array.from({ length: seconds * SAMPLE_RATE }, (_, i) => level * Math.sin(i / 5))
const join = (...parts: Float32Array[]) => Float32Array.from(parts.flatMap((p) => [...p]))

describe('son', () => {
  it('écrit un WAV lisible, à 16 kHz', () => {
    const wav = toWav(tone(1))
    const view = new DataView(wav.buffer)
    expect(toBase64(wav).startsWith('UklGR')).toBe(true)
    expect([view.getUint32(24, true), view.getUint16(22, true), view.getUint16(34, true), view.getUint32(40, true)]).toEqual([16_000, 1, 16, 32_000])
    expect(Buffer.from(toBase64(wav), 'base64').equals(Buffer.from(wav))).toBe(true)
  })
  it('ramène 48 kHz à 16 kHz sans changer la durée', () => {
    expect(resample(new Float32Array(48_000), 48_000)).toHaveLength(16_000)
    expect(resample(new Float32Array(44_100), 44_100).length).toBeCloseTo(16_000, -1)
  })
  it('coupe une longue dictée dans un silence, sans rien perdre', () => {
    const speech = join(tone(26), new Float32Array(SAMPLE_RATE), tone(20))
    const pieces = splitSpeech(speech)
    expect(pieces).toHaveLength(2)
    expect(pieces[0]!.length / SAMPLE_RATE).toBeGreaterThan(26)
    expect(pieces[0]!.length / SAMPLE_RATE).toBeLessThan(27)
    expect(pieces[0]!.length + pieces[1]!.length).toBe(speech.length)
    expect(toBase64(toWav(new Float32Array(PIECE_SECONDS * SAMPLE_RATE))).length).toBeLessThanOrEqual(MAX_AUDIO_LENGTH)
  })
})

describe('fin de phrase', () => {
  /** Rejoue des volumes, un toutes les 50 ms ; rend l'heure de la fin, ou null. */
  const play = (parts: [level: number, ms: number][]) => {
    const turn = createTurn()
    let [now, state]: [number, TurnState] = [0, 'attente']
    for (const [level, ms] of parts) {
      for (const end = now + ms; now < end; now += 50) {
        state = turn.feed(level * (0.8 + 0.4 * ((now / 50) % 2)), now)
        if (state === 'fin') return now
      }
    }
    return null
  }
  it('attend un vrai silence, pas une hésitation', () => {
    expect(play([[0.003, 1000], [0.08, 2000], [0.003, 1000], [0.08, 1500], [0.003, 5000]])).toBeGreaterThanOrEqual(5500 + QUIET_MS - 100)
    expect(play([[0.003, 1000], [0.08, 2000], [0.003, 1000], [0.08, 1500]])).toBeNull()
  })
  it('ignore un bruit bref et une pièce bruyante', () => {
    expect(play([[0.003, 1000], [0.2, 100], [0.003, 8000]])).toBeNull()
    expect(play([[0.02, 20_000]])).toBeNull()
    expect(play([[0.02, 4000], [0.15, 2000], [0.02, 5000]])).toBeLessThan(6000 + QUIET_MS + 300)
  })
})

describe('voix', () => {
  const voice = (name: string, lang = 'fr-FR', localService = true) => ({ name, lang, localService })
  it('choisit une voix française installée, jamais une voix en ligne', () => {
    expect(chooseVoice([voice('Google français', 'fr-FR', false), voice('Eddy'), voice('Thomas'), voice('Amélie', 'fr-CA'), voice('Samantha', 'en-US')])?.name).toBe('Thomas')
    expect(chooseVoice([voice('Thomas'), voice('Audrey (Enhanced)')])?.name).toBe('Audrey (Enhanced)')
    expect(chooseVoice([voice('Google français', 'fr-FR', false)])).toBeUndefined()
  })
  it('dit une phrase à la fois', () => {
    expect(sentences('Bien vu. Et la suite ?\n\nOn continue…')).toEqual(['Bien vu.', 'Et la suite ?', 'On continue…'])
    expect(sentences('mot '.repeat(120)).every((s) => s.length <= 220)).toBe(true)
  })

  /** Appareil simulé : `play` décide de ce qu'il signale pour chaque phrase. */
  const speak = (play: (speech: SpeechSynthesisUtterance) => void) => {
    const said: string[] = []
    const synth = { getVoices: () => [], cancel: () => undefined, speak: (u: SpeechSynthesisUtterance) => { said.push(u.text); play(u) } }
    vi.stubGlobal('window', { speechSynthesis: synth })
    vi.stubGlobal('speechSynthesis', synth)
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} })
    return said
  }
  const event = {} as SpeechSynthesisEvent
  it('enchaîne les phrases, et ne rend la parole qu’à la fin', async () => {
    const said = speak((u) => { setTimeout(() => u.onstart?.(event), 1); setTimeout(() => u.onend?.(event), 5) })
    const blocked = vi.fn()
    await new Promise<void>((done) => { say('Bien vu. Et la suite ?', done, blocked) })
    expect(said).toEqual(['Bien vu.', 'Et la suite ?'])
    expect(blocked).not.toHaveBeenCalled()
  })
  it('reconnaît un appareil muet au lieu de croire qu’il a parlé', async () => {
    const said = speak((u) => { setTimeout(() => u.onend?.(event), 1) })
    const ended = vi.fn()
    await new Promise<void>((done) => { say('Bien vu. Et la suite ?', ended, done) })
    expect([said, ended.mock.calls.length]).toEqual([['Bien vu.'], 0])
  })
  it('se tait dès qu’on l’interrompt', async () => {
    const said = speak((u) => { setTimeout(() => u.onstart?.(event), 1); setTimeout(() => u.onend?.(event), 5) })
    const ended = vi.fn()
    say('Bien vu. Et la suite ?', ended, ended)()
    await new Promise((r) => setTimeout(r, 30))
    expect([said, ended.mock.calls.length]).toEqual([['Bien vu.'], 0])
  })
})

let env: Env
let heard: { model: string; input: { audio: string; language?: string } }[]
let wakes: number

beforeEach(async () => {
  await disconnectRelay()
  heard = []
  wakes = 0
  env = { ...fakeEnv(), AI: { run: async (model, input) => {
    const { audio } = input as { audio: string }
    heard.push({ model, input: input as { audio: string } })
    // Le long morceau revient en dernier : l'ordre du texte ne doit pas en dépendre.
    const long = audio.length > MAX_AUDIO_LENGTH / 2
    if (long) await new Promise((r) => setTimeout(r, 60))
    return { text: long ? ' Début ' : ' fin. ' }
  } } }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === ROUTINE) {
      wakes++
      return new Response('{}')
    }
    const headers = new Headers(init?.headers)
    headers.set('Origin', SITE)
    return worker.fetch(new Request(url, { ...init, headers }), env)
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('dictée par le relais', () => {
  it('transcrit chaque morceau en français et ne garde que la durée', async () => {
    await expect(transcribe(tone(1))).rejects.toThrow('Aucun relais')
    await connectRelay(`${RELAY}#${CODE}`, 'iPhone')
    expect(await transcribe(tone(40))).toBe('Début fin.')
    expect(heard).toMatchObject([{ model: '@cf/openai/whisper-large-v3-turbo', input: { language: 'fr' } }, {}])
    const { results } = await env.DB.prepare('SELECT * FROM dictees').all<{ secondes: number }>()
    expect(results.map((r) => Object.keys(r))).toEqual([['cree_le', 'secondes'], ['cree_le', 'secondes']])
    expect(results.reduce((n, r) => n + r.secondes, 0)).toBeGreaterThanOrEqual(40)
  })
  it('s’arrête avant la limite gratuite, et le dit', async () => {
    await connectRelay(`${RELAY}#${CODE}`, 'iPhone')
    await env.DB.prepare('INSERT INTO dictees (cree_le, secondes) VALUES (?, ?)').bind(new Date().toISOString(), 7195).run()
    await expect(transcribe(tone(10))).rejects.toThrow('limite gratuite')
    expect(heard).toHaveLength(0)
  })
  it('refuse un autre fichier, une panne et une phrase inventée sur du silence', async () => {
    await connectRelay(`${RELAY}#${CODE}`, 'iPhone')
    env.AI = { run: async () => ({ text: 'Sous-titrage Société Radio-Canada' }) }
    expect(await transcribe(tone(1))).toBe('')
    env.AI = { run: async () => { throw new Error('panne') } }
    await expect(transcribe(tone(1))).rejects.toThrow('n’a pas marché')
    env.AI = undefined
    await expect(transcribe(tone(1))).rejects.toThrow('pas encore activée')
    const unsigned = await worker.fetch(new Request(`${RELAY}/dictee`, { method: 'POST', body: 'UklGR', headers: { Origin: SITE } }), env)
    expect(unsigned.status).toBe(401)
  })
})

describe('écoute pendant une conversation', () => {
  const textOf = async (content: Promise<Content>) => {
    const found = await content
    return typeof found === 'string' ? found : (found.text ?? '')
  }
  const clock = () => vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  const spoken = (id: string) => ask({ id: `00000000-0000-4000-8000-00000000000${id}`, thread: 'jarvis', subject: '', text: `phrase ${id}`, photos: 0, voice: true }, 'a1', env)
  beforeEach(async () => {
    await env.DB.prepare("INSERT INTO appareils (id, nom, cle, curseur, cree_le) VALUES ('a1', 'iPhone', '{}', 0, '2027')").bind().run()
  })
  it('sert les phrases suivantes sans réveiller Claude, puis s’arrête quand la fenêtre se ferme', async () => {
    clock()
    await spoken('1')
    expect(wakes).toBe(1)
    expect(await textOf(nextQuestion({ attendre: false }, env))).toContain('"voix":true')
    const waiting = textOf(nextQuestion({ attendre: true }, env))
    await vi.advanceTimersByTimeAsync(4000)
    await spoken('2')
    await vi.advanceTimersByTimeAsync(2000)
    expect(await waiting).toContain('phrase 2')
    expect(wakes).toBe(1)

    const last = textOf(nextQuestion({ attendre: true }, env))
    await vi.advanceTimersByTimeAsync(3000)
    await endConversation(env)
    await vi.advanceTimersByTimeAsync(2000)
    expect(await last).toContain('L’étudiant est parti')
    // Plus personne n'écoute : la phrase suivante réveille Claude.
    await spoken('3')
    expect(wakes).toBe(2)
  })
  it('réveille Claude dès les premières lettres : il attend la question, une seule session vient', async () => {
    clock()
    await Promise.all([prepare(env), prepare(env)])
    expect(wakes).toBe(1)
    await vi.advanceTimersByTimeAsync(5000)
    const waiting = textOf(nextQuestion({ attendre: false }, env))
    await vi.advanceTimersByTimeAsync(8000)
    await prepare(env)
    await spoken('1')
    await vi.advanceTimersByTimeAsync(1500)
    expect(await waiting).toContain('phrase 1')
    // Il rédige : commencer la question suivante n'ouvre pas une seconde session.
    await prepare(env)
    expect(wakes).toBe(1)
  })
  it('ne perd pas une question envoyée avant l’arrivée de Claude, et réveille si personne ne vient', async () => {
    clock()
    await prepare(env)
    await vi.advanceTimersByTimeAsync(2000)
    await spoken('1')
    expect(wakes).toBe(1)
    expect(await textOf(nextQuestion({ attendre: false }, env))).toContain('phrase 1')
    await endConversation(env)
    await prepare(env)
    await vi.advanceTimersByTimeAsync(16_000)
    await spoken('2')
    expect(wakes).toBeGreaterThan(1)
  })
  it('laisse repartir Claude si l’étudiant quitte la page sans rien envoyer', async () => {
    clock()
    await prepare(env)
    await vi.advanceTimersByTimeAsync(3000)
    await endConversation(env)
    expect(await textOf(nextQuestion({ attendre: false }, env))).toContain('Aucune question')
  })
  it('reste sous la limite gratuite de 50 requêtes par appel, même en écoutant jusqu’au bout', async () => {
    clock()
    let queries = 0
    const counted: Env = { ...env, DB: { ...env.DB, prepare: (sql) => { queries++; return env.DB.prepare(sql) } } }
    const { access_token } = await signIn(env)
    await env.DB.prepare("INSERT INTO photos (question, numero, appareil, contenu, cree_le) VALUES ('00000000-0000-4000-8000-000000000001', 1, 'a1', '/9j/', '2027')").bind().run()
    await prepare(env)
    // Le pire : attendre jusqu'au bout, puis joindre la photo et le dossier. Connexion comprise.
    const waiting = claude(counted, access_token).call('prochaine_question')
    // Le jeton se vérifie en temps réel : laisser l'écoute commencer avant d'avancer l'horloge.
    while (queries < 5) await new Promise((resolve) => setImmediate(resolve))
    await vi.advanceTimersByTimeAsync(24_500)
    await ask({ id: '00000000-0000-4000-8000-000000000001', thread: 'jarvis', subject: '', text: 'phrase 1', photos: 1 }, 'a1', env)
    await vi.advanceTimersByTimeAsync(3000)
    expect(await waiting).toMatchObject({ text: expect.stringContaining('dossier_lu') as string, images: ['/9j/'] })
    expect(queries).toBeGreaterThan(30)
    expect(queries).toBeLessThanOrEqual(45)
  })
  it('rend la main au bout de 25 secondes, et oublie une écoute perdue', async () => {
    clock()
    const waiting = textOf(nextQuestion({ attendre: true }, env))
    await vi.advanceTimersByTimeAsync(27_000)
    expect(await waiting).toContain('Rien encore')
    await spoken('1')
    expect(wakes).toBe(1)
    // Session disparue sans prévenir : son écoute expire seule.
    void nextQuestion({ attendre: true }, env)
    await vi.advanceTimersByTimeAsync(100)
    vi.clearAllTimers()
    await vi.advanceTimersByTimeAsync(7000)
    await spoken('2')
    expect(wakes).toBe(2)
  })
})
