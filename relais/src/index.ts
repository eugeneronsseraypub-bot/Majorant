/**
 * Relais de Majorant (Cloudflare Worker, offre gratuite).
 *
 *   Claude ── connecteur MCP ──> relais <── requêtes signées ── Majorant sur l'iPhone
 *                                  relais <── jeton de lecture ── widgets de l'iPhone
 *
 * Claude ne peut faire que ce que `tools` décrit. Majorant vient chercher les actions et les réponses ;
 * chaque appareil signe ses requêtes avec une clé qui ne quitte pas son navigateur.
 */
import { z } from 'zod'
import { MAX_AUDIO_LENGTH, MAX_PAGES, MAX_PHOTO_LENGTH, relayDeadlineSchema, relayExerciseSchema, relayFocusSchema, relayPathwaySchema, relayTaskSchema, signedText, type RelayAction } from '../../src/domain/relay'
import { answer, answersAfter, ask, endConversation, nextQuestion, prepare, purgeChat, readPhoto, storePhoto } from './chat'
import { transcribe } from './dictation'
import { forget, MAX_DOSSIER, memories, memoryInput, readDossier, remember, saveDossier } from './dossier'
import { HttpError, parseJson, readText, same, sha256, toHex, type Content, type Env } from './common'
import { oauth, purgeTokens, refuseMcp } from './oauth'
import { latestPortrait, portraitInput, writePortrait } from './portrait'
import { proposalInput, proposalOf, propose } from './proposals'
import { reminderKey, saveReminder, sendReminders, stopReminder, testReminder } from './reminders'
import { reportInput, reportKey, reportOf } from './report'
import { createWidgetToken, readWidgets, stopWidgets, widgetState } from './widgets'
import { latestWords, wordsInput, writeWords } from './words'

const MAX_DEVICES = 5
/** Le planning de DS et de khôlles d'une année tient dans une journée. */
const MAX_ACTIONS_PER_DAY = 80
const MAX_CLOCK_SKEW_MS = 5 * 60_000
const PAGE_SIZE = 50
const MAX_BODY = 20_000
/** Un lot d'analyse contient des énoncés et des corrigés complets. */
const MAX_MCP_BODY = 250_000
const PURGE_CRON = '17 3 * * *'

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const origin = request.headers.get('Origin')
    const allowed = origin !== null && env.ORIGINS.split(',').includes(origin)
    const cors: Record<string, string> = allowed
      ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'content-type,x-appareil,x-date,x-signature', 'Access-Control-Allow-Methods': 'GET,POST', 'Access-Control-Max-Age': '86400', Vary: 'Origin' }
      : {}
    const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { ...cors, 'Cache-Control': 'no-store' } })
    try {
      if (request.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers: cors })
      if (url.pathname === '/appairage' && request.method === 'POST') return reply(await pair(request, env))
      if (url.pathname === '/actions' && request.method === 'GET') return reply(await pendingActions(await authenticate(request, url, env), position(url), env))
      if (url.pathname === '/reponses' && request.method === 'GET') return reply(await answersAfter(position(url), await authenticate(request, url, env), env))
      if (url.pathname === '/questions' && request.method === 'POST') {
        const body = await readText(request, MAX_BODY)
        return reply(await ask(parseJson(body), await authenticate(request, url, env, body), env))
      }
      if (url.pathname === '/reveil' && request.method === 'POST') {
        await authenticate(request, url, env, await readText(request, 200))
        return reply(await prepare(env))
      }
      if (url.pathname === '/dictee' && request.method === 'POST') {
        const body = await readText(request, MAX_AUDIO_LENGTH)
        await authenticate(request, url, env, body)
        return reply(await transcribe(body, env))
      }
      if (url.pathname === '/conversation/fin' && request.method === 'POST') {
        await authenticate(request, url, env, await readText(request, 200))
        return reply(await endConversation(env))
      }
      const proposal = /^\/propositions\/([0-9a-f-]{36})$/.exec(url.pathname)
      if (proposal && request.method === 'GET') return reply(await proposalOf(proposal[1]!, await authenticate(request, url, env), env))
      if (url.pathname === '/rappels' && request.method === 'GET') {
        await authenticate(request, url, env)
        return reply(reminderKey(env))
      }
      if (/^\/rappels(?:\/|$)/.test(url.pathname) && request.method === 'POST') {
        const body = await readText(request, MAX_BODY)
        const device = await authenticate(request, url, env, body)
        if (url.pathname === '/rappels') return reply(await saveReminder(parseJson(body), device, env))
        if (url.pathname === '/rappels/essai') return reply(await testReminder(device, env))
        if (url.pathname === '/rappels/arret') return reply(await stopReminder(device, env))
      }
      if (url.pathname === '/dossier' && request.method === 'POST') {
        const body = await readText(request, MAX_DOSSIER)
        return reply(await saveDossier(body, await authenticate(request, url, env, body), env))
      }
      if (url.pathname === '/mots' && request.method === 'GET') return reply(await latestWords(await authenticate(request, url, env), env))
      if (url.pathname === '/portrait' && request.method === 'GET') return reply(await latestPortrait(await authenticate(request, url, env), env))
      if (url.pathname === '/souvenirs' && request.method === 'GET') {
        await authenticate(request, url, env)
        return reply({ souvenirs: await memories(env) })
      }
      if (url.pathname === '/souvenirs/oubli' && request.method === 'POST') {
        const body = await readText(request, 200)
        await authenticate(request, url, env, body)
        const id = z.object({ id: z.string().max(60) }).safeParse(parseJson(body))
        if (!id.success) throw new HttpError(400, 'Souvenir invalide.')
        return reply({ message: await forget(id.data.id, env) })
      }
      // Lu par l'app Scriptable avec son propre jeton : aucun navigateur n'appelle cette adresse.
      if (url.pathname === '/widget' && request.method === 'GET') return reply(await readWidgets(request, env))
      if (url.pathname === '/widgets' && request.method === 'GET') return reply(await widgetState(await authenticate(request, url, env), env))
      if (/^\/widgets(?:\/arret)?$/.test(url.pathname) && request.method === 'POST') {
        const device = await authenticate(request, url, env, await readText(request, 200))
        return reply(await (url.pathname === '/widgets' ? createWidgetToken : stopWidgets)(device, env))
      }
      const photo = /^\/photos\/([^/]+)\/(\d{1,2})$/.exec(url.pathname)
      if (photo && request.method === 'POST') {
        const body = await readText(request, MAX_PHOTO_LENGTH)
        await storePhoto(photo[1]!, Number(photo[2]), body, await authenticate(request, url, env, body), env)
        return reply({})
      }
      if (url.pathname === '/mcp') return (await refuseMcp(request, url, env)) ?? (await mcp(request, env))
      const connection = await oauth(request, url, env)
      if (connection) return connection
      throw new HttpError(404, 'Introuvable.')
    } catch (cause) {
      if (cause instanceof HttpError) return reply({ erreur: cause.message }, cause.status)
      console.error(cause instanceof Error ? cause.message : 'erreur inconnue')
      return reply({ erreur: 'Le relais a rencontré une erreur.' }, 500)
    }
  },
  /** Notification du soir et ménage quotidien, voir « triggers » dans wrangler.jsonc. */
  async scheduled(event: { cron: string }, env: Env): Promise<void> {
    if (event.cron !== PURGE_CRON) return sendReminders(env)
    await purgeChat(env)
    await purgeTokens(env)
  },
}

// --- Appareils -------------------------------------------------------------

const pairingSchema = z.object({
  code: z.string().max(200),
  nom: z.string().trim().min(1).max(60),
  cle: z.object({ kty: z.literal('EC'), crv: z.literal('P-256'), x: z.string().max(60), y: z.string().max(60) }),
})

async function pair(request: Request, env: Env) {
  const input = pairingSchema.safeParse(parseJson(await readText(request, MAX_BODY)))
  if (!input.success) throw new HttpError(400, 'Demande de connexion incomplète.')
  if (!(await same(input.data.code, env.PAIRING_CODE))) throw new HttpError(403, 'Code de connexion incorrect.')
  const id = crypto.randomUUID()
  // Limite vérifiée dans l'insertion elle-même : deux demandes simultanées ne la dépassent pas.
  await env.DB.prepare('INSERT INTO appareils (id, nom, cle, curseur, cree_le) SELECT ?, ?, ?, 0, ? WHERE (SELECT COUNT(*) FROM appareils) < ?')
    .bind(id, input.data.nom, JSON.stringify(input.data.cle), new Date().toISOString(), MAX_DEVICES)
    .run()
  if (!(await env.DB.prepare('SELECT id FROM appareils WHERE id = ?').bind(id).first())) throw new HttpError(409, `Déjà ${MAX_DEVICES} appareils connectés.`)
  return { appareil: id }
}

/** Renvoie l'appareil qui a signé la requête, contenu compris. */
async function authenticate(request: Request, url: URL, env: Env, body = ''): Promise<string> {
  const refused = new HttpError(401, 'Appareil non reconnu.')
  const id = request.headers.get('x-appareil') ?? ''
  const timestamp = request.headers.get('x-date') ?? ''
  const device = await env.DB.prepare('SELECT cle FROM appareils WHERE id = ?').bind(id).first<{ cle: string }>()
  if (!device) throw refused
  if (!(Math.abs(Date.now() - Date.parse(timestamp)) <= MAX_CLOCK_SKEW_MS)) throw new HttpError(401, 'L’heure de l’appareil est incorrecte.')
  const key = await crypto.subtle.importKey('jwk', JSON.parse(device.cle) as JsonWebKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
  const text = new TextEncoder().encode(signedText(request.method, url.pathname + url.search, timestamp, body && toHex(await sha256(body))))
  const valid = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, fromHex(request.headers.get('x-signature') ?? ''), text)
  if (!valid) throw refused
  return id
}

function position(url: URL): number {
  const after = Number(url.searchParams.get('apres'))
  if (!Number.isInteger(after) || after < 0) throw new HttpError(400, 'Position invalide.')
  return after
}

/** Demander la suite après `n` confirme que l'appareil a bien enregistré tout ce qui précède. */
async function pendingActions(device: string, after: number, env: Env): Promise<{ actions: RelayAction[] }> {
  await env.DB.prepare('UPDATE appareils SET curseur = MAX(curseur, ?), vu_le = ? WHERE id = ?').bind(after, new Date().toISOString(), device).run()
  const { results } = await env.DB.prepare('SELECT seq, id, type, contenu, cree_le FROM actions WHERE seq > ? ORDER BY seq LIMIT ?').bind(after, PAGE_SIZE).all<ActionRow>()
  return { actions: results.map((r) => ({ id: r.id, seq: r.seq, createdAt: r.cree_le, type: r.type, [contentField[r.type]]: JSON.parse(r.contenu) as object }) as RelayAction) }
}

const contentField = { creer_tache: 'task', creer_echeance: 'deadline', regler_parcours: 'pathway', lister_exercice: 'exercise', choisir_matiere: 'focus', remplir_fiche: 'report' } as const

interface ActionRow {
  seq: number
  id: string
  type: RelayAction['type']
  contenu: string
  cree_le: string
}

// --- Actions offertes à Claude ---------------------------------------------

const createTaskInput = z.object({
  titre: relayTaskSchema.shape.title.describe('Action concrète et courte, en français, par exemple « TD 8, exercices 3 et 4 ».'),
  type: relayTaskSchema.shape.kind.describe('Nature du travail. « colle » désigne une khôlle.').default('autre'),
  minutes: relayTaskSchema.shape.estimatedMinutes.describe('Durée estimée.'),
  priorite: relayTaskSchema.shape.priority.default('normale'),
  a_faire_le: relayTaskSchema.shape.plannedFor.describe('Jour prévu pour travailler, AAAA-MM-JJ.').default(null),
  pour_le: relayTaskSchema.shape.dueDate.describe('Date limite réelle, AAAA-MM-JJ. Laisser vide s’il n’y en a pas : ne jamais en inventer.').default(null),
  notes: z.string().max(900).default(''),
  cle: z.string().min(1).max(100).describe('Identifiant stable de cette demande, par exemple « plan-2027-01-04-1 ». Le même appel répété ne crée alors qu’une tâche.'),
})

const createDeadlineInput = z.object({
  titre: relayDeadlineSchema.shape.title.describe('Par exemple « DS n°4 de mathématiques » ou « Khôlle de physique ».'),
  type: relayDeadlineSchema.shape.kind.describe('« ds » pour un devoir surveillé ou un DST, « colle » pour une khôlle.'),
  date: relayDeadlineSchema.shape.date.describe('AAAA-MM-JJ, telle que donnée par l’étudiant. Ne jamais la deviner.'),
  heure: relayDeadlineSchema.shape.time.describe('HH:MM, vide si elle n’est pas connue.').default(null),
  matiere: relayDeadlineSchema.shape.subject.describe('Nom de la matière, comme dans Majorant : Mathématiques, Physique, Chimie, etc.').default(''),
  chapitres: relayDeadlineSchema.shape.chapters.describe('Titres des chapitres au programme, seulement s’ils sont connus.').default([]),
  notes: z.string().max(900).default(''),
  cle: z.string().min(1).max(100).describe('Identifiant stable, par exemple « ds-maths-2027-01-16 ». Le même appel répété ne crée qu’une échéance.'),
})

const pathwayInput = z.object({
  matiere: relayPathwaySchema.shape.subject.describe('Nom de la matière, comme dans `parcours` du dossier.'),
  premier_a_apprendre: relayPathwaySchema.shape.first.describe('Titre exact, pris dans `parcours`, du premier chapitre qu’il ne connaît pas encore : tous ceux d’avant deviennent « connus ». Vide s’il connaît tout ce qui a été vu en classe.').default(''),
  dernier_vu: relayPathwaySchema.shape.last.describe('Titre exact du dernier chapitre vu en classe. Vide : le dernier de la matière.').default(''),
  cle: z.string().min(1).max(100).describe('Identifiant de cette demande, différent à chaque nouveau réglage, par exemple « parcours-maths-2027-01-04 ».'),
})

const listExerciseInput = z.object({
  titre: relayExerciseSchema.shape.title.describe('Exercice déjà dans Majorant : son titre exact, pris dans le dossier ou dans `sujet`. Nouvel exercice : un titre court et précis, sans formule, qui dit ce qu’on y fait.'),
  chapitre: relayExerciseSchema.shape.chapter.describe('Titre exact du chapitre, pris dans le dossier ou dans `sujet`. Obligatoire pour un nouvel exercice.').default(''),
  competence: relayExerciseSchema.shape.skill.describe('Intitulé exact de la compétence travaillée, pris dans le dossier ou dans `sujet` : sans elle, l’exercice ne fait progresser aucun niveau.').default(''),
  enonce: relayExerciseSchema.shape.statement.describe('Vide pour un exercice déjà dans Majorant. Sinon l’énoncé complet : données, valeurs et questions, lisible sans la discussion. Formules en LaTeX entre $.').default(''),
  corrige: relayExerciseSchema.shape.solution.describe('Corrigé détaillé d’un nouvel exercice, refait et vérifié. L’étudiant ne le voit que s’il le demande.').default(''),
  etape: relayExerciseSchema.shape.stage.describe('Difficulté d’un nouvel exercice.').default('application'),
  minutes: relayExerciseSchema.shape.minutes.describe('Durée visée d’un nouvel exercice.').default(15),
  question: relayExerciseSchema.shape.question.describe('L’`id` de la demande à laquelle tu réponds : l’exercice s’affiche alors sous ta réponse.').default(''),
  cle: z.string().min(1).max(100).describe('Identifiant de cet ajout, par exemple l’`id` de la demande suivi de « -1 ». Le même appel répété n’ajoute rien.'),
})

const focusInput = z.object({
  matiere: relayFocusSchema.shape.subject.describe('Nom de la matière, comme dans le dossier. Vide : revenir à l’ordre habituel.').default(''),
  cle: z.string().min(1).max(100).describe('Identifiant de cette demande, par exemple l’`id` de la question suivi de « -matiere ».'),
})

interface Tool {
  description: string
  input: z.ZodType
  readOnly: boolean
  run(input: never, env: Env): Promise<Content>
}

const tools: Record<string, Tool> = {
  creer_tache: {
    description: 'Crée une tâche de travail dans Majorant, l’application de l’étudiant. Elle y apparaît à la prochaine ouverture de l’application avec du réseau.',
    input: createTaskInput,
    readOnly: false,
    run: createTask,
  },
  creer_echeance: {
    description: 'Ajoute un devoir surveillé, une khôlle ou un devoir à rendre dans Majorant. Le programme de travail de chaque soir s’adapte alors à cette date. Uniquement des dates données par l’étudiant.',
    input: createDeadlineInput,
    readOnly: false,
    run: createDeadline,
  },
  regler_parcours: {
    description: 'Règle le point de départ d’une matière dans Majorant : les chapitres d’avant sont notés « connus », ceux d’après sont appris dans l’ordre. Uniquement quand l’étudiant dit lui-même où il en est. Ne change aucun niveau et n’efface rien ; il peut le modifier dans la page de la matière.',
    input: pathwayInput,
    readOnly: false,
    run: setPathway,
  },
  mettre_dans_la_liste: {
    description: 'Met un exercice en haut de la liste à faire de l’étudiant, celle de son accueil. Soit un exercice déjà dans Majorant, par son titre exact ; soit un nouvel exercice que tu écris, avec énoncé et corrigé. C’est le seul moyen pour qu’il retrouve un exercice que tu proposes : ce qui reste écrit dans une réponse se perd. À appeler avant « repondre ».',
    input: listExerciseInput,
    readOnly: false,
    run: listExercise,
  },
  matiere_du_jour: {
    description: 'Fait passer une matière en premier dans la liste d’aujourd’hui, quand l’étudiant dit ce qu’il veut travailler. Ne vaut que pour ce jour et n’efface rien.',
    input: focusInput,
    readOnly: false,
    run: setFocus,
  },
  remplir_fiche: {
    description: 'Remplit la fiche d’un exercice que l’étudiant vient de t’envoyer : résultat, cause de l’erreur, ce qui n’a pas marché, ce qu’il fallait faire. Majorant enregistre l’essai et range l’erreur dans son carnet ; il peut corriger la fiche. Une fiche par réponse. L’exercice peut arriver en plusieurs envois : après ton indice, il ne renvoie souvent que la question ratée, depuis l’exercice ou par une simple photo dans la discussion. Ce qui était juste est acquis (« sujet » ou « echanges_precedents » le disent) : corrige seulement ce qu’il envoie, ne réclame jamais une question déjà juste, dis-lui en une phrase où il en est, puis remplis de nouveau la fiche avec le verdict de chaque question. Seulement après avoir refait l’exercice toi-même. À appeler juste après « repondre » : il lit ta correction pendant que tu la remplis.',
    input: reportInput,
    readOnly: false,
    run: fillReport,
  },
  etat_du_relais: {
    description: 'Liste les dernières tâches, échéances et réglages envoyés et indique quels appareils les ont réellement reçues.',
    input: z.object({}),
    readOnly: true,
    run: relayState,
  },
  lire_dossier: {
    description: 'Lit le dossier de l’étudiant, envoyé par son application à chaque changement : chapitres, compétences et niveaux, essais récents, erreurs, échéances, emploi du temps, programme du jour et séances notées. Joint ce que tu as retenu de lui. Ce qui n’y figure pas est inconnu : ne déduis jamais qu’il n’a pas travaillé.',
    input: z.object({}),
    readOnly: true,
    run: readDossier,
  },
  retenir: {
    description: 'Retient durablement un fait utile sur l’étudiant, qu’il a dit ou que montrent ses résultats : objectif, habitude, difficulté, réussite, préférence, résultat de DS. Une phrase courte et datée si utile. Avec « id », remplace un souvenir devenu faux. L’étudiant voit et peut effacer chaque souvenir.',
    input: memoryInput,
    readOnly: false,
    run: remember,
  },
  oublier: {
    description: 'Efface un souvenir devenu faux ou inutile.',
    input: z.object({ id: z.string().max(60) }),
    readOnly: false,
    run: (input: { id: string }, env: Env) => forget(input.id, env),
  },
  prochaine_question: {
    description: 'Prend la plus ancienne demande de l’étudiant encore sans réponse, avec les échanges précédents de la même conversation. « type » vaut « question », « analyse » (relever le contenu d’un cours ou d’un TD), « mots » (écrire ce que Jarvis dira ces jours-ci) ou « portrait » (dire ce que Jarvis a compris de lui). Chaque demande prise doit finir par « repondre », par « ecrire_mots » pour « mots », ou par « ecrire_portrait » pour « portrait ». « fiche_attendue » : c’est la réponse à un exercice, appelle « repondre », puis « remplir_fiche ». « photos_jointes » : les photos sont sous la demande, inutile de les relire. « dossier_lu » : le dossier est déjà là. « voix » : il a parlé et écoutera ta réponse. Si l’étudiant est en train d’écrire, l’outil patiente jusqu’à 25 secondes.',
    input: z.object({ attendre: z.boolean().default(false).describe('Attend jusqu’à 25 secondes que l’étudiant parle ou envoie sa question. Seulement pendant une conversation à voix haute, ou quand cet outil le demande.') }),
    readOnly: false,
    run: nextQuestion,
  },
  lire_photo: {
    description: 'Montre une photo jointe à une demande : copie manuscrite, page de cours ou de TD. Les lire toutes, de 1 à photos_a_lire, avant de répondre.',
    input: z.object({ id: z.string().max(60), numero: z.number().int().min(1).max(MAX_PAGES) }),
    readOnly: true,
    run: readPhoto,
  },
  proposer_contenu: {
    description: 'Pour une demande de type « analyse » : enregistre par lots les points de cours, les compétences et les exercices relevés. L’étudiant les relit avant de les ajouter. Terminer ensuite par « repondre ».',
    input: proposalInput,
    readOnly: false,
    run: propose,
  },
  ecrire_mots: {
    description: 'Pour une demande de type « mots » : enregistre ce que Jarvis dira à l’étudiant ces jours-ci, à l’accueil, dans les notifications et sous la citation du widget. Refusé si un texte reprend ses confidences mot pour mot.',
    input: wordsInput,
    readOnly: false,
    run: writeWords,
  },
  ecrire_portrait: {
    description: 'Pour une demande de type « portrait » : enregistre ce que Jarvis a compris de l’étudiant, d’après son dossier. L’étudiant le lit, le corrige et peut l’effacer. Refusé si un texte reprend ses confidences mot pour mot.',
    input: portraitInput,
    readOnly: false,
    run: writePortrait,
  },
  repondre: {
    description: 'Envoie la réponse à l’étudiant dans Majorant. Une seule réponse par question ; les photos sont alors effacées du relais.',
    input: z.object({
      id: z.string().max(60),
      texte: z.string().trim().min(1).max(8000).describe('Texte simple, sans Markdown. Toute expression mathématique en LaTeX : $u_n \\le 2$ dans une phrase, $$u_{n+1} = \\sqrt{2 + u_n}$$ sur sa propre ligne.'),
      sans_fiche: z.string().max(300).default('').describe('Seulement si « fiche_attendue » et que tu ne peux pas corriger : photo illisible, réponse absente. Dis pourquoi ; aucune fiche ne sera remplie.'),
    }),
    readOnly: false,
    run: answerQuestion,
  },
}

async function answerQuestion({ sans_fiche, ...input }: { id: string; texte: string; sans_fiche: string }, env: Env): Promise<string> {
  const asked = await env.DB.prepare('SELECT genre FROM questions WHERE id = ?').bind(input.id).first<{ genre: string }>()
  if (asked?.genre === 'mots') throw new HttpError(400, 'Cette demande attend les mots de Jarvis : utilise ecrire_mots.')
  if (asked?.genre === 'portrait') throw new HttpError(400, 'Cette demande attend un portrait : utilise ecrire_portrait.')
  return answer({ ...input, sansFiche: sans_fiche.trim() !== '' }, env)
}

async function fillReport(input: z.infer<typeof reportInput>, env: Env): Promise<string> {
  return addAction('remplir_fiche', reportKey(input.id), await reportOf(input, env), env)
}

function createTask(input: z.infer<typeof createTaskInput>, env: Env): Promise<string> {
  const task = relayTaskSchema.parse({
    title: input.titre,
    kind: input.type,
    estimatedMinutes: input.minutes,
    priority: input.priorite,
    plannedFor: input.a_faire_le,
    dueDate: input.pour_le,
    notes: input.notes,
  })
  return addAction('creer_tache', input.cle, task, env)
}

function createDeadline(input: z.infer<typeof createDeadlineInput>, env: Env): Promise<string> {
  const deadline = relayDeadlineSchema.parse({
    title: input.titre,
    kind: input.type,
    date: input.date,
    time: input.heure,
    subject: input.matiere,
    chapters: input.chapitres,
    notes: input.notes,
  })
  return addAction('creer_echeance', input.cle, deadline, env)
}

function setPathway(input: z.infer<typeof pathwayInput>, env: Env): Promise<string> {
  const pathway = relayPathwaySchema.parse({
    title: `${input.matiere} : ${input.premier_a_apprendre ? `à partir de « ${input.premier_a_apprendre} »` : 'tout est connu'}`,
    subject: input.matiere,
    first: input.premier_a_apprendre,
    last: input.dernier_vu,
  })
  return addAction('regler_parcours', input.cle, pathway, env)
}

async function listExercise({ titre, chapitre, competence, enonce, corrige, etape, minutes, question, cle }: z.infer<typeof listExerciseInput>, env: Env): Promise<string> {
  if (enonce && !corrige) throw new HttpError(400, 'Nouvel exercice sans corrigé : rien n’a été ajouté. Résous-le d’abord.')
  if (enonce && !chapitre && !competence) throw new HttpError(400, 'Nouvel exercice sans chapitre ni compétence : rien n’a été ajouté.')
  const exercise = relayExerciseSchema.parse({ title: titre, chapter: chapitre, skill: competence, statement: enonce, solution: corrige, stage: etape, minutes, question })
  return addAction('lister_exercice', cle, exercise, env)
}

function setFocus({ matiere, cle }: z.infer<typeof focusInput>, env: Env): Promise<string> {
  return addAction('choisir_matiere', cle, relayFocusSchema.parse({ title: matiere ? `${matiere} en premier aujourd’hui` : 'Ordre habituel de la liste', subject: matiere }), env)
}

async function addAction(type: RelayAction['type'], key: string, content: { title: string }, env: Env): Promise<string> {
  const existing = () => env.DB.prepare('SELECT seq FROM actions WHERE cle = ?').bind(key).first<{ seq: number }>()
  const known = await existing()
  if (known) return `Déjà enregistrée (n° ${known.seq}) : rien n’a été ajouté.`
  const now = new Date().toISOString()
  const day = now.slice(0, 10)
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM actions WHERE cree_le >= ?').bind(day).first<{ n: number }>()
  if ((count?.n ?? 0) >= MAX_ACTIONS_PER_DAY) throw new HttpError(429, `Limite de ${MAX_ACTIONS_PER_DAY} ajouts par jour atteinte : rien n’a été ajouté.`)
  await env.DB.prepare('INSERT INTO actions (id, cle, type, contenu, cree_le) VALUES (?, ?, ?, ?, ?) ON CONFLICT (cle) DO NOTHING')
    .bind(crypto.randomUUID(), key, type, JSON.stringify(content), now)
    .run()
  return `Enregistrée (n° ${(await existing())!.seq}) : « ${content.title} ». Elle sera dans Majorant à sa prochaine ouverture avec du réseau. etat_du_relais dit quand elle est reçue.`
}

async function relayState(_input: unknown, env: Env): Promise<string> {
  const devices = (await env.DB.prepare('SELECT nom, curseur, vu_le FROM appareils ORDER BY cree_le').all<{ nom: string; curseur: number; vu_le: string | null }>()).results
  const actions = (await env.DB.prepare('SELECT seq, id, type, contenu, cree_le FROM actions ORDER BY seq DESC LIMIT 20').all<ActionRow>()).results
  return JSON.stringify({
    appareils: devices.map((d) => ({ nom: d.nom, derniere_connexion: d.vu_le })),
    taches: actions.map((a) => ({
      numero: a.seq,
      titre: (JSON.parse(a.contenu) as { title: string }).title,
      envoyee_le: a.cree_le,
      recue_par: devices.filter((d) => d.curseur >= a.seq).map((d) => d.nom),
    })),
  })
}

// --- Protocole MCP, en JSON simple et sans session --------------------------

const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26']

async function mcp(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
  const message = parseJson(await readText(request, MAX_MCP_BODY)) as { id?: string | number; method?: string; params?: Record<string, unknown> } | null
  const reply = (body: object) => Response.json({ jsonrpc: '2.0', id: message?.id ?? null, ...body })
  const failure = (code: number, text: string) => reply({ error: { code, message: text } })
  if (!message || typeof message.method !== 'string') return failure(-32600, 'Requête invalide.')
  // Une notification n'attend pas de réponse.
  if (message.id === undefined) return new Response(null, { status: 202 })

  switch (message.method) {
    case 'initialize': {
      const asked = message.params?.protocolVersion
      return reply({
        result: {
          protocolVersion: PROTOCOLS.find((v) => v === asked) ?? PROTOCOLS[0],
          capabilities: { tools: {} },
          serverInfo: { name: 'majorant', title: 'Majorant', version: '0.3.0' },
          instructions: 'Majorant est l’application de travail d’un étudiant en PCSI. Écris en français. N’invente ni date, ni échéance, ni consigne de professeur.',
        },
      })
    }
    case 'ping':
      return reply({ result: {} })
    case 'tools/list':
      return reply({
        result: {
          tools: Object.entries(tools).map(([name, tool]) => ({
            name,
            description: tool.description,
            inputSchema: z.toJSONSchema(tool.input, { io: 'input', unrepresentable: 'any' }),
            annotations: { readOnlyHint: tool.readOnly, destructiveHint: false, idempotentHint: name !== 'prochaine_question', openWorldHint: false },
          })),
        },
      })
    case 'tools/call': {
      const name = String(message.params?.name)
      const tool = Object.hasOwn(tools, name) ? tools[name] : undefined
      if (!tool) return failure(-32602, `Outil inconnu : ${name}`)
      const result = (text: string, isError: boolean) => reply({ result: { content: [{ type: 'text', text }], isError } })
      const input = tool.input.safeParse(message.params?.arguments ?? {})
      if (!input.success) return result(`Demande refusée, rien n’a été enregistré. ${z.prettifyError(input.error)}`, true)
      try {
        const output = await tool.run(input.data as never, env)
        if (typeof output === 'string') return result(output, false)
        const { text, jpegs } = output
        return reply({ result: { content: [...(text ? [{ type: 'text', text }] : []), ...jpegs.map((data) => ({ type: 'image', data, mimeType: 'image/jpeg' }))], isError: false } })
      } catch (cause) {
        if (cause instanceof HttpError) return result(cause.message, true)
        throw cause
      }
    }
    default:
      return failure(-32601, `Méthode inconnue : ${message.method}`)
  }
}

// --- Outils ----------------------------------------------------------------

const fromHex = (hex: string) => new Uint8Array((hex.match(/^(?:[0-9a-f]{2})+$/) ? hex.match(/../g)! : []).map((pair) => parseInt(pair, 16)))
