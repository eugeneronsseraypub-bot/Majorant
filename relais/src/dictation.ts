/** Dictée : l'application envoie un court enregistrement, le relais le fait transcrire et ne garde ni le son, ni le texte. */
import { MAX_AUDIO_LENGTH } from '../../src/domain/relay'
import { HttpError, type Env } from './common'

const MODEL = '@cf/openai/whisper-large-v3-turbo'
/** L'offre gratuite permet environ 210 minutes par jour. Cette limite reste loin dessous : la dictée ne coûte jamais rien. */
const MAX_SECONDS_PER_DAY = 120 * 60
/** Son attendu : WAV, 16 000 échantillons de deux octets par seconde. En base64, quatre caractères pour trois octets. */
const CHARS_PER_SECOND = (32_000 * 4) / 3
const DAY_MS = 24 * 60 * 60_000
/** Phrases que ce modèle invente sur un silence ou un bruit : il les a apprises dans des sous-titres. */
const INVENTED = /^(?:sous-?titr|merci d.avoir regard|abonnez-vous|❤)|amara\.org/i

export async function transcribe(audio: string, env: Env): Promise<{ texte: string }> {
  // « UklGR » : début de tout fichier WAV en base64.
  if (!audio.startsWith('UklGR') || audio.length > MAX_AUDIO_LENGTH) throw new HttpError(400, 'Enregistrement invalide.')
  if (!env.AI) throw new HttpError(503, 'La dictée n’est pas encore activée sur ton relais.')
  const seconds = Math.ceil(audio.length / CHARS_PER_SECOND)
  // La limite est dans l'insertion : deux envois simultanés ne la dépassent pas.
  const counted = await env.DB.prepare('INSERT INTO dictees (cree_le, secondes) SELECT ?, ? WHERE (SELECT COALESCE(SUM(secondes), 0) FROM dictees WHERE cree_le > ?) + ? <= ? RETURNING secondes')
    .bind(new Date().toISOString(), seconds, new Date(Date.now() - DAY_MS).toISOString(), seconds, MAX_SECONDS_PER_DAY)
    .first()
  if (!counted) throw new HttpError(429, 'Deux heures de dictée en 24 heures : c’est la limite gratuite. Le micro du clavier marche toujours.')
  let text: string
  try {
    text = (await env.AI.run(MODEL, { audio, language: 'fr', vad_filter: true, condition_on_previous_text: false })).text ?? ''
  } catch {
    throw new HttpError(502, 'La transcription n’a pas marché. Réessaie.')
  }
  text = text.trim()
  return { texte: INVENTED.test(text) ? '' : text }
}
