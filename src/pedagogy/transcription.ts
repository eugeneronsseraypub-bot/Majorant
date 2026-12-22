/** Ce que Claude a lu dans une page manuscrite, et ce que l'étudiant doit comparer avant que cela entre dans son cours. */
import type { RelayProposal } from '../domain/relay'

/** Claude écrit cette marque à la place exacte d'un passage qu'il n'arrive pas à lire. */
export const UNREADABLE = '[?]'

export type Transcribed = Pick<RelayProposal['knowledge'][number], 'page' | 'handwritten' | 'doubts' | 'figures'>

const count = (n: number, one: string, many: string) => (n > 1 ? `${n} ${many}` : one)

/**
 * Raisons de comparer avec la page avant d'ajouter. Vide : rien d'incertain, l'ajout est possible tout de suite.
 * Une démonstration manuscrite est toujours à comparer : un seul indice mal lu la rend fausse.
 */
export function reasonsToCheck(item: Transcribed, text: string, isProof = false): string[] {
  if (item.page === null) return []
  const missing = text.split(UNREADABLE).length - 1
  const doubts = item.doubts?.length ?? 0
  const figures = item.figures?.length ?? 0
  return [
    ...(missing > 0 ? [count(missing, '1 passage illisible', 'passages illisibles')] : []),
    ...(doubts > 0 ? [count(doubts, '1 lecture incertaine', 'lectures incertaines')] : []),
    ...(isProof && item.handwritten ? ['démonstration manuscrite'] : []),
    ...(figures > 0 ? [count(figures, '1 schéma', 'schémas')] : []),
  ]
}

/** Un passage illisible se complète à la main : le valider tel quel laisserait un trou dans le cours. */
export const isIncomplete = (text: string) => text.includes(UNREADABLE)
