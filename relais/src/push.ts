/**
 * Notification Web Push : message chiffré pour un seul navigateur (RFC 8291, aes128gcm) et
 * signé par le relais (VAPID, RFC 8292). Apple et Google le transportent sans pouvoir le lire.
 */
import { HttpError, type Env } from './common'

/** Services de notification des navigateurs. Le relais n'écrit à aucune autre adresse. */
const PUSH_HOSTS = /^(?:[\w-]+\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[\w-]+\.notify\.windows\.com)$/
const RECORD_SIZE = 4096
/** Un message plus long serait refusé par le service de notification. */
export const MAX_PAYLOAD_BYTES = 3800
const TOKEN_SECONDS = 12 * 3600
/** Téléphone éteint : le message attend trois heures, puis il ne sert plus à rien. */
const KEEP_SECONDS = 3 * 3600

export interface Subscription {
  address: string
  p256dh: string
  auth: string
}

const utf8 = (text: string) => new TextEncoder().encode(text)
export const toBase64Url = (data: Uint8Array) => btoa(String.fromCharCode(...data)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
export const fromBase64Url = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
function join(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const result = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0))
  let offset = 0
  for (const part of parts) {
    result.set(part, offset)
    offset += part.length
  }
  return result
}

export function isPushAddress(address: string): boolean {
  try {
    const { protocol, hostname, port } = new URL(address)
    return protocol === 'https:' && port === '' && PUSH_HOSTS.test(hostname)
  } catch {
    return false
  }
}

interface PrivateJwk {
  kty: 'EC'
  crv: 'P-256'
  x: string
  y: string
  d: string
}
function vapidKey(env: Env): PrivateJwk {
  if (!env.VAPID_KEY) throw new HttpError(503, 'Les notifications ne sont pas encore activées sur ton relais.')
  return JSON.parse(env.VAPID_KEY) as PrivateJwk
}

/** Clé publique que le navigateur associe à ce relais : lui seul pourra lui écrire. */
export function publicKey(env: Env): string {
  const { x, y } = vapidKey(env)
  return toBase64Url(join(new Uint8Array([4]), fromBase64Url(x), fromBase64Url(y)))
}

async function authorization(address: string, env: Env): Promise<string> {
  const { kty, crv, x, y, d } = vapidKey(env)
  const key = await crypto.subtle.importKey('jwk', { kty, crv, x, y, d }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const part = (value: object) => toBase64Url(utf8(JSON.stringify(value)))
  // Contact exigé par le protocole : l'adresse publique de l'application, jamais une adresse personnelle.
  const claims = { aud: new URL(address).origin, exp: Math.floor(Date.now() / 1000) + TOKEN_SECONDS, sub: env.ORIGINS.split(',')[0] }
  const text = `${part({ typ: 'JWT', alg: 'ES256' })}.${part(claims)}`
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(text))
  return `vapid t=${text}.${toBase64Url(new Uint8Array(signature))}, k=${publicKey(env)}`
}

async function hkdf(secret: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, length: number): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8))
}

/** Clés et sel éphémères ; fournis seulement par les tests, pour vérifier l'exemple de la norme. */
export interface Ephemeral {
  keys: CryptoKeyPair
  salt: Uint8Array<ArrayBuffer>
}

export async function encrypt(text: string, { p256dh, auth }: Pick<Subscription, 'p256dh' | 'auth'>, given?: Ephemeral): Promise<Uint8Array<ArrayBuffer>> {
  const curve = { name: 'ECDH', namedCurve: 'P-256' }
  const keys = given?.keys ?? (await crypto.subtle.generateKey(curve, true, ['deriveBits']))
  const salt = given?.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const receiver = fromBase64Url(p256dh)
  const sender = new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey))
  const receiverKey = await crypto.subtle.importKey('raw', receiver, curve, false, [])
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: receiverKey }, keys.privateKey, 256))

  const secret = await hkdf(shared, fromBase64Url(auth), join(utf8('WebPush: info\0'), receiver, sender), 32)
  const contentKey = await hkdf(secret, salt, utf8('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(secret, salt, utf8('Content-Encoding: nonce\0'), 12)
  const key = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['encrypt'])
  // Un seul bloc : « 2 » marque la fin du message.
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, join(utf8(text), new Uint8Array([2]))))
  const size = new Uint8Array(4)
  new DataView(size.buffer).setUint32(0, RECORD_SIZE)
  return join(salt, size, new Uint8Array([sender.length]), sender, body)
}

/** « perdu » : l'appareil a retiré l'autorisation, son adresse n'existe plus. */
export type Delivery = 'envoye' | 'perdu' | 'echec'

export async function push(subscription: Subscription, message: { title: string; text: string }, env: Env): Promise<Delivery> {
  let { text } = message
  while (utf8(JSON.stringify({ ...message, text })).length > MAX_PAYLOAD_BYTES) text = text.slice(0, -50)
  try {
    const response = await fetch(subscription.address, {
      method: 'POST',
      headers: {
        Authorization: await authorization(subscription.address, env),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(KEEP_SECONDS),
        Urgency: 'high',
      },
      body: await encrypt(JSON.stringify({ ...message, text }), subscription),
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    })
    if (response.ok) return 'envoye'
    return response.status === 404 || response.status === 410 ? 'perdu' : 'echec'
  } catch (cause) {
    if (cause instanceof HttpError) throw cause
    return 'echec'
  }
}
