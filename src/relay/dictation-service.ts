/** La voix part au relais, qui la fait transcrire et l'oublie. Seul le texte revient. */
import { splitSpeech, toBase64, toWav } from '../audio/wav'
import { relayDb } from '../data/relay-db'
import { RelayError, signedCall } from './relay-service'

export async function transcribe(samples: Float32Array): Promise<string> {
  const link = await relayDb.link.get('app')
  if (!link) throw new RelayError('Aucun relais connecté.')
  const texts = await Promise.all(splitSpeech(samples).map(async (piece) => (await signedCall(link, 'POST', '/dictee', toBase64(toWav(piece)))).texte))
  return texts.filter((t) => typeof t === 'string' && t !== '').join(' ')
}

/** Claude reste à l'écoute entre deux phrases : on lui dit que c'est fini. */
export async function endConversation(): Promise<void> {
  const link = await relayDb.link.get('app')
  if (link) await signedCall(link, 'POST', '/conversation/fin', 'fin').catch(() => undefined)
}
