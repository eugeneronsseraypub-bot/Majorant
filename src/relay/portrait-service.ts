/** Demande à Claude le portrait de l'étudiant, par le relais, une fois par semaine. Rien sans relais. */
import { createId } from '../data/id'
import { loadPrefs } from '../data/jarvis-store'
import { loadPortraitState, savePortraitState } from '../data/portrait-store'
import { relayDb } from '../data/relay-db'
import { tellJarvis } from '../data/repositories'
import type { ISODate } from '../domain/dates'
import { relayPortraitSchema, type RelayQuestion } from '../domain/relay'
import type { Workspace } from '../domain/schema'
import { portraitRequest, shouldDraw, withPortrait } from '../planning/portrait'
import { syncDossier } from './dossier-service'
import { signedCall } from './relay-service'

export const PORTRAIT_THREAD = 'portrait'
let running = false

/** Relève le portrait attendu, puis en demande un nouveau s'il est temps. `wanted` : l'étudiant vient de le demander. */
export async function syncPortrait(ws: Workspace, now: Date, today: ISODate, wanted = false): Promise<void> {
  if (running || loadPrefs().learn === false) return
  const link = await relayDb.link.get('app')
  if (!link || running) return
  running = true
  try {
    const { pending } = loadPortraitState()
    if (pending) {
      const { portrait } = (await signedCall(link, 'GET', '/portrait')) as { portrait: { question: string; contenu: unknown } | null }
      if (portrait?.question === pending.id) {
        const written = relayPortraitSchema.safeParse(portrait.contenu)
        if (written.success) await tellJarvis((about) => withPortrait(about, written.data, today))
        savePortraitState({ ...loadPortraitState(), pending: null })
        return
      }
    }
    const state = loadPortraitState()
    if (!shouldDraw(state, ws, today, now, wanted)) return
    savePortraitState({ ...state, failedAt: now.toISOString() })
    // Claude écrit d'après le dossier : il doit être à jour avant son réveil.
    await syncDossier(ws, now, today)
    const id = createId()
    const question: RelayQuestion = { id, kind: 'portrait', thread: PORTRAIT_THREAD, subject: 'Ce que Jarvis a compris de l’étudiant', text: portraitRequest(ws, today), photos: 0 }
    await signedCall(link, 'POST', '/questions', JSON.stringify(question))
    savePortraitState({ pending: { id, at: now.toISOString() }, failedAt: null, askedOn: today })
  } finally {
    running = false
  }
}
