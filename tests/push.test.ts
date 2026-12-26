/** Notification du soir : chiffrement vérifié avec l'exemple de la norme, puis tout le trajet jusqu'au navigateur. */
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Env } from '../relais/src/common'
import worker from '../relais/src/index'
import { nudgeTitle } from '../src/planning/cheer'
import { encrypt, fromBase64Url, isPushAddress, toBase64Url } from '../relais/src/push'
import { parisTime } from '../relais/src/reminders'
import { relayDb } from '../src/data/relay-db'
import { connectRelay, disconnectRelay } from '../src/relay/relay-service'
import { changeCoach, changeReminderTime, disableReminder, disconnectDevice, enableReminder, syncReminder, testReminder } from '../src/relay/reminder-service'
import { attempt, chapter, exercise, skill, workspace } from './factories'
import { CODE, fakeEnv, RELAY, SITE } from './fake-relay'

const ADDRESS = 'https://web.push.apple.com/abc-123'
const EVENING = '*/5 * * * *'

/** Côté iPhone : clés du navigateur, et déchiffrement écrit indépendamment du relais. */
function browser() {
  const ecdh = createECDH('prime256v1')
  ecdh.generateKeys()
  const auth = randomBytes(16)
  return {
    keys: { p256dh: ecdh.getPublicKey('base64url'), auth: auth.toString('base64url') },
    decrypt(data: Uint8Array): string {
      const body = Buffer.from(data)
      const salt = body.subarray(0, 16)
      const size = body[20]!
      const sender = body.subarray(21, 21 + size)
      const content = body.subarray(21 + size)
      const secret = Buffer.from(hkdfSync('sha256', ecdh.computeSecret(sender), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), sender]), 32))
      const key = Buffer.from(hkdfSync('sha256', secret, salt, 'Content-Encoding: aes128gcm\0', 16))
      const nonce = Buffer.from(hkdfSync('sha256', secret, salt, 'Content-Encoding: nonce\0', 12))
      const decipher = createDecipheriv('aes-128-gcm', key, nonce)
      decipher.setAuthTag(content.subarray(-16))
      const plain = Buffer.concat([decipher.update(content.subarray(0, -16)), decipher.final()])
      expect(plain.at(-1)).toBe(2)
      return plain.subarray(0, -1).toString('utf8')
    },
  }
}

describe('chiffrement des notifications', () => {
  it('donne exactement le résultat publié dans la norme (RFC 8291, annexe A)', async () => {
    const curve = { name: 'ECDH', namedCurve: 'P-256' }
    const pub = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'
    const raw = fromBase64Url(pub)
    const jwk = { kty: 'EC', crv: 'P-256', x: toBase64Url(raw.slice(1, 33)), y: toBase64Url(raw.slice(33)), d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' }
    const keys = {
      publicKey: await crypto.subtle.importKey('raw', raw, curve, true, []),
      privateKey: await crypto.subtle.importKey('jwk', jwk, curve, true, ['deriveBits']),
    }
    const receiver = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }
    const result = await encrypt('When I grow up, I want to be a watermelon', receiver, { keys, salt: fromBase64Url('DGv6ra1nlYgDCS1FRnbzlw') })
    expect(toBase64Url(result)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    )
  })
  it('n’écrit qu’aux services de notification des navigateurs', () => {
    expect([ADDRESS, 'https://fcm.googleapis.com/fcm/send/x', 'https://wns2-par02p.notify.windows.com/w/?token=x', 'https://updates.push.services.mozilla.com/wpush/v2/x'].every(isPushAddress)).toBe(true)
    expect(['http://web.push.apple.com/x', 'https://push.apple.com.exemple.fr/x', 'https://exemple.fr/web.push.apple.com', 'https://web.push.apple.com:8443/x', 'https://127.0.0.1/x', 'x'].some(isPushAddress)).toBe(false)
  })
  it('suit l’heure de Paris, été comme hiver', () => {
    expect(parisTime(new Date('2027-01-05T17:30:00Z'))).toEqual({ day: '2027-01-05', minutes: 18 * 60 + 30 })
    expect(parisTime(new Date('2027-07-05T22:30:00Z'))).toEqual({ day: '2027-07-06', minutes: 30 })
  })
})

describe('notification du soir', () => {
  let env: Env
  let phone: ReturnType<typeof browser>
  let received: { headers: Headers; body: Uint8Array }[]
  let pushStatus: number
  let uploads: number
  let subscription: { toJSON: () => object; unsubscribe: () => Promise<boolean> } | null

  const ws = workspace({
    chapters: [chapter({ id: 'c', title: 'Suites', status: 'en_cours' })],
    skills: [skill({ id: 'k', label: 'Étudier une suite récurrente' })],
    exercises: [exercise({ id: 'x', title: 'TD 3, exercice 2', targetMinutes: 20 })],
  })
  /** Réglé en heure locale : le programme de l'appareil et le relais doivent tomber le même soir. */
  const at = (time: string) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(`2027-01-05T${time}:00+01:00`) })
  const tick = (cron = EVENING) => worker.scheduled({ cron }, env)
  const messages = () => received.map((r) => JSON.parse(phone.decrypt(r.body)) as { title: string; text: string })
  const rows = async () => (await env.DB.prepare('SELECT * FROM rappels').all<{ heure: string }>()).results

  beforeEach(async () => {
    env = fakeEnv()
    phone = browser()
    received = []
    pushStatus = 201
    uploads = 0
    subscription = null
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.startsWith('https://web.push.apple.com/')) {
        received.push({ headers: new Headers(init?.headers), body: init?.body as Uint8Array })
        return new Response(null, { status: pushStatus })
      }
      if (url.endsWith('/rappels') && init?.method === 'POST') uploads++
      const headers = new Headers(init?.headers)
      headers.set('Origin', SITE)
      return worker.fetch(new Request(url, { ...init, headers }), env)
    })
    const pushManager = {
      getSubscription: async () => subscription,
      subscribe: async ({ applicationServerKey }: { applicationServerKey: Uint8Array }) => {
        expect(applicationServerKey).toHaveLength(65)
        subscription = {
          toJSON: () => ({ endpoint: ADDRESS, keys: phone.keys }),
          unsubscribe: async () => {
            subscription = null
            return true
          },
        }
        return subscription
      },
    }
    vi.stubGlobal('navigator', { userAgent: 'iPhone', serviceWorker: { getRegistration: async () => ({ active: {}, pushManager }) } })
    vi.stubGlobal('Notification', { permission: 'granted', requestPermission: async () => 'granted' })
    await disconnectRelay()
    at('12:00')
    await connectRelay(`${RELAY}#${CODE}`, 'iPhone')
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('arrive à l’heure choisie, une seule fois, avec le programme du soir', async () => {
    await enableReminder(ws, '18:30')
    at('18:25')
    await tick()
    expect(received).toHaveLength(0)
    at('18:30')
    await Promise.all([tick(), tick()])
    at('18:35')
    await tick()
    expect(messages()).toEqual([{ title: '📚 Ce soir : 20 min de travail', text: expect.stringMatching(/^• TD 3, exercice 2 \(20 min\)\n[^]+$/) as string, slot: 'seance', said: expect.any(String) as string }])
  })
  it('est signée pour le service de notification, sans adresse personnelle', async () => {
    await enableReminder(ws, '18:30')
    await testReminder()
    const { headers } = received[0]!
    expect(Object.fromEntries(headers)).toMatchObject({ 'content-encoding': 'aes128gcm', ttl: '10800', urgency: 'high' })
    const [, token, key] = /^vapid t=([\w.-]+), k=([\w-]+)$/.exec(headers.get('Authorization')!)!
    const [head, claims, signature] = token!.split('.')
    const { x, y } = JSON.parse(env.VAPID_KEY!) as { x: string; y: string }
    const publicKey = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x, y }, format: 'jwk' })
    expect(verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature!, 'base64url'))).toBe(true)
    expect(JSON.parse(Buffer.from(claims!, 'base64url').toString())).toEqual({ aud: 'https://web.push.apple.com', exp: expect.any(Number) as number, sub: SITE })
    expect(Buffer.from(key!, 'base64url')).toHaveLength(65)
  })
  it('suit les progrès : programme refait après le travail, rien si tout est fait', async () => {
    await enableReminder(ws, '18:30')
    await syncReminder(ws)
    expect(uploads).toBe(1)
    await syncReminder({ ...ws, chapters: [] })
    expect(uploads).toBe(2)
    at('18:30')
    await tick()
    expect(received).toHaveLength(0)
  })
  it('envoie les messages de Jarvis à leur heure : relance si rien n’est noté, puis bilan', async () => {
    await enableReminder(ws, '18:30')
    at('18:30')
    await tick()
    at('18:40')
    await Promise.all([tick(), tick()])
    for (const time of ['18:45', '18:55', '19:15', '19:20', '22:30']) {
      at(time)
      await tick()
    }
    expect(messages().map((m) => m.title)).toEqual(['📚 Ce soir : 20 min de travail', nudgeTitle('2027-01-05'), nudgeTitle('2027-01-05', 1), nudgeTitle('2027-01-05', 2), '🌙 Fin de journée'])
    expect(messages()[1]!.text).toContain('Note-le dans Majorant')
  })
  it('ne relance pas quand un essai est noté, et chaque message se coupe', async () => {
    await enableReminder(ws, '18:30')
    await syncReminder({ ...ws, attempts: [attempt({ chapterId: 'c', targetType: 'exercice', targetId: 'x', skillIds: ['k'], date: '2027-01-05', result: 'reussi', autonomy: 'seul' })] })
    at('19:00')
    await tick()
    expect(received).toHaveLength(0)
    at('22:30')
    await tick()
    expect(messages()[0]).toMatchObject({ title: '🌙 Pas encore assez', text: expect.stringContaining('Aujourd’hui : 1 exercice réussi sans aide (« Exercice »)') as string })
    await changeCoach(ws, { morning: null, nudge: false, visits: false, review: null })
    const sent = JSON.parse((await relayDb.link.get('app'))!.reminder!.sent) as { messages: { time?: string }[] }
    expect(sent.messages.filter((m) => m.time)).toEqual([])
    expect((await relayDb.link.get('app'))!.reminder!.coach).toEqual({ morning: null, nudge: false, visits: false, review: null })
  })
  it('retente après une panne, mais pas toute la nuit', async () => {
    await enableReminder(ws, '18:30')
    pushStatus = 500
    at('18:30')
    await tick()
    pushStatus = 201
    at('18:35')
    await tick()
    expect(received).toHaveLength(2)
    env = fakeEnv()
    await connectRelay(`${RELAY}#${CODE}`, 'iPhone')
    at('17:00')
    await enableReminder(ws, '18:30')
    at('21:00')
    await tick()
    expect(received).toHaveLength(2)
  })
  it('oublie un appareil qui a retiré l’autorisation', async () => {
    await enableReminder(ws, '18:30')
    pushStatus = 410
    await expect(testReminder()).rejects.toThrow('n’accepte plus')
    expect(await rows()).toEqual([])
  })
  it('demande d’ouvrir l’application quand le programme a plus d’une semaine', async () => {
    await enableReminder(ws, '18:30')
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-20T18:30:00+01:00') })
    await tick()
    expect(messages()[0]!.text).toContain('Ouvre Majorant')
  })
  it('change d’heure, puis s’arrête vraiment', async () => {
    await enableReminder(ws, '18:30')
    await changeReminderTime(ws, '20:00')
    expect(await rows()).toMatchObject([{ heure: '20:00' }])
    await disableReminder()
    expect([await rows(), subscription, (await relayDb.link.get('app'))?.reminder]).toEqual([[], null, undefined])
    await enableReminder(ws, '19:00')
    await disconnectDevice()
    expect([await rows(), subscription, await relayDb.link.count()]).toEqual([[], null, 0])
  })
  it('explique un refus, et ne demande rien à un relais sans clé', async () => {
    vi.stubGlobal('Notification', { permission: 'denied', requestPermission: async () => 'denied' })
    await expect(enableReminder(ws, '18:30')).rejects.toThrow('Notifications refusées')
    vi.stubGlobal('Notification', { permission: 'granted', requestPermission: async () => 'granted' })
    delete env.VAPID_KEY
    await expect(enableReminder(ws, '18:30')).rejects.toThrow('pas encore activées')
    await tick()
  })
  it('refuse une adresse étrangère et un appareil inconnu', async () => {
    subscription = { toJSON: () => ({ endpoint: 'https://exemple.fr/x', keys: phone.keys }), unsubscribe: async () => true }
    await expect(enableReminder(ws, '18:30')).rejects.toThrow('invalide')
    const response = await worker.fetch(new Request(`${RELAY}/rappels/essai`, { method: 'POST', body: '{}' }), env)
    expect(response.status).toBe(401)
  })
})
