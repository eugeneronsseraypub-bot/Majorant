/** Mémoire de Jarvis : dossier envoyé par l'application et souvenirs écrits par Claude. */
import { z } from 'zod'
import { HttpError, type Env } from './common'

export const MAX_DOSSIER = 200_000
const MAX_MEMORIES = 200

export const memoryInput = z.object({
  sujet: z.enum(['objectif', 'habitude', 'difficulte', 'reussite', 'preference', 'resultat', 'autre']),
  texte: z.string().trim().min(3).max(500),
  id: z.string().max(60).optional(),
})

interface MemoryRow { id: string; sujet: string; texte: string; cree_le: string; maj_le: string }
const memoryOf = (r: MemoryRow) => ({ id: r.id, subject: r.sujet, text: r.texte, createdAt: r.cree_le, updatedAt: r.maj_le })

/** Remplace le dossier de cet appareil. */
export async function saveDossier(body: string, device: string, env: Env): Promise<object> {
  if (body.length > MAX_DOSSIER) throw new HttpError(413, 'Dossier trop long.')
  try {
    JSON.parse(body)
  } catch {
    throw new HttpError(400, 'Dossier illisible.')
  }
  await env.DB.prepare('INSERT INTO dossiers (appareil, contenu, maj_le) VALUES (?, ?, ?) ON CONFLICT (appareil) DO UPDATE SET contenu = excluded.contenu, maj_le = excluded.maj_le')
    .bind(device, body, new Date().toISOString())
    .run()
  return {}
}

export async function memories(env: Env) {
  const { results } = await env.DB.prepare('SELECT * FROM souvenirs ORDER BY maj_le DESC').all<MemoryRow>()
  return results.map(memoryOf)
}

/** Ce que Claude lit : le dossier le plus récent et tous les souvenirs. */
export async function readDossier(_input: unknown, env: Env): Promise<string> {
  const row = await env.DB.prepare('SELECT contenu, maj_le FROM dossiers ORDER BY maj_le DESC LIMIT 1').first<{ contenu: string; maj_le: string }>()
  const remembered = (await memories(env)).map(({ id, subject, text, updatedAt }) => ({ id, sujet: subject, texte: text, le: updatedAt.slice(0, 10) }))
  if (!row) return JSON.stringify({ dossier: null, note: 'L’application n’a encore envoyé aucun dossier : ne dis rien de son travail.', souvenirs: remembered })
  return JSON.stringify({ dossier: JSON.parse(row.contenu), envoye_le: row.maj_le, souvenirs: remembered })
}

export async function remember(input: z.infer<typeof memoryInput>, env: Env): Promise<string> {
  const now = new Date().toISOString()
  if (input.id) {
    const updated = await env.DB.prepare('UPDATE souvenirs SET sujet = ?, texte = ?, maj_le = ? WHERE id = ? RETURNING id').bind(input.sujet, input.texte, now, input.id).first()
    if (!updated) throw new HttpError(404, 'Souvenir introuvable : il a peut-être été effacé par l’étudiant.')
    return `Souvenir ${input.id} mis à jour.`
  }
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM souvenirs').first<{ n: number }>()
  if ((count?.n ?? 0) >= MAX_MEMORIES) throw new HttpError(409, `Déjà ${MAX_MEMORIES} souvenirs : mets à jour ou oublie un ancien.`)
  const id = crypto.randomUUID()
  await env.DB.prepare('INSERT INTO souvenirs (id, sujet, texte, cree_le, maj_le) VALUES (?, ?, ?, ?, ?)').bind(id, input.sujet, input.texte, now, now).run()
  return `Retenu (${id}). L’étudiant le verra dans « Ce qu’il retient de vos discussions ».`
}

export async function forget(id: string, env: Env): Promise<string> {
  await env.DB.prepare('DELETE FROM souvenirs WHERE id = ?').bind(id).run()
  return 'Oublié.'
}
