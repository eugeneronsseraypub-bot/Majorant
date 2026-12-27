/** Chat et connexion du connecteur : de la question de l'étudiant à la réponse de Claude, avec le vrai code du relais. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Env } from '../relais/src/common'
import { saveDossier } from '../relais/src/dossier'
import worker from '../relais/src/index'
import { relayDb } from '../src/data/relay-db'
import { clearChat, deliver, exerciseSubject, LATE_AFTER_MS, needsRetry, nudge, receiveAnswers, sendQuestion } from '../src/relay/chat-service'
import { announce, attend } from '../src/relay/presence'
import { connectRelay, disconnectRelay } from '../src/relay/relay-service'
import { authorizationCode, authorizeParams, CALLBACK, claude, CODE, fakeEnv, post, RELAY, ROUTINE, signIn, SITE, tokenRequest, VERIFIER, type Tokens } from './fake-relay'

const PHOTO = '/9j/4AAQSkZJRg=='
const question = (more: Partial<Parameters<typeof sendQuestion>[0]> = {}) => sendQuestion({ text: 'Pourquoi cette suite converge ?', subject: null, photos: [], ...more })

let env: Env
let online: boolean
let wakes: { headers: Headers; body: string }[]
let wakeStatus: number

beforeEach(async () => {
  await disconnectRelay()
  await clearChat()
  online = true
  wakes = []
  wakeStatus = 200
  env = fakeEnv()
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === ROUTINE) {
      wakes.push({ headers: new Headers(init?.headers), body: String(init?.body) })
      return new Response('{}', { status: wakeStatus })
    }
    if (!online) throw new TypeError('réseau coupé')
    const headers = new Headers(init?.headers)
    headers.set('Origin', SITE)
    return worker.fetch(new Request(url, { ...init, headers }), env)
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const later = (ms: number) => vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + ms })
const connect = (name = 'iPhone') => connectRelay(`${RELAY}#${CODE}`, name)
const agent = async () => claude(env, (await signIn(env)).access_token)
const messages = () => relayDb.messages.orderBy('createdAt').toArray()
const next = async (c: Awaited<ReturnType<typeof agent>>) => JSON.parse((await c.call('prochaine_question')).text) as { id: string; sujet: string | null; question: string; photos_a_lire: number; echanges_precedents: { question: string; reponse: string }[] }
const count = async (table: string) => (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n

describe('chat', () => {
  it('transmet la question et la photo, affiche la réponse et efface la photo du relais', async () => {
    await connect()
    await question({ photos: [PHOTO, PHOTO], subject: exerciseSubject({ title: 'TD 8, ex. 3', statement: 'Étudier uₙ.', solution: '' }) })
    expect((await messages())[0]).toMatchObject({ status: 'attente', error: '' })
    const c = await agent()
    // Les photos arrivent avec la question : Claude n'a pas à les demander une par une.
    const taken = await c.call('prochaine_question')
    expect(taken.images).toEqual([PHOTO, PHOTO])
    const asked = JSON.parse(taken.text) as { id: string }
    expect(asked).toMatchObject({ question: 'Pourquoi cette suite converge ?', photos_jointes: 2, sujet: 'Exercice : TD 8, ex. 3\n\nÉnoncé :\nÉtudier uₙ.' })
    expect((await c.call('lire_photo', { id: asked.id, numero: 2 })).image).toBe(PHOTO)
    await c.call('repondre', { id: asked.id, texte: 'Elle est croissante et majorée.' })
    expect(await count('photos')).toBe(0)
    expect((await c.call('lire_photo', { id: asked.id, numero: 1 })).isError).toBe(true)

    await Promise.all([receiveAnswers(), receiveAnswers()])
    expect(await messages()).toMatchObject([{ author: 'moi', status: 'repondu' }, { author: 'claude', text: 'Elle est croissante et majorée.', unread: true }])
  })
  it('réveille Claude sans lui transmettre la question dans l’appel', async () => {
    await connect()
    await question()
    expect(wakes).toHaveLength(1)
    expect(wakes[0]!.body).toBe('{}')
    expect(wakes[0]!.headers.get('Authorization')).toBe('Bearer jeton-de-reveil')
  })
  it('donne les échanges précédents, pour pouvoir contester une correction', async () => {
    await connect()
    const c = await agent()
    await question({ text: 'Première' })
    await c.call('repondre', { id: (await next(c)).id, texte: 'Faux, ligne 2.' })
    later(1000)
    await question({ text: 'Je ne suis pas d’accord.' })
    expect((await next(c)).echanges_precedents).toMatchObject([{ question: 'Première', reponse: 'Faux, ligne 2.' }])
  })
  it('ne donne pas deux fois la même question, sauf si la session qui l’avait prise s’est perdue', async () => {
    await connect()
    await question()
    const c = await agent()
    const { id } = await next(c)
    expect((await c.call('prochaine_question')).text).toContain('Aucune question')
    later(LATE_AFTER_MS)
    expect((await next(c)).id).toBe(id)
    expect((await c.call('repondre', { id, texte: 'Une' })).text).toContain('envoyée')
    expect((await c.call('repondre', { id, texte: 'Deux' })).text).toContain('déjà une réponse')
    expect((await c.call('repondre', { id: 'inconnue', texte: 'x' })).isError).toBe(true)
  })
  it('garde la question sans réseau, puis la renvoie sans la doubler ni redéposer les photos', async () => {
    await connect()
    online = false
    await question({ photos: [PHOTO] })
    const [failed] = await messages()
    expect(failed).toMatchObject({ status: 'echec', error: 'Relais injoignable. Vérifie ta connexion.' })
    online = true
    await deliver(failed!.id)
    expect((await messages())[0]!.status).toBe('attente')
    const c = await agent()
    await c.call('repondre', { id: (await next(c)).id, texte: 'Oui.' })
    // La réponse n'est pas encore arrivée sur l'appareil, et l'étudiant relance.
    await deliver(failed!.id)
    expect([await count('questions'), await count('photos'), wakes.length]).toEqual([1, 0, 1])
    await receiveAnswers()
    expect((await messages()).map((m) => m.status)).toEqual(['repondu', null])
  })
  it('dit clairement pourquoi Claude ne répond pas', async () => {
    await connect()
    for (const [status, text] of [[429, 'limite de ton abonnement'], [401, 'jeton du relais'], [500, 'n’a pas pu être réveillé']] as const) {
      wakeStatus = status
      await question()
      expect((await messages()).at(-1)).toMatchObject({ status: 'echec', error: expect.stringContaining(text) as string })
      later(1000)
    }
    delete env.ROUTINE_TOKEN
    await question()
    expect((await messages()).at(-1)!.error).toContain('pas encore activé')
  })
  it('ne limite pas le nombre de questions', async () => {
    await connect()
    for (let i = 0; i < 40; i++) await question()
    expect(wakes).toHaveLength(40)
    expect((await messages()).every((m) => m.status === 'attente')).toBe(true)
  })
  it('relance Claude sans renvoyer les photos quand il n’est jamais arrivé, et seulement dans ce cas', async () => {
    await connect()
    await question({ photos: [PHOTO] })
    await nudge()
    expect([wakes.length, await count('questions'), await count('photos')]).toEqual([2, 1, 1])
    await next(await agent())
    await nudge()
    expect(wakes).toHaveLength(2)
  })
  it('prévient Claude dès les premières lettres, une seule fois, sans rien transmettre de ce qui est écrit', async () => {
    await connect()
    announce()
    announce()
    await vi.waitFor(() => expect(wakes).toHaveLength(1))
    expect(wakes[0]!.body).toBe('{}')
    await question()
    // Il arrive : la question ne le réveille pas une seconde fois.
    expect(wakes).toHaveLength(1)
    // Passer d'un sujet à l'autre referme la saisie puis la rouvre : ce n'est pas partir.
    const listening = () => env.DB.prepare('SELECT finie_le, annonce_le FROM ecoute').first()
    attend()()
    const close = attend()
    await new Promise((resolve) => setTimeout(resolve, 1700))
    expect(await listening()).toMatchObject({ finie_le: null, annonce_le: expect.any(String) as string })
    close()
    await vi.waitFor(async () => expect(await listening()).toMatchObject({ finie_le: expect.any(String) as string, annonce_le: null }), { timeout: 3000 })
  }, 8000)
  it('joint le dossier à la première question posée à Jarvis, pas aux discussions de travail', async () => {
    await connect()
    await saveDossier(JSON.stringify({ accueil: [{ quoi: 'TD 4' }] }), (await relayDb.link.get('app'))!.deviceId, env)
    const c = await agent()
    await question()
    expect(await next(c)).not.toHaveProperty('dossier_lu')
    await question({ thread: { id: 'jarvis', title: 'Jarvis', context: '' } })
    expect(JSON.stringify((await next(c) as unknown as { dossier_lu: object }).dossier_lu)).toContain('TD 4')
  })
  it('accepte dix photos, pas onze', async () => {
    await connect()
    await question({ photos: Array.from({ length: 11 }, () => PHOTO) })
    expect((await messages()).at(-1)!.status).toBe('echec')
    later(1000)
    await clearChat()
    await env.DB.prepare('DELETE FROM photos').run()
    await question({ photos: Array.from({ length: 10 }, () => PHOTO) })
    const c = await agent()
    const asked = await next(c)
    expect(asked.photos_a_lire).toBe(10)
    expect((await c.call('lire_photo', { id: asked.id, numero: 10 })).image).toBe(PHOTO)
  })
  it('refuse une photo détournée, trop lourde ou qui n’en est pas une', async () => {
    await connect()
    for (const bad of ['PHN2Zz4=', '/9j/' + 'A'.repeat(1_400_000)]) {
      await question({ photos: [bad] })
      expect((await messages()).at(-1)!.status).toBe('echec')
      later(1000)
    }
    // Contenu modifié en route : la signature ne correspond plus.
    const through = globalThis.fetch
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => through(url, url.includes('/photos/') ? { ...init, body: '/9j/AUTRE' } : init))
    await question({ photos: [PHOTO] })
    expect((await messages()).at(-1)!.error).toBe('Appareil non reconnu.')
    expect(await count('photos')).toBe(0)
  })
  it('n’envoie la réponse qu’à l’appareil qui a posé la question', async () => {
    await connect('iPhone')
    await question()
    const c = await agent()
    await c.call('repondre', { id: (await next(c)).id, texte: 'Oui.' })
    const phone = (await relayDb.link.get('app'))!
    await connect('Ordinateur')
    await receiveAnswers()
    expect(await messages()).toHaveLength(1)
    await relayDb.link.put(phone)
    await receiveAnswers()
    expect(await messages()).toHaveLength(2)
  })
  it('fait le ménage : photos au bout d’un jour, textes au bout de trente', async () => {
    await connect()
    await question({ photos: [PHOTO] })
    later(25 * 3_600_000)
    await worker.scheduled({ cron: '17 3 * * *' }, env)
    expect([await count('photos'), await count('questions'), await count('reveils')]).toEqual([0, 1, 0])
    later(31 * 24 * 3_600_000)
    await worker.scheduled({ cron: '17 3 * * *' }, env)
    expect(await count('questions')).toBe(0)
  })
  it('propose de relancer après un échec, un envoi interrompu ou une longue attente', async () => {
    await connect()
    await question()
    const [message] = await messages()
    const at = (ms: number) => new Date(Date.parse(message!.sentAt!) + ms)
    expect(needsRetry(message!, at(60_000))).toBe(false)
    expect(needsRetry(message!, at(LATE_AFTER_MS + 1))).toBe(true)
    expect(needsRetry({ ...message!, status: 'envoi' }, at(100_000))).toBe(true)
    expect(needsRetry({ ...message!, status: 'repondu' }, at(LATE_AFTER_MS + 1))).toBe(false)
  })
})

describe('connexion du connecteur', () => {
  const list = async (token: string) => (await claude(env, token).rpc('tools/list')).status
  const exchange = async (code: string, more: Record<string, string> = {}) => tokenRequest(env, { grant_type: 'authorization_code', code, code_verifier: VERIFIER, redirect_uri: CALLBACK, ...more })

  it('indique à Claude où se connecter, puis ouvre l’accès avec le bon code', async () => {
    const refused = await post(env, '/mcp', '{}')
    expect(refused.status).toBe(401)
    const metadata = /resource_metadata="([^"]+)"/.exec(refused.headers.get('WWW-Authenticate')!)![1]!
    const resource = (await (await worker.fetch(new Request(metadata), env)).json()) as { resource: string; authorization_servers: string[] }
    expect(resource).toMatchObject({ resource: `${RELAY}/mcp`, authorization_servers: [RELAY] })
    expect(await (await worker.fetch(new Request(`${RELAY}/.well-known/oauth-authorization-server`), env)).json()).toMatchObject({ issuer: RELAY, code_challenge_methods_supported: ['S256'] })
    const form = await worker.fetch(new Request(`${RELAY}/oauth/authorize?${authorizeParams({ state: '"><script>' })}`), env)
    expect(await form.text()).not.toContain('<script>')
    expect(await list((await signIn(env)).access_token)).toBe(200)
  })
  it('refuse un mauvais code de connexion et toute autre adresse de retour', async () => {
    const wrong = await post(env, '/oauth/authorize', authorizeParams({ code: 'mauvais' }))
    expect([wrong.status, wrong.headers.get('Location')]).toEqual([403, null])
    for (const more of <Record<string, string>[]>[{ redirect_uri: 'https://voleur.test/' }, { code_challenge_method: 'plain' }, { client_id: 'autre' }]) {
      expect((await post(env, '/oauth/authorize', authorizeParams({ code: CODE, ...more }))).status).toBe(400)
    }
    expect((await post(env, '/oauth/register', JSON.stringify({ redirect_uris: ['https://voleur.test/'] }))).status).toBe(400)
    expect((await post(env, '/oauth/register', JSON.stringify({ redirect_uris: [CALLBACK] }))).status).toBe(201)
  })
  it('n’accepte un code qu’une fois, avec sa preuve et pendant cinq minutes', async () => {
    const code = await authorizationCode(env)
    expect((await exchange(code)).status).toBe(200)
    expect((await exchange(code)).status).toBe(400)
    expect((await exchange(await authorizationCode(env), { code_verifier: 'x'.repeat(50) })).status).toBe(400)
    const old = await authorizationCode(env)
    later(6 * 60_000)
    expect((await exchange(old)).status).toBe(400)
  })
  it('renouvelle l’accès, et n’accepte ni jeton expiré ni jeton d’un autre type', async () => {
    const first = await signIn(env)
    expect([await list('faux'), await list(first.refresh_token)]).toEqual([401, 401])
    later(61 * 60_000)
    expect(await list(first.access_token)).toBe(401)
    const refresh = (token: string) => tokenRequest(env, { grant_type: 'refresh_token', refresh_token: token })
    expect((await refresh(first.access_token)).status).toBe(400)
    const second = (await (await refresh(first.refresh_token)).json()) as Tokens
    expect(await list(second.access_token)).toBe(200)
    later(11 * 60_000)
    expect((await refresh(first.refresh_token)).status).toBe(400)
    expect((await refresh(second.refresh_token)).status).toBe(200)
  })
  it('reste fermé si aucun code n’est réglé, et n’ouvre plus l’ancienne adresse secrète', async () => {
    env.PAIRING_CODE = ''
    expect((await post(env, '/oauth/authorize', authorizeParams({ code: '' }))).status).toBe(403)
    expect((await post(env, `/mcp/${'s'.repeat(40)}`, '{}')).status).toBe(404)
  })
})
