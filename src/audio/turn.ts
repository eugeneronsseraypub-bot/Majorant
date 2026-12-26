/** Repère quand l'étudiant a commencé puis fini de parler, d'après le volume seulement. Fonction pure. */
export type TurnState = 'attente' | 'parole' | 'fin'

/** Un temps de réflexion au milieu d'une phrase ne doit pas l'interrompre. */
export const QUIET_MS = 1800
/** En dessous, c'est un bruit : une chaise, un stylo posé. */
const MIN_SPEECH_MS = 250
export const MAX_TURN_MS = 90_000
const MIN_LEVEL = 0.012
/** La voix dépasse nettement le bruit de fond. */
const OVER_NOISE = 3
/** Même en parlant vite, on reprend son souffle : le moment le plus calme donne le bruit de la pièce. */
const NOISE_WINDOW_MS = 5000

export function createTurn(): { feed(level: number, now: number): TurnState } {
  let recent: { level: number; at: number }[] = []
  let spoken = 0
  let lastVoice: number | null = null
  let started: number | null = null
  let previous: number | null = null
  return {
    feed(level, now) {
      const elapsed = previous === null ? 0 : now - previous
      previous = now
      started ??= now
      recent = [...recent.filter((r) => now - r.at < NOISE_WINDOW_MS), { level, at: now }]
      const noise = Math.min(...recent.map((r) => r.level))
      if (level > Math.max(MIN_LEVEL, noise * OVER_NOISE)) {
        spoken += elapsed
        lastVoice = now
      } else if (spoken < MIN_SPEECH_MS && lastVoice !== null && now - lastVoice > QUIET_MS) {
        spoken = 0
        lastVoice = null
      }
      if (spoken < MIN_SPEECH_MS) return 'attente'
      return now - lastVoice! > QUIET_MS || now - started > MAX_TURN_MS ? 'fin' : 'parole'
    },
  }
}
