/**
 * Mesure du temps de travail sur cet appareil : minuteur, écrans de travail ouverts et utilisés, copies envoyées.
 * Rien n'est mesuré en dehors de Majorant. Le calcul est dans pedagogy/work-time.ts.
 */
import { toISODate, type ISODate } from '../domain/dates'
import type { Span } from '../domain/schema'
import { daysToClose } from '../pedagogy/work-time'
import { db } from './db'
import { createId } from './id'
import { loadWorkspace } from './repositories'

const SECOND = 1000
/** Un écran laissé ouvert sans y toucher ne prouve plus rien. */
const IDLE_MS = 5 * 60 * SECOND
/** Passer par l'accueil ou répondre à un message ne coupe pas la mesure. */
const JOIN_MS = 2 * 60 * SECOND
const TICK_MS = 15 * SECOND
/** Un écran seulement traversé n'est pas noté. */
const SHORT_MS = 20 * SECOND

type Seen = Pick<Span, 'kind' | 'key'> & { start: number; end: number }

/** Réécrire la même mesure l'allonge : elle garde son identifiant. */
export async function saveSpan({ start, end, ...seen }: Seen, id: string = createId()): Promise<void> {
  const [from, to, now] = [new Date(start).toISOString(), new Date(end).toISOString(), new Date().toISOString()]
  await db.transaction('rw', db.spans, db.subjects, async () => {
    const demo = (await db.subjects.filter((s) => s.demo === true).count()) > 0
    await db.spans.put({ ...seen, id, date: toISODate(new Date(start)), start: from, end: to, createdAt: from, updatedAt: now, ...(demo && { demo }) })
  })
}
/** Sans attendre : mesurer ne doit jamais retarder ni empêcher un geste. */
export const noteSpan = (seen: Seen, id?: string) => void saveSpan(seen, id).catch(() => undefined)

/** Copie ou question envoyée depuis Travail. */
export const noteSent = (messageId: string, exerciseId: string | null, at = Date.now()) =>
  noteSpan({ kind: 'envoi', key: exerciseId ? `exercise:${exerciseId}` : '', start: at, end: at }, `envoi-${messageId}`)

const KEY = 'majorant-ecran'
interface Live {
  id: string
  start: number
  end: number
}
function live(): Live | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Live | null
    return saved && typeof saved.id === 'string' && saved.end >= saved.start ? saved : null
  } catch {
    return null
  }
}
/** Range la mesure en cours dans la base. */
function flush() {
  const current = live()
  if (current && current.end - current.start >= SHORT_MS) noteSpan({ kind: 'ecran', key: '', start: current.start, end: current.end }, current.id)
}
function extend(now: number) {
  const current = live()
  const joined = current !== null && now >= current.end && now - current.end <= JOIN_MS
  if (current && !joined) flush()
  try {
    localStorage.setItem(KEY, JSON.stringify(joined ? { ...current, end: now } : { id: `ecran-${createId()}`, start: now, end: now }))
  } catch {
    // Stockage interdit : les copies et le minuteur comptent quand même.
  }
}

/** Écrans où l'on travaille. Ni l'accueil, ni Jarvis, ni la ville, ni les réglages. */
const WORK = ['/focus', '/depart', '/assistant', '/exercices', '/seance/', '/recitation', '/chapitre/', '/document/', '/analyse', '/proposition/', '/progression/erreurs']
export const isWorkPath = (path: string) => WORK.some((start) => path.startsWith(start))

/**
 * Compte le temps d'un écran de travail visible et utilisé. L'heure est gardée à chaque instant sur l'appareil :
 * iOS peut fermer l'application sans prévenir.
 */
export function watchWork(): () => void {
  let touched = Date.now()
  const mark = () => {
    if (Date.now() - touched <= IDLE_MS) extend(Date.now())
  }
  const touch = () => {
    touched = Date.now()
  }
  const change = () => {
    if (document.visibilityState === 'visible') {
      touch()
      mark()
    } else {
      mark()
      flush()
    }
  }
  if (document.visibilityState === 'visible') mark()
  const clock = setInterval(() => document.visibilityState === 'visible' && mark(), TICK_MS)
  const gestures = ['pointerdown', 'keydown', 'scroll'] as const
  for (const gesture of gestures) window.addEventListener(gesture, touch, { passive: true })
  document.addEventListener('visibilitychange', change)
  return () => {
    if (document.visibilityState === 'visible') mark()
    flush()
    clearInterval(clock)
    for (const gesture of gestures) window.removeEventListener(gesture, touch)
    document.removeEventListener('visibilitychange', change)
  }
}

/** Rien n'a encore été mesuré sur cet appareil. */
export const needsRecall = async () => (await db.spans.count()) === 0

/** Réduit chaque journée ancienne à son total. */
export async function closeOldDays(today: ISODate): Promise<void> {
  const days = daysToClose(await loadWorkspace(), today)
  for (const { date, minutes, ids } of days) {
    await db.transaction('rw', db.spans, async () => {
      const [first] = await db.spans.bulkGet(ids)
      const stamp = `${date}T00:00:00.000Z`
      await db.spans.bulkDelete(ids)
      await db.spans.put({ id: `jour-${date}`, kind: 'jour', key: '', date, start: stamp, end: stamp, minutes, createdAt: stamp, updatedAt: new Date().toISOString(), ...(first?.demo && { demo: true }) })
    })
  }
}
