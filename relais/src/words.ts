/** Mots de Jarvis : l'application en demande pour quelques jours, Claude les écrit d'après le dossier. */
import { z } from 'zod'
import { relayWordsSchema } from '../../src/domain/relay'
import { repeats } from '../../src/domain/voice'
import { answer } from './chat'
import { HttpError, type Env } from './common'

const day = relayWordsSchema.element.shape
export const wordsInput = z.object({
  id: z.string().max(60),
  jours: z
    .array(
      z.object({
        date: day.date,
        matin: day.morning.describe('Mot du matin. Le travail du jour n’est sans doute pas commencé.'),
        apres_midi: day.afternoon.describe('Mot de l’après-midi.'),
        soir: day.evening.describe('Mot du soir, juste avant la séance.'),
        pas_assez: day.morning.describe('Du travail est noté, mais moins que l’objectif du jour. Jarvis n’est pas content et réclame la suite.'),
        quand_il_lache: day.morning.describe('L’étudiant veut arrêter avant l’objectif, ou vient d’arrêter. Le mot qui le fait se rasseoir.'),
        apres_travail: day.done.describe('Objectif du jour atteint : là seulement, Jarvis est content.'),
        citation: day.quote.describe('Une phrase de toi sous la citation du jour, sur le widget. 64 caractères au plus.'),
      }),
    )
    .min(1)
    .max(4),
})

export async function writeWords({ id, jours }: z.infer<typeof wordsInput>, env: Env): Promise<string> {
  const asked = await env.DB.prepare("SELECT appareil FROM questions WHERE id = ? AND genre = 'mots'").bind(id).first<{ appareil: string }>()
  if (!asked) throw new HttpError(404, 'Cette demande n’attend pas les mots de Jarvis. Utilise repondre.')
  const told = await confidences(asked.appareil, env)
  const copied = jours.flatMap(({ date, ...texts }) => Object.entries(texts).flatMap(([moment, text]) => (repeats(text, told) ? [`${date}, ${moment}`] : [])))
  if (copied.length > 0) throw new HttpError(400, `Rien n’est enregistré : ces textes reprennent les mots de l’étudiant (${copied.join(' ; ')}). Réécris-les avec les tiens, sans dire ce qu’il t’a confié, puis renvoie tout.`)
  const words = jours.map((d) => ({ date: d.date, morning: d.matin, afternoon: d.apres_midi, evening: d.soir, done: d.apres_travail, more: d.pas_assez, quit: d.quand_il_lache, quote: d.citation }))
  await answer({ id, texte: JSON.stringify(relayWordsSchema.parse(words)) }, env)
  return 'Mots enregistrés. Majorant les affichera.'
}

/** Ce que l'étudiant a raconté dans l'application, tel que son dernier dossier le contient. */
export async function confidences(device: string, env: Env): Promise<string[]> {
  const row = await env.DB.prepare('SELECT contenu FROM dossiers WHERE appareil = ?').bind(device).first<{ contenu: string }>()
  const told = z.object({ a_propos_de_lui: z.object({ ce_qu_il_a_raconte: z.array(z.object({ texte: z.string() })) }) }).safeParse(row && JSON.parse(row.contenu))
  return told.success ? told.data.a_propos_de_lui.ce_qu_il_a_raconte.map((f) => f.texte) : []
}

/** Derniers mots écrits pour cet appareil. */
export async function latestWords(device: string, env: Env): Promise<{ mots: { question: string; jours: unknown } | null }> {
  const row = await env.DB.prepare("SELECT r.question AS question, r.texte AS texte FROM reponses r JOIN questions q ON q.id = r.question WHERE q.appareil = ? AND q.genre = 'mots' ORDER BY r.seq DESC LIMIT 1")
    .bind(device)
    .first<{ question: string; texte: string }>()
  return { mots: row && { question: row.question, jours: JSON.parse(row.texte) as unknown } }
}
