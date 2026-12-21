/** Connexion au relais et réception des actions de Claude. Sans relais, rien n'est jamais appelé. */
import { db } from '../data/db'
import { relayDb, type RelayLink } from '../data/relay-db'
import { relayActionSchema, signedText, type RelayAction } from '../domain/relay'
import type { Task } from '../domain/schema'

export class RelayError extends Error {}

const TIMEOUT_MS = 20_000

async function call(url: string, init?: RequestInit): Promise<Record<string, unknown>> {
  let response: Response
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch (cause) {
    throw new RelayError('Relais injoignable. Vérifie ta connexion.', { cause })
  }
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) throw new RelayError(typeof body.erreur === 'string' ? body.erreur : 'Le relais ne répond pas correctement.')
  return body
}

const toHex = (data: ArrayBuffer) => Array.from(new Uint8Array(data), (b) => b.toString(16).padStart(2, '0')).join('')

/** Requête signée par cet appareil, contenu compris. */
export async function signedCall(link: RelayLink, method: 'GET' | 'POST', path: string, body = ''): Promise<Record<string, unknown>> {
  const encode = (text: string) => new TextEncoder().encode(text)
  const timestamp = new Date().toISOString()
  const text = signedText(method, path, timestamp, body && toHex(await crypto.subtle.digest('SHA-256', encode(body))))
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, link.privateKey, encode(text))
  return call(link.url + path, {
    method,
    headers: { 'x-appareil': link.deviceId, 'x-date': timestamp, 'x-signature': toHex(signature), ...(body && { 'content-type': 'text/plain' }) },
    ...(body && { body }),
  })
}

/** Le code de connexion réunit l'adresse du relais et le code secret : `https://adresse#code`. */
function parseConnectionCode(text: string): { url: string; code: string } {
  try {
    const parsed = new URL(text.trim())
    const local = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'
    const code = parsed.hash.slice(1)
    if ((parsed.protocol === 'https:' || (local && parsed.protocol === 'http:')) && code) return { url: parsed.origin, code }
  } catch {
    // Traité comme un code incomplet.
  }
  throw new RelayError('Code incomplet : copie-le en entier, depuis « https:// ».')
}

export async function connectRelay(connectionCode: string, deviceName: string): Promise<void> {
  const { url, code } = parseConnectionCode(connectionCode)
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
  const { kty, crv, x, y } = await crypto.subtle.exportKey('jwk', keys.publicKey)
  const { appareil } = await call(`${url}/appairage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code, nom: deviceName, cle: { kty, crv, x, y } }),
  })
  if (typeof appareil !== 'string') throw new RelayError('Le relais ne répond pas correctement.')
  await relayDb.link.put({ id: 'app', url, deviceId: appareil, privateKey: keys.privateKey, cursor: 0, answerCursor: 0, lastSyncAt: null, unseen: [] })
}

/** Oublie le relais sur cet appareil. Les tâches et la conversation déjà reçues restent. */
export const disconnectRelay = () => relayDb.link.clear()

export const markRelaySeen = () => relayDb.link.toCollection().modify({ unseen: [] })

/** Des appels simultanés partagent la même exécution. */
export function shared(action: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | null = null
  return () =>
    (running ??= action().finally(() => {
      running = null
    }))
}

/** Met à jour le lien, sauf si l'appareil a été déconnecté ou reconnecté entre-temps. */
export async function updateLink(link: RelayLink, change: (current: RelayLink) => Partial<RelayLink>): Promise<void> {
  await relayDb.transaction('rw', relayDb.link, async () => {
    const current = await relayDb.link.get('app')
    if (current?.deviceId === link.deviceId) await relayDb.link.put({ ...current, ...change(current) })
  })
}

/** Reçoit les tâches que Claude a créées. */
export const syncRelay = shared(async () => {
  for (;;) {
    const link = await relayDb.link.get('app')
    if (!link) return
    const { actions } = await signedCall(link, 'GET', `/actions?apres=${link.cursor}`)
    const received = relayActionSchema.array().safeParse(actions)
    // Rien n'est appliqué à moitié : la position ne bouge pas et l'envoi sera redemandé.
    if (!received.success) throw new RelayError('Le relais a envoyé des données que cette version ne comprend pas. Mets Majorant à jour.')
    const added = await applyActions(received.data)
    const last = received.data.at(-1)
    await updateLink(link, (current) => ({ cursor: last?.seq ?? current.cursor, lastSyncAt: new Date().toISOString(), unseen: [...current.unseen, ...added] }))
    // Le tour suivant demande la suite, ce qui confirme au relais la bonne réception.
    if (!last) return
  }
})

/** Ajoute les tâches absentes. Une tâche déjà reçue n'est jamais réécrite, même modifiée depuis. */
async function applyActions(actions: RelayAction[]): Promise<string[]> {
  const added: string[] = []
  await db.transaction('rw', db.tasks, async () => {
    for (const { id, createdAt, task } of actions) {
      if (await db.tasks.get(id)) continue
      const record: Task = {
        ...task, id, createdAt, updatedAt: createdAt, status: 'a_faire', completedAt: null, subjectId: null, chapterId: null, deadlineId: null,
        notes: ['Ajoutée par Claude.', task.notes].filter(Boolean).join(' '),
      }
      await db.tasks.add(record)
      added.push(task.title)
    }
  })
  return added
}
