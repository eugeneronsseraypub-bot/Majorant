/** Chat : l'application dépose une question, Claude est réveillé, vient la chercher et y répond. */
import { MAX_PAGES, MAX_PHOTO_LENGTH, relayQuestionSchema, type RelayAnswer } from '../../src/domain/relay'
import { HttpError, type Content, type Env } from './common'
import { readDossier } from './dossier'
import { reportKey } from './report'

/** Photos jointes à la demande elle-même : les faire demander une par une coûte plusieurs secondes. */
const MAX_JOINED_PHOTOS = 3
const MAX_JOINED_LENGTH = 2_500_000
/** Au-delà, Claude ne recevrait pas la demande en entier : il lit le dossier à part. */
const MAX_JOINED_TEXT = 55_000
const MAX_STORED_PHOTOS = 60
/** Au-delà, la session qui avait pris la question est considérée comme perdue. */
const CLAIM_MS = { question: 4 * 60_000, mots: 4 * 60_000, portrait: 4 * 60_000, analyse: 15 * 60_000 }
/** Échanges rappelés à Claude, dans la même conversation seulement. */
const HISTORY = 6
const HISTORY_DAYS = 7
const DAY_MS = 24 * 60 * 60_000
const KEEP_TEXT_DAYS = 30
/**
 * Claude à l'écoute : durée d'une attente, rythme des regards, et délai au bout duquel une écoute muette est considérée comme perdue.
 * L'offre gratuite permet 50 requêtes à la base par appel : une par seconde, plus quelques-unes, y tient.
 */
const LISTEN_MS = 25_000
const LOOK_MS = 1000
const LISTENING_MS = 6000
/** Temps laissé à une session réveillée d'avance pour arriver. Au-delà, une question en réveille une autre. */
const ARRIVAL_MS = 15_000
/** Une annonce plus ancienne ne vaut plus : la session qui arrive n'attend personne. */
const ANNOUNCED_MS = 45_000
/** Claude rédige une réponse : il écoutera juste après, inutile d'en réveiller un second. */
const BUSY_MS = 60_000
/** Au-delà, une fiche oubliée n'est plus réclamée : l'étudiant peut la remplir ou renvoyer sa réponse. */
const OWED_MS = 3 * 60_000

/** Conversation avec le coach, voir src/relay/threads.ts : la seule qui s'appuie toujours sur le dossier. */
const JARVIS_THREAD = 'jarvis'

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
  await env.DB.prepare(
    `INSERT INTO questions (id, appareil, genre, fil, sujet, texte, photos, fiche, voix, cree_le) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET cree_le = excluded.cree_le WHERE reponse_seq IS NULL AND questions.cree_le < ?`,
  )
    // Relancée après un jour, une question redevient visible pour Claude.
    .bind(id, device, kind, thread, subject, text, photos, Number(report), Number(voice), now(), ago(DAY_MS))
    .run()
  // Claude écoute, ou arrive : il la prendra dans la seconde. Regardé après l'enregistrement : s'il vient de s'arrêter, on le réveille.
  if (!(await isExpected(env))) await wake(env)
  return { etat: 'attente' }
}

const isExpected = async (env: Env): Promise<boolean> => (await env.DB.prepare('SELECT id FROM ecoute WHERE jusqu_a > ? OR annonce_le > ?').bind(now(), ago(ARRIVAL_MS)).first()) !== null
/** Toute écoute, ouverte ou fermée, remplace l'annonce : la session attendue est là. */
const listenUntil = (date: string, env: Env) =>
  env.DB.prepare('INSERT INTO ecoute (id, jusqu_a) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET jusqu_a = excluded.jusqu_a, annonce_le = NULL').bind(date).run()

/** L'étudiant commence à écrire : Claude se réveille pendant ce temps, et l'attend. Sans effet s'il écoute ou arrive déjà. */
export async function prepare(env: Env): Promise<object> {
  if (!env.ROUTINE_URL || !env.ROUTINE_TOKEN) return {}
  // Tout est dans l'écriture : deux annonces simultanées ne réveillent Claude qu'une fois.
  const announced = await env.DB.prepare(
    `INSERT INTO ecoute (id, jusqu_a, annonce_le) VALUES (1, '', ?1)
     ON CONFLICT (id) DO UPDATE SET annonce_le = ?1, finie_le = NULL WHERE jusqu_a <= ?1 AND COALESCE(annonce_le, '') <= ?2
       AND NOT EXISTS (SELECT 1 FROM questions WHERE genre = 'question' AND reponse_seq IS NULL AND pris_le > ?3) RETURNING id`,
  )
    .bind(now(), ago(ARRIVAL_MS), ago(BUSY_MS))
    .first()
  if (!announced) return {}
  // Personne ne viendra : la question réveillera Claude elle-même, et dira ce qui ne va pas.
  await wake(env).catch(() => listenUntil('', env))
  return {}
}

/** L'étudiant a fermé la conversation, ou renoncé à écrire : Claude cesse d'attendre au lieu de consommer l'abonnement. */
export async function endConversation(env: Env): Promise<object> {
  await env.DB.prepare("INSERT INTO ecoute (id, jusqu_a, finie_le) VALUES (1, '', ?) ON CONFLICT (id) DO UPDATE SET jusqu_a = '', annonce_le = NULL, finie_le = excluded.finie_le").bind(now()).run()
  return {}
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
  // Majorant ne limite rien. Claude, si : trente réveils par heure, et l'usage compris dans l'abonnement.
  if (status === 429) throw new HttpError(429, 'Claude ne répond plus pour l’instant : trop de réveils en une heure, ou la limite de ton abonnement Claude. Ta question est gardée, réessaie dans quelques minutes.')
  if (status === 401 || status === 403 || status === 404) throw new HttpError(502, 'Claude refuse le réveil : le jeton du relais est à renouveler.')
  throw new HttpError(502, 'Claude n’a pas pu être réveillé. Réessaie dans un instant.')
}

export async function answersAfter(after: number, device: string, env: Env): Promise<{ reponses: RelayAnswer[] }> {
  const { results } = await env.DB.prepare(
    `SELECT r.seq AS seq, r.question AS question, r.texte AS texte, r.cree_le AS cree_le, (SELECT q.fiche AND NOT EXISTS (SELECT 1 FROM actions WHERE cle = 'fiche-' || q.id) FROM questions q WHERE q.id = r.question) AS fiche
     FROM reponses r WHERE r.appareil = ? AND r.seq > ? AND r.question NOT IN (SELECT id FROM questions WHERE genre IN ('mots', 'portrait')) ORDER BY r.seq LIMIT 20`,
  )
    .bind(device, after)
    .all<{ seq: number; question: string; texte: string; cree_le: string; fiche: number | null }>()
  return { reponses: results.map((r) => ({ seq: r.seq, question: r.question, text: r.texte, createdAt: r.cree_le, ...(r.fiche && { report: true }) })) }
}

// --- Côté Claude -----------------------------------------------------------

/** Prend la plus ancienne question en attente. Le portrait puis les mots de Jarvis passent après : personne n'attend devant l'écran, et les mots s'appuient sur le portrait. Une analyse en dernier. Deux sessions simultanées n'obtiennent jamais la même. */
export async function nextQuestion({ attendre }: { attendre: boolean }, env: Env): Promise<Content> {
  if (!attendre) {
    const found = await claim(env, true)
    if (found) return found
    const announced = await env.DB.prepare('SELECT id FROM ecoute WHERE annonce_le > ?').bind(ago(ANNOUNCED_MS)).first()
    if (!announced) return 'Aucune question en attente. Il n’y a rien à faire : termine.'
  } else {
    // L'étudiant lit déjà la réponse, mais sa fiche manque : elle passe avant la suite.
    const owed = await env.DB.prepare("SELECT q.id FROM questions q JOIN reponses r ON r.question = q.id WHERE q.fiche = 1 AND r.cree_le > ? AND NOT EXISTS (SELECT 1 FROM actions WHERE cle = 'fiche-' || q.id)").bind(ago(OWED_MS)).first<{ id: string }>()
    if (owed) return `La fiche de la demande ${owed.id} manque encore. Appelle remplir_fiche avec cet \`id\` ou, si la copie n’est pas corrigeable, repondre avec le même \`id\` et « sans_fiche ». Puis rappelle cet outil avec « attendre ».`
  }
  const end = Date.now() + LISTEN_MS
  let told = 0
  while (Date.now() < end) {
    if (Date.now() - told >= LISTENING_MS / 2) {
      told = Date.now()
      await listenUntil(new Date(told + LISTENING_MS).toISOString(), env)
    }
    const seen = await env.DB.prepare(
      `SELECT EXISTS (SELECT 1 FROM questions WHERE ${WAITING}) AS question,
         EXISTS (SELECT 1 FROM ecoute WHERE finie_le > COALESCE((SELECT MAX(cree_le) FROM questions WHERE genre = 'question'), '')) AS finie`,
    )
      .bind(...waitingSince())
      .first<{ question: number; finie: number }>()
    const found = seen!.question ? await claim(env, !attendre) : null
    // Fermée depuis la dernière phrase : plus personne n'écoutera la réponse.
    if (found || seen!.finie) {
      await listenUntil('', env)
      return found ?? 'L’étudiant est parti. Il n’y a rien à faire : termine.'
    }
    await new Promise((resolve) => setTimeout(resolve, LOOK_MS))
  }
  // L'écoute s'arrête avant le dernier regard : une question posée ensuite réveille Claude, aucune ne se perd.
  await listenUntil('', env)
  return (await claim(env, !attendre)) ?? 'Rien encore : l’étudiant écrit ou parle. Rappelle cet outil avec « attendre », quatre fois de suite au plus, puis termine.'
}

/** Demandes à prendre : sans réponse, récentes, et que personne n'a, ou plus, en main. */
const WAITING = "reponse_seq IS NULL AND cree_le > ? AND (pris_le IS NULL OR pris_le < CASE genre WHEN 'analyse' THEN ? ELSE ? END)"
const waitingSince = () => [ago(DAY_MS), ago(CLAIM_MS.analyse), ago(CLAIM_MS.question)]

/** `fresh` : première demande de cette session, qui n'a donc pas encore lu le dossier. */
async function claim(env: Env, fresh: boolean): Promise<Content | null> {
  const row = await env.DB.prepare(
    `UPDATE questions SET pris_le = ? WHERE id = (
       SELECT id FROM questions WHERE ${WAITING}
       ORDER BY CASE genre WHEN 'question' THEN 0 WHEN 'portrait' THEN 1 WHEN 'mots' THEN 2 ELSE 3 END, cree_le LIMIT 1
     ) RETURNING id, appareil, genre, fil, sujet, texte, photos, fiche, voix, cree_le`,
  )
    .bind(now(), ...waitingSince())
    .first<{ id: string; appareil: string; genre: 'question' | 'analyse' | 'mots' | 'portrait'; fil: string; sujet: string; texte: string; photos: number; fiche: number; voix: number; cree_le: string }>()
  if (!row) return null
  const { results } = await env.DB.prepare(
    `SELECT q.sujet AS sujet, q.texte AS question, r.texte AS reponse FROM questions q JOIN reponses r ON r.question = q.id
     WHERE q.appareil = ? AND q.fil = ? AND q.cree_le < ? AND q.cree_le > ? ORDER BY q.cree_le DESC LIMIT ?`,
  )
    .bind(row.appareil, row.fil, row.cree_le, ago(HISTORY_DAYS * DAY_MS), HISTORY)
    .all<{ sujet: string; question: string; reponse: string }>()
  const jpegs = await joinedPhotos(row.id, row.photos, env)
  const request = {
    id: row.id, type: row.genre, sujet: row.sujet || null, question: row.texte,
    ...(jpegs.length > 0 ? { photos_jointes: jpegs.length } : { photos_a_lire: row.photos }),
    ...(row.fiche && { fiche_attendue: true }), ...(row.voix && { voix: true }),
    // Le sujet n'est répété que s'il a changé.
    echanges_precedents: results.reverse().map((e) => ({ ...(e.sujet !== row.sujet && e.sujet && { sujet: e.sujet }), question: e.question, reponse: e.reponse })),
  }
  let text = JSON.stringify(request)
  if (fresh && row.genre === 'question' && row.fil === JARVIS_THREAD) {
    const whole = JSON.stringify({ ...request, dossier_lu: JSON.parse(await readDossier({}, env)) as object })
    if (whole.length <= MAX_JOINED_TEXT) text = whole
  }
  return { text, jpegs }
}

async function joinedPhotos(question: string, count: number, env: Env): Promise<string[]> {
  if (count === 0 || count > MAX_JOINED_PHOTOS) return []
  const { results } = await env.DB.prepare('SELECT contenu FROM photos WHERE question = ? ORDER BY numero').bind(question).all<{ contenu: string }>()
  const jpegs = results.map((r) => r.contenu)
  return jpegs.length === count && jpegs.reduce((sum, p) => sum + p.length, 0) <= MAX_JOINED_LENGTH ? jpegs : []
}

export async function readPhoto({ id, numero }: { id: string; numero: number }, env: Env): Promise<Content> {
  const row = await env.DB.prepare('SELECT contenu FROM photos WHERE question = ? AND numero = ?').bind(id, numero).first<{ contenu: string }>()
  if (!row) throw new HttpError(404, 'Photo introuvable, ou déjà effacée.')
  return { jpegs: [row.contenu] }
}

/** `sansFiche` : la réponse n'est pas corrigeable, aucune fiche ne suivra. */
export async function answer({ id, texte, sansFiche = false }: { id: string; texte: string; sansFiche?: boolean }, env: Env): Promise<string> {
  const question = await env.DB.prepare('SELECT appareil, fiche AND NOT EXISTS (SELECT 1 FROM actions WHERE cle = ?) AS fiche FROM questions WHERE id = ?').bind(reportKey(id), id).first<{ appareil: string; fiche: number }>()
  if (!question) throw new HttpError(404, 'Question introuvable.')
  const created = await env.DB.prepare('INSERT INTO reponses (question, appareil, texte, cree_le) VALUES (?, ?, ?, ?) ON CONFLICT (question) DO NOTHING RETURNING seq')
    .bind(id, question.appareil, texte, now())
    .first<{ seq: number }>()
  // Les photos ne servent plus. Répété à chaque appel, au cas où le premier aurait été interrompu ici.
  await env.DB.batch([
    env.DB.prepare('UPDATE questions SET reponse_seq = (SELECT seq FROM reponses WHERE question = ?), fiche = CASE WHEN ? THEN 0 ELSE fiche END WHERE id = ?').bind(id, Number(sansFiche), id),
    env.DB.prepare('DELETE FROM photos WHERE question = ?').bind(id),
  ])
  const owed = question.fiche && !sansFiche ? ' Il attend encore sa fiche : appelle remplir_fiche maintenant, avec le même `id`.' : ''
  return (created ? 'Réponse envoyée à l’étudiant.' : 'Cette question avait déjà une réponse : rien n’a été changé.') + owed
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
