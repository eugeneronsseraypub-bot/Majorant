/**
 * Relais de Majorant (Cloudflare Worker, offre gratuite).
 *
 *   Claude ── connecteur MCP ──> relais ──> file d'actions ──> Majorant sur l'iPhone
 *
 * Claude ne peut faire que ce que `tools` décrit. Majorant vient chercher les actions ;
 * chaque appareil signe ses requêtes avec une clé qui ne quitte pas son navigateur.
 */
import { z } from 'zod'
import { relayTaskSchema, signedText, type RelayAction } from '../../src/domain/relay'

/** Sous-ensemble de l'API D1 utilisé ici. */
interface Statement {
  bind(...values: unknown[]): Statement
  first<T>(): Promise<T | null>
  all<T>(): Promise<{ results: T[] }>
  run(): Promise<unknown>
}
export interface Env {
  DB: { prepare(sql: string): Statement }
  /** Sites autorisés à appeler le relais, séparés par des virgules. */
  ORIGINS: string
  /** Secrets Cloudflare, jamais dans le dépôt. */
  MCP_SECRET: string
  PAIRING_CODE: string
}

const MAX_DEVICES = 5
const MAX_ACTIONS_PER_DAY = 30
const MAX_CLOCK_SKEW_MS = 5 * 60_000
const PAGE_SIZE = 50
const MAX_BODY = 20_000

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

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
      if (url.pathname === '/actions' && request.method === 'GET') return reply(await pendingActions(request, url, env))
      if (url.pathname.startsWith('/mcp/') && (await same(url.pathname.slice(5), env.MCP_SECRET))) return await mcp(request, env)
      throw new HttpError(404, 'Introuvable.')
    } catch (cause) {
      if (cause instanceof HttpError) return reply({ erreur: cause.message }, cause.status)
      console.error(cause instanceof Error ? cause.message : 'erreur inconnue')
      return reply({ erreur: 'Le relais a rencontré une erreur.' }, 500)
    }
  },
}

// --- Appareils -------------------------------------------------------------

const pairingSchema = z.object({
  code: z.string().max(200),
  nom: z.string().trim().min(1).max(60),
  cle: z.object({ kty: z.literal('EC'), crv: z.literal('P-256'), x: z.string().max(60), y: z.string().max(60) }),
})

async function pair(request: Request, env: Env) {
  const input = pairingSchema.safeParse(await readJson(request))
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

async function authenticate(request: Request, url: URL, env: Env): Promise<string> {
  const refused = new HttpError(401, 'Appareil non reconnu.')
  const id = request.headers.get('x-appareil') ?? ''
  const timestamp = request.headers.get('x-date') ?? ''
  const device = await env.DB.prepare('SELECT cle FROM appareils WHERE id = ?').bind(id).first<{ cle: string }>()
  if (!device) throw refused
  if (!(Math.abs(Date.now() - Date.parse(timestamp)) <= MAX_CLOCK_SKEW_MS)) throw new HttpError(401, 'L’heure de l’appareil est incorrecte.')
  const key = await crypto.subtle.importKey('jwk', JSON.parse(device.cle) as JsonWebKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
  const text = new TextEncoder().encode(signedText(request.method, url.pathname + url.search, timestamp))
  const valid = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, fromHex(request.headers.get('x-signature') ?? ''), text)
  if (!valid) throw refused
  return id
}

/** Demander la suite après `n` confirme que l'appareil a bien enregistré tout ce qui précède. */
async function pendingActions(request: Request, url: URL, env: Env): Promise<{ actions: RelayAction[] }> {
  const after = Number(url.searchParams.get('apres'))
  if (!Number.isInteger(after) || after < 0) throw new HttpError(400, 'Position invalide.')
  const device = await authenticate(request, url, env)
  await env.DB.prepare('UPDATE appareils SET curseur = MAX(curseur, ?), vu_le = ? WHERE id = ?').bind(after, new Date().toISOString(), device).run()
  const { results } = await env.DB.prepare('SELECT seq, id, type, contenu, cree_le FROM actions WHERE seq > ? ORDER BY seq LIMIT ?').bind(after, PAGE_SIZE).all<ActionRow>()
  return { actions: results.map((r) => ({ id: r.id, seq: r.seq, createdAt: r.cree_le, type: r.type, task: JSON.parse(r.contenu) as RelayAction['task'] })) }
}

interface ActionRow {
  seq: number
  id: string
  type: 'creer_tache'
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

interface Tool {
  description: string
  input: z.ZodType
  readOnly: boolean
  run(input: never, env: Env): Promise<string>
}

const tools: Record<string, Tool> = {
  creer_tache: {
    description: 'Crée une tâche de travail dans Majorant, l’application de l’étudiant. Elle y apparaît à la prochaine ouverture de l’application avec du réseau.',
    input: createTaskInput,
    readOnly: false,
    run: createTask,
  },
  etat_du_relais: {
    description: 'Liste les dernières tâches envoyées et indique quels appareils les ont réellement reçues.',
    input: z.object({}),
    readOnly: true,
    run: relayState,
  },
}

async function createTask(input: z.infer<typeof createTaskInput>, env: Env): Promise<string> {
  const existing = () => env.DB.prepare('SELECT seq FROM actions WHERE cle = ?').bind(input.cle).first<{ seq: number }>()
  const known = await existing()
  if (known) return `Déjà enregistrée (n° ${known.seq}) : rien n’a été ajouté.`
  const now = new Date().toISOString()
  const day = now.slice(0, 10)
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM actions WHERE cree_le >= ?').bind(day).first<{ n: number }>()
  if ((count?.n ?? 0) >= MAX_ACTIONS_PER_DAY) throw new HttpError(429, `Limite de ${MAX_ACTIONS_PER_DAY} tâches par jour atteinte : rien n’a été ajouté.`)
  const task = relayTaskSchema.parse({
    title: input.titre,
    kind: input.type,
    estimatedMinutes: input.minutes,
    priority: input.priorite,
    plannedFor: input.a_faire_le,
    dueDate: input.pour_le,
    notes: input.notes,
  })
  await env.DB.prepare('INSERT INTO actions (id, cle, type, contenu, cree_le) VALUES (?, ?, ?, ?, ?) ON CONFLICT (cle) DO NOTHING')
    .bind(crypto.randomUUID(), input.cle, 'creer_tache', JSON.stringify(task), now)
    .run()
  return `Enregistrée (n° ${(await existing())!.seq}) : « ${task.title} ». Elle sera dans Majorant à sa prochaine ouverture avec du réseau. etat_du_relais dit quand elle est reçue.`
}

async function relayState(_input: unknown, env: Env): Promise<string> {
  const devices = (await env.DB.prepare('SELECT nom, curseur, vu_le FROM appareils ORDER BY cree_le').all<{ nom: string; curseur: number; vu_le: string | null }>()).results
  const actions = (await env.DB.prepare('SELECT seq, id, type, contenu, cree_le FROM actions ORDER BY seq DESC LIMIT 20').all<ActionRow>()).results
  return JSON.stringify({
    appareils: devices.map((d) => ({ nom: d.nom, derniere_connexion: d.vu_le })),
    taches: actions.map((a) => ({
      numero: a.seq,
      titre: (JSON.parse(a.contenu) as RelayAction['task']).title,
      envoyee_le: a.cree_le,
      recue_par: devices.filter((d) => d.curseur >= a.seq).map((d) => d.nom),
    })),
  })
}

// --- Protocole MCP, en JSON simple et sans session --------------------------

const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26']

async function mcp(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
  const message = (await readJson(request)) as { id?: string | number; method?: string; params?: Record<string, unknown> } | null
  const answer = (body: object) => Response.json({ jsonrpc: '2.0', id: message?.id ?? null, ...body })
  const failure = (code: number, text: string) => answer({ error: { code, message: text } })
  if (!message || typeof message.method !== 'string') return failure(-32600, 'Requête invalide.')
  // Une notification n'attend pas de réponse.
  if (message.id === undefined) return new Response(null, { status: 202 })

  switch (message.method) {
    case 'initialize': {
      const asked = message.params?.protocolVersion
      return answer({
        result: {
          protocolVersion: PROTOCOLS.find((v) => v === asked) ?? PROTOCOLS[0],
          capabilities: { tools: {} },
          serverInfo: { name: 'majorant', title: 'Majorant', version: '0.1.0' },
          instructions: 'Majorant est l’application de travail d’un étudiant en PCSI. Écris en français. N’invente ni date, ni échéance, ni consigne de professeur.',
        },
      })
    }
    case 'ping':
      return answer({ result: {} })
    case 'tools/list':
      return answer({
        result: {
          tools: Object.entries(tools).map(([name, tool]) => ({
            name,
            description: tool.description,
            inputSchema: z.toJSONSchema(tool.input, { io: 'input', unrepresentable: 'any' }),
            annotations: { readOnlyHint: tool.readOnly, destructiveHint: false, idempotentHint: true, openWorldHint: false },
          })),
        },
      })
    case 'tools/call': {
      const name = String(message.params?.name)
      const tool = Object.hasOwn(tools, name) ? tools[name] : undefined
      if (!tool) return failure(-32602, `Outil inconnu : ${name}`)
      const result = (text: string, isError: boolean) => answer({ result: { content: [{ type: 'text', text }], isError } })
      const input = tool.input.safeParse(message.params?.arguments ?? {})
      if (!input.success) return result(`Demande refusée, rien n’a été ajouté. ${z.prettifyError(input.error)}`, true)
      try {
        return result(await tool.run(input.data as never, env), false)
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

async function readJson(request: Request): Promise<unknown> {
  const text = await request.text()
  if (text.length > MAX_BODY) throw new HttpError(413, 'Demande trop longue.')
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** Compare des empreintes : la durée ne renseigne pas sur le secret. Un secret absent refuse tout. */
async function same(given: string, expected: string | undefined): Promise<boolean> {
  if (!expected || expected.length < 20) return false
  const digest = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  const [a, b] = await Promise.all([digest(given), digest(expected)])
  return a.reduce((difference, byte, i) => difference | (byte ^ b[i]!), 0) === 0
}

const fromHex = (hex: string) => new Uint8Array((hex.match(/^(?:[0-9a-f]{2})+$/) ? hex.match(/../g)! : []).map((pair) => parseInt(pair, 16)))
