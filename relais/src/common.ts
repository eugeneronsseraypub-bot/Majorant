/** Sous-ensemble de l'API D1 utilisé ici. */
export interface Statement {
  bind(...values: unknown[]): Statement
  first<T>(): Promise<T | null>
  all<T>(): Promise<{ results: T[] }>
  run(): Promise<unknown>
}
export interface Env {
  DB: { prepare(sql: string): Statement; batch(statements: Statement[]): Promise<unknown> }
  /** Sites autorisés à appeler le relais, séparés par des virgules. */
  ORIGINS: string
  /** Adresses de retour autorisées pour le connecteur : celles de Claude, et aucune autre. */
  OAUTH_REDIRECTS: string
  /** Secrets Cloudflare, jamais dans le dépôt. */
  PAIRING_CODE: string
  /** Adresse et jeton qui réveillent Claude. Absents : le chat est désactivé. */
  ROUTINE_URL?: string
  ROUTINE_TOKEN?: string
  /** Clé privée P-256 (JWK) qui signe les notifications. Absente : elles sont désactivées. */
  VAPID_KEY?: string
  /** Transcription de la dictée, sur l'offre gratuite de Cloudflare. Absente : la dictée répond qu'elle n'est pas activée. */
  AI?: { run(model: string, input: object): Promise<{ text?: string }> }
}

/** Ce qu'un outil rend à Claude : un texte, des photos, ou les deux ensemble. */
export type Content = string | { text?: string; jpegs: string[] }

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

export async function readText(request: Request, limit: number): Promise<string> {
  if (Number(request.headers.get('content-length')) > limit * 4) throw new HttpError(413, 'Demande trop longue.')
  const text = await request.text()
  if (text.length > limit) throw new HttpError(413, 'Demande trop longue.')
  return text
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

export const toHex = (data: Uint8Array) => Array.from(data, (b) => b.toString(16).padStart(2, '0')).join('')
export const sha256 = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))

/** Compare des empreintes : la durée ne renseigne pas sur le secret. Un secret absent refuse tout. */
export async function same(given: string, expected: string | undefined): Promise<boolean> {
  if (!expected || expected.length < 20) return false
  const [a, b] = await Promise.all([sha256(given), sha256(expected)])
  return a.reduce((difference, byte, i) => difference | (byte ^ b[i]!), 0) === 0
}
