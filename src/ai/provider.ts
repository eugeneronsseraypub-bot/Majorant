/**
 * Contrat entre Majorant et un service d'IA. Aucun fournisseur n'est livré :
 * l'application fonctionne entièrement sans IA.
 *
 * SÉCURITÉ : une clé API ne doit jamais se trouver dans ce dépôt, dans IndexedDB
 * ni dans le navigateur. Un fournisseur distant appelle un relais (fonction
 * serveur) qui détient la clé. Voir ARCHITECTURE.md, « Intégration IA ».
 */
export type AITask = 'expliquer' | 'generer_exercice' | 'analyser_erreur' | 'preparer_colle' | 'planifier'

/** Morceau de contexte transmis au modèle. L'appelant choisit ce qui sort de l'appareil. */
export interface AIContextBlock {
  title: string
  content: string
  /** Référence exacte quand le bloc vient d'un document, pour que la réponse puisse la citer. */
  source?: { documentId: string; documentName: string; page: number; origin: 'professeur' | 'personnel' | 'genere' | null }
}

export interface AIRequest {
  task: AITask
  instruction: string
  context: AIContextBlock[]
}

export interface AIResponse {
  text: string
  providerId: string
}

export interface AIProvider {
  readonly id: string
  readonly label: string
  readonly tasks: readonly AITask[]
  isAvailable(): Promise<boolean>
  complete(request: AIRequest, signal?: AbortSignal): Promise<AIResponse>
}

export type AIErrorCode = 'aucun_fournisseur' | 'tache_non_prise_en_charge' | 'indisponible'

export class AIError extends Error {
  constructor(
    readonly code: AIErrorCode,
    message: string,
  ) {
    super(message)
  }
}
