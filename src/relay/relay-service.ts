/** Connexion au relais et réception des actions de Claude. Sans relais, rien n'est jamais appelé. */
import { db } from '../data/db'
import { relayDb, type ChatMessage, type RelayLink } from '../data/relay-db'
import { toISODate } from '../domain/dates'
import { relayActionSchema, signedText, type RelayAction, type RelayDeadline, type RelayExercise, type RelayPathway } from '../domain/relay'
import { defaultSettings, type Deadline, type Exercise, type Task } from '../domain/schema'
import { setPathway } from '../pedagogy/review-service'
import { variantFrom } from '../pedagogy/variants'
import { plainTitle } from './math-text'
import { chapterNamed, exerciseNamed, isSame } from './names'
import { receiveReport } from './report-service'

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

/** Ajoute les tâches et échéances absentes. Ce qui est déjà reçu n'est jamais réécrit, même modifié depuis. */
async function applyActions(actions: RelayAction[]): Promise<string[]> {
  const added: string[] = []
  // Demande d'où vient chaque exercice, lue avant la transaction : elle est dans une autre base.
  const requests = new Map<string, Pick<ChatMessage, 'thread' | 'variantFor'>>()
  for (const action of actions) {
    if (action.type !== 'lister_exercice' || !action.exercise.question) continue
    const asked = await relayDb.messages.get(action.exercise.question)
    if (asked) requests.set(action.id, asked)
  }
  // Une fiche touche aussi la conversation : chacune s'enregistre seule, et une seule fois.
  for (const action of actions) {
    if (action.type !== 'remplir_fiche') continue
    const said = await receiveReport(action.id, action.report)
    if (said) added.push(said)
  }
  await db.transaction('rw', [db.tasks, db.deadlines, db.subjects, db.chapters, db.skills, db.exercises, db.settings], async () => {
    for (const action of actions) {
      const { id, createdAt } = action
      if (action.type === 'remplir_fiche') continue
      if (action.type === 'creer_echeance') {
        if (await db.deadlines.get(id)) continue
        await db.deadlines.add({ id, createdAt, updatedAt: createdAt, ...(await linkDeadline(action.deadline)) })
        added.push(action.deadline.title)
        continue
      }
      if (action.type === 'regler_parcours') {
        const said = await placePathway(action.pathway, createdAt)
        if (said) added.push(said)
        continue
      }
      if (action.type === 'lister_exercice') {
        const said = await listExercise(id, action.exercise, createdAt, requests.get(id))
        if (said) added.push(said)
        continue
      }
      if (action.type === 'choisir_matiere') {
        const said = await focusOn(action.focus.subject, createdAt)
        if (said) added.push(said)
        continue
      }
      const { task } = action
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

/**
 * Point de départ d'une matière, demandé à Claude. Un appareil reconnecté reçoit à nouveau les anciennes
 * demandes : un chapitre modifié depuis garde son avancement. Rend ce qu'il faut dire, null si rien n'a changé.
 */
async function placePathway({ subject: subjectName, first, last }: RelayPathway, createdAt: string): Promise<string | null> {
  const subject = (await db.subjects.toArray()).find((s) => isSame(s.name, subjectName))
  if (!subject) return `rien, matière introuvable : ${subjectName}`
  const own = (await db.chapters.where('subjectId').equals(subject.id).toArray()).sort((a, b) => a.order - b.order)
  const from = first ? chapterNamed(own, first) : null
  const to = last ? chapterNamed(own, last) : own.at(-1)
  if (from === undefined || !to) return `rien, chapitre introuvable en ${subject.name} : ${from === undefined ? first : last}`
  const changed = await setPathway(subject.id, { from: from?.id ?? null, to: to.id }, toISODate(new Date()), createdAt)
  return changed > 0 ? `${subject.name}, ${from ? `tu apprends à partir de ${from.title}` : 'tout est connu'}` : null
}

/**
 * Met un exercice dans la liste à faire : retrouvé par son titre, ou créé s'il est écrit par Claude. Rend ce qu'il
 * faut dire, null si rien n'a changé. Une demande reçue deux fois ne défait pas ce que l'étudiant a changé depuis.
 * `thread` : discussion d'où il vient. Elle désigne le chapitre et la compétence quand leur titre est mal recopié.
 * `variantFor` : exercice dont Claude devait changer les valeurs. Tout le reste vient alors de l'original.
 */
async function listExercise(id: string, { statement, question, ...asked }: RelayExercise, createdAt: string, { thread = '', variantFor }: Partial<Pick<ChatMessage, 'thread' | 'variantFor'>> = {}): Promise<string | null> {
  const title = plainTitle(asked.title) || asked.title
  const picked = { at: createdAt, by: 'claude' as const, ...(question && { question }) }
  const updatedAt = new Date().toISOString()
  const [chapters, skills, exercises] = await Promise.all([db.chapters.toArray(), db.skills.toArray(), db.exercises.toArray()])
  if (exercises.some((e) => e.id === id)) return null
  const source = exercises.find((e) => e.id === variantFor)
  if (source) {
    // Une seule variante par demande. L'écran propose de redemander si l'énoncé manque.
    if (!statement || isSame(statement, source.statement) || exercises.some((e) => e.variantOf && e.picked?.question === question)) return null
    const variant = variantFrom(source, exercises, { id, createdAt, updatedAt, statement, solution: asked.solution, picked })
    await db.exercises.add(variant)
    return variant.title
  }
  const about = thread.slice(thread.indexOf(':') + 1)
  const discussed = exercises.find((e) => thread === `exercice:${e.id}`)
  const named = (asked.chapter ? chapterNamed(chapters, asked.chapter) : undefined)
    ?? chapters.find((c) => thread === `chapitre:${c.id}` || c.id === discussed?.chapterId)
  const skill = skills.find((s) => asked.skill && isSame(s.label, asked.skill) && (!named || s.chapterId === named.id))
    ?? skills.find((s) => (thread === `competence:${about}` ? s.id === about : discussed?.skillIds.includes(s.id)) && (!named || s.chapterId === named.id))
  const chapterId = named?.id ?? skill?.chapterId
  // L'épreuve finale d'un chapitre s'ouvre toute seule, une fois l'essentiel solide : Claude ne la donne pas avant.
  const found = exerciseNamed(exercises.filter((e) => !e.final), title, chapterId, !statement)
  if (found && (!statement || isSame(found.statement, statement))) {
    if (found.updatedAt >= createdAt) return null
    await db.exercises.put({ ...found, picked, updatedAt })
    return found.title
  }
  if (!statement) return `rien, exercice introuvable : ${title}`
  if (!chapterId) return `rien, chapitre introuvable pour : ${title}`
  const exercise: Exercise = {
    // Un autre énoncé sous un titre déjà pris : les deux restent, avec deux noms.
    id, createdAt, updatedAt, chapterId, title: found ? `${title} (variante)` : title, statement, solution: asked.solution, stage: asked.stage, targetMinutes: asked.minutes,
    skillIds: skill ? [skill.id] : [], origin: 'genere', documentId: null, page: null, picked,
  }
  await db.exercises.add(exercise)
  return exercise.title
}

/** Matière du jour demandée à Claude. Reçue un autre jour, elle ne compte plus. */
async function focusOn(subjectName: string, createdAt: string): Promise<string | null> {
  const date = toISODate(new Date(createdAt))
  if (date !== toISODate(new Date())) return null
  const subject = subjectName ? (await db.subjects.toArray()).find((s) => isSame(s.name, subjectName)) : null
  if (subject === undefined) return `rien, matière introuvable : ${subjectName}`
  const current = (await db.settings.get('app')) ?? defaultSettings
  await db.settings.put({ ...current, focus: subject && { date, subjectId: subject.id } })
  return subject ? `${subject.name} en premier aujourd’hui` : 'ordre habituel de ta liste'
}

/** Relie une échéance à la matière et aux chapitres de cet appareil. Un nom inconnu reste écrit dans les notes. */
async function linkDeadline({ subject: subjectName, chapters: names, ...deadline }: RelayDeadline): Promise<Omit<Deadline, 'id' | 'createdAt' | 'updatedAt'>> {
  const subject = subjectName ? (await db.subjects.toArray()).find((s) => isSame(s.name, subjectName)) : undefined
  const chapters = (await db.chapters.toArray()).filter((c) => !subject || c.subjectId === subject.id)
  const found = names.map((name) => ({ name, chapter: chapters.find((c) => isSame(c.title, name)) }))
  const unknown = [...(subjectName && !subject ? [`Matière : ${subjectName}.`] : []), ...found.filter((c) => !c.chapter).map((c) => `Au programme : ${c.name}.`)]
  return {
    ...deadline,
    subjectId: subject?.id ?? found.find((c) => c.chapter)?.chapter?.subjectId ?? null,
    chapterIds: found.flatMap((c) => (c.chapter ? [c.chapter.id] : [])),
    notes: ['Ajoutée par Claude.', deadline.notes, ...unknown].filter(Boolean).join(' '),
  }
}
