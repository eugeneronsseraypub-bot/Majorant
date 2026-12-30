/** Envoi du dossier à Jarvis et lecture de ce qu'il retient. */
import { relayDb } from '../data/relay-db'
import type { ISODate } from '../domain/dates'
import type { Workspace } from '../domain/schema'
import { loadChallenge, loadMemory, loadPrefs } from '../data/jarvis-store'
import { loadVoiceState } from '../data/voice-store'
import { buildDossier, jarvisTone } from '../planning/dossier'
import { signedCall, updateLink } from './relay-service'

declare const __APP_VERSION__: string

export interface Memory {
  id: string
  subject: 'objectif' | 'habitude' | 'difficulte' | 'reussite' | 'preference' | 'resultat' | 'autre'
  text: string
  createdAt: string
  updatedAt: string
}

/** Envoie le dossier s'il a changé depuis le dernier envoi. Rien sans relais connecté. */
export async function syncDossier(ws: Workspace, now: Date, today: ISODate): Promise<boolean> {
  const link = await relayDb.link.get('app')
  if (!link) return false
  const dossier = buildDossier(ws, now, today, jarvisTone(loadPrefs(), loadMemory()), loadChallenge(today), loadVoiceState().voice, loadPrefs().demand, loadPrefs().learn !== false)
  const body = JSON.stringify({ ...dossier, version_de_l_application: __APP_VERSION__ })
  if (link.dossierSent === body) return false
  await signedCall(link, 'POST', '/dossier', body)
  await updateLink(link, () => ({ dossierSent: body }))
  return true
}

export async function loadMemories(): Promise<Memory[]> {
  const link = await relayDb.link.get('app')
  if (!link) return []
  return (await signedCall(link, 'GET', '/souvenirs')).souvenirs as Memory[]
}

export async function forgetMemory(id: string): Promise<void> {
  const link = await relayDb.link.get('app')
  if (link) await signedCall(link, 'POST', '/souvenirs/oubli', JSON.stringify({ id }))
}
