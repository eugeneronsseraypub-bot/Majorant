/** Chat : l'application dépose une question, Claude est réveillé, vient la chercher et y répond. */
import { MAX_PAGES, MAX_PHOTO_LENGTH, relayQuestionSchema, type RelayAnswer } from '../../src/domain/relay'
import { HttpError, type Env } from './common'

/** Réveils par 24 heures : chacun ouvre une session de Claude et consomme l'abonnement. */
const MAX_WAKES_PER_DAY = 25
const MAX_STORED_PHOTOS = 60
/** Au-delà, la session qui avait pris la question est considérée comme perdue. */
const CLAIM_MS = { question: 4 * 60_000, mots: 4 * 60_000, portrait: 4 * 60_000, analyse: 15 * 60_000 }
/** Échanges rappelés à Claude, dans la même conversation seulement. */
const HISTORY = 6
const HISTORY_DAYS = 7
const DAY_MS = 24 * 60 * 60_000
const KEEP_TEXT_DAYS = 30
/** Conversation à voix haute : durée d'une attente, rythme des regards, et délai au bout duquel une écoute muette est considérée comme perdue. */
const LISTEN_MS = 25_000
const LOOK_MS = 1500
const LISTENING_MS = 6000

const now = () => new Date().toISOString()
const ago = (ms: number) => new Date(Date.now() - ms).toISOString()

export async function storePhoto(question: string, index: number, content: string, device: string, env: Env): Promise<void> {
  // « /9j/ » : début de tout JPEG en base64. Le relais n'ouvre pas la photo.
  const valid = /^[0-9a-f-]{36}$/.test(question) && index >= 1 && index <= MAX_PAGES && content.startsWith('/9j/') && content.length <= MAX_PHOTO_LENGTH
  if (!valid) throw new HttpError(400, 'Photo invalide.')
  const stored = await env.DB.prepare('SELECT COUNT(*) AS n FROM photos').first<{ n: number }>()
  if (stored!.n >= MAX_STORED_PHOTOS) throw new HttpError(429, 'Trop de photos en attente de réponse. Réessaie demain.')
  // Un renvoi tardif ne redépose pas une photo déjà effacée après la réponse.
  await env.DB.prepare('INSERT INTO photos (question, numero, appareil, contenu, cree_le) SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM reponses WHERE question = ?) ON CONFLICT DO NOTHING')
    .bind(question, index, device, content, now(), question)
    .run()
}

/** Répétable sans risque : une question n'est enregistrée qu'une fois, et Claude n'est réveillé que si elle attend encore. */
export async function ask(body: unknown, device: string, env: Env): Promise<{ etat: 'attente' | 'repondu' }> {
  const parsed = relayQuestionSchema.safeParse(body)
  if (!parsed.success) throw new HttpError(400, 'Question invalide.')
  if (!env.ROUTINE_URL || !env.ROUTINE_TOKEN) throw new HttpError(503, 'Le chat n’est pas encore activé sur ton relais.')
  const { id, kind, thread, subject, text, photos, report, voice } = parsed.data
  const known = await env.DB.prepare('SELECT appareil, reponse_seq, pris_le FROM questions WHERE id = ?')
    .bind(id)
    .first<{ appareil: string; reponse_seq: number | null; pris_le: string | null }>()
  if (known && known.appareil !== device) throw new HttpError(404, 'Introuvable.')
  if (known?.reponse_seq) return { etat: 'repondu' }
  if (known?.pris_le && known.pris_le > ago(CLAIM_MS[kind])) return { etat: 'attente' }
  const received = await env.DB.prepare('SELECT COUNT(*) AS n FROM photos WHERE question = ? AND appareil = ?').bind(id, device).first<{ n: number }>()
  if (received!.n !== photos) throw new HttpError(409, 'Une photo n’est pas arrivée. Réessaie.')
  const heard = await isListening(env)
  if (!heard) await reserveWake(env)
  await env.DB.prepare(
    `INSERT INTO questions (id, appareil, genre, fil, sujet, texte, photos, fiche, voix, cree_le) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET cree_le = excluded.cree_le WHERE reponse_seq IS NULL AND questions.cree_le < ?`,
  )
    // Relancée après un jour, une question redevient visible pour Claude.
    .bind(id, device, kind, thread, subject, text, photos, Number(report), Number(voice), now(), ago(DAY_MS))
    .run()
  if (heard) {
    // Claude écoute déjà : il la prendra dans la seconde. S'il vient de s'arrêter, on le réveille.
    if (await isListening(env)) return { etat: 'attente' }
    await reserveWake(env)
  }
  await wake(env)
  return { etat: 'attente' }
}

const isListening = async (env: Env): Promise<boolean> => (await env.DB.prepare('SELECT id FROM ecoute WHERE jusqu_a > ?').bind(now()).first()) !== null
const listenUntil = (date: string, env: Env) =>
  env.DB.prepare('INSERT INTO ecoute (id, jusqu_a) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET jusqu_a = excluded.jusqu_a').bind(date).run()

/** L'étudiant a fermé la conversation : Claude cesse d'attendre au lieu de consommer l'abonnement. */
export async function endConversation(env: Env): Promise<object> {
  await env.DB.prepare("INSERT INTO ecoute (id, jusqu_a, finie_le) VALUES (1, '', ?) ON CONFLICT (id) DO UPDATE SET jusqu_a = '', finie_le = excluded.finie_le").bind(now()).run()
  return {}
}

async function reserveWake(env: Env): Promise<void> {
  // La limite est dans l'insertion : deux envois simultanés ne la dépassent pas.
  const row = await env.DB.prepare('INSERT INTO reveils (cree_le) SELECT ? WHERE (SELECT COUNT(*) FROM reveils WHERE cree_le > ?) < ? RETURNING cree_le')
    .bind(now(), ago(DAY_MS), MAX_WAKES_PER_DAY)
    .first()
  if (!row) throw new HttpError(429, `Limite de ${MAX_WAKES_PER_DAY} questions en 24 heures atteinte, pour ménager ton abonnement.`)
}

/** Le réveil ne contient ni question ni photo : Claude vient les chercher par le connecteur. */
async function wake(env: Env): Promise<void> {
  let status = 0
  try {
    const response = await fetch(env.ROUTINE_URL!, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.ROUTINE_TOKEN}`,
        'anthropic-beta': 'experimental-cc-routine-2026-04-01',
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: '{}',
      signal: AbortSignal.timeout(12_000),
    })
    if (response.ok) return
    status = response.status
  } catch {
    // Pas de réponse : même message qu'une panne.
  }
  if (status === 429) throw new HttpError(429, 'La limite de ton abonnement Claude est atteinte. Réessaie plus tard.')
  if (status === 401 || status === 403 || status === 404) throw new HttpError(502, 'Claude refuse le réveil : le jeton du relais est à renouveler.')
  throw new HttpError(502, 'Claude n’a pas pu être réveillé. Réessaie dans un instant.')
}

export async function answersAfter(after: number, device: string, env: Env): Promise<{ reponses: RelayAnswer[] }> {
  const { results } = await env.DB.prepare("SELECT seq, question, texte, cree_le FROM reponses WHERE appareil = ? AND seq > ? AND question NOT IN (SELECT id FROM questions WHERE genre IN ('mots', 'portrait')) ORDER BY seq LIMIT 20")
    .bind(device, after)
    .all<{ seq: number; question: string; texte: string; cree_le: string }>()
  return { reponses: results.map((r) => ({ seq: r.seq, question: r.question, text: r.texte, createdAt: r.cree_le })) }
}

// --- Côté Claude -----------------------------------------------------------

/** Prend la plus ancienne question en attente. Le portrait puis les mots de Jarvis passent après : personne n'attend devant l'écran, et les mots s'appuient sur le portrait. Une analyse en dernier. Deux sessions simultanées n'obtiennent jamais la même. */
export async function nextQuestion({ attendre }: { attendre: boolean }, env: Env): Promise<string> {
  const nothing = 'Aucune question en attente. Il n’y a rien à faire : termine.'
  if (!attendre) return (await claim(env)) ?? nothing
  const end = Date.now() + LISTEN_MS
  while (Date.now() < end) {
    // Fermée depuis la dernière phrase : plus personne n'écoutera la réponse.
    const closed = await env.DB.prepare('SELECT id FROM ecoute WHERE finie_le > COALESCE((SELECT MAX(cree_le) FROM questions WHERE voix = 1), \'\')').first()
    if (closed) return (await claim(env)) ?? 'La conversation est terminée. Il n’y a rien à faire : termine.'
    await listenUntil(new Date(Date.now() + LISTENING_MS).toISOString(), env)
    const found = await claim(env)
    if (found) {
      await listenUntil('', env)
      return found
    }
    await new Promise((resolve) => setTimeout(resolve, LOOK_MS))
  }
  // L'écoute s'arrête avant le dernier regard : une question posée ensuite réveille Claude, aucune ne se perd.
  await listenUntil('', env)
  return (await claim(env)) ?? 'Personne n’a encore parlé. Rappelle cet outil avec « attendre », quatre fois de suite au plus, puis termine.'
}

async function claim(env: Env): Promise<string | null> {
  const row = await env.DB.prepare(
    `UPDATE questions SET pris_le = ? WHERE id = (
       SELECT id FROM questions WHERE reponse_seq IS NULL AND cree_le > ? AND (pris_le IS NULL OR pris_le < CASE genre WHEN 'analyse' THEN ? ELSE ? END)
       ORDER BY CASE genre WHEN 'question' THEN 0 WHEN 'portrait' THEN 1 WHEN 'mots' THEN 2 ELSE 3 END, cree_le LIMIT 1
     ) RETURNING id, appareil, genre, fil, sujet, texte, photos, fiche, voix, cree_le`,
  )
    .bind(now(), ago(DAY_MS), ago(CLAIM_MS.analyse), ago(CLAIM_MS.question))
    .first<{ id: string; appareil: string; genre: 'question' | 'analyse' | 'mots' | 'portrait'; fil: string; sujet: string; texte: string; photos: number; fiche: number; voix: number; cree_le: string }>()
  if (!row) return null
  const { results } = await env.DB.prepare(
    `SELECT q.sujet AS sujet, q.texte AS question, r.texte AS reponse FROM questions q JOIN reponses r ON r.question = q.id
     WHERE q.appareil = ? AND q.fil = ? AND q.cree_le < ? AND q.cree_le > ? ORDER BY q.cree_le DESC LIMIT ?`,
  )
    .bind(row.appareil, row.fil, row.cree_le, ago(HISTORY_DAYS * DAY_MS), HISTORY)
    .all<{ sujet: string; question: string; reponse: string }>()
  return JSON.stringify({
    id: row.id, type: row.genre, sujet: row.sujet || null, question: row.texte, photos_a_lire: row.photos,
    ...(row.fiche && { fiche_attendue: true }), ...(row.voix && { voix: true }),
    // Le sujet n'est répété que s'il a changé.
    echanges_precedents: results.reverse().map((e) => ({ ...(e.sujet !== row.sujet && e.sujet && { sujet: e.sujet }), question: e.question, reponse: e.reponse })),
  })
}

export async function readPhoto({ id, numero }: { id: string; numero: number }, env: Env): Promise<{ jpeg: string }> {
  const row = await env.DB.prepare('SELECT contenu FROM photos WHERE question = ? AND numero = ?').bind(id, numero).first<{ contenu: string }>()
  if (!row) throw new HttpError(404, 'Photo introuvable, ou déjà effacée.')
  return { jpeg: row.contenu }
}

export async function answer({ id, texte }: { id: string; texte: string }, env: Env): Promise<string> {
  const question = await env.DB.prepare('SELECT appareil FROM questions WHERE id = ?').bind(id).first<{ appareil: string }>()
  if (!question) throw new HttpError(404, 'Question introuvable.')
  const created = await env.DB.prepare('INSERT INTO reponses (question, appareil, texte, cree_le) VALUES (?, ?, ?, ?) ON CONFLICT (question) DO NOTHING RETURNING seq')
    .bind(id, question.appareil, texte, now())
    .first<{ seq: number }>()
  // Les photos ne servent plus. Répété à chaque appel, au cas où le premier aurait été interrompu ici.
  await env.DB.batch([
    env.DB.prepare('UPDATE questions SET reponse_seq = (SELECT seq FROM reponses WHERE question = ?) WHERE id = ?').bind(id, id),
    env.DB.prepare('DELETE FROM photos WHERE question = ?').bind(id),
  ])
  return created ? 'Réponse envoyée à l’étudiant.' : 'Cette question avait déjà une réponse : rien n’a été changé.'
}

/** Chaque nuit : photos restées sans réponse et vieux échanges. */
export async function purgeChat(env: Env): Promise<void> {
  const old = ago(KEEP_TEXT_DAYS * DAY_MS)
  await env.DB.batch([
    env.DB.prepare('DELETE FROM photos WHERE cree_le < ?').bind(ago(DAY_MS)),
    env.DB.prepare('DELETE FROM reponses WHERE cree_le < ?').bind(old),
    env.DB.prepare('DELETE FROM questions WHERE cree_le < ?').bind(old),
    env.DB.prepare('DELETE FROM propositions WHERE cree_le < ?').bind(old),
    env.DB.prepare('DELETE FROM reveils WHERE cree_le < ?').bind(ago(DAY_MS)),
    env.DB.prepare('DELETE FROM dictees WHERE cree_le < ?').bind(ago(DAY_MS)),
  ])
}
