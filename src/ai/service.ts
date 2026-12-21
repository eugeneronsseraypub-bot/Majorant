/** Point d'entrée unique de l'IA : le reste de l'application ne connaît aucun fournisseur. */
import { AIError, type AIProvider, type AIRequest, type AIResponse } from './provider'

export class AIService {
  private readonly providers = new Map<string, AIProvider>()

  register(provider: AIProvider): void {
    if (this.providers.has(provider.id)) throw new Error(`Fournisseur IA déjà enregistré : ${provider.id}`)
    this.providers.set(provider.id, provider)
  }

  list(): AIProvider[] {
    return [...this.providers.values()]
  }

  async run(providerId: string | null, request: AIRequest, signal?: AbortSignal): Promise<AIResponse> {
    const provider = providerId ? this.providers.get(providerId) : undefined
    if (!provider) throw new AIError('aucun_fournisseur', 'Aucun service d’IA n’est configuré.')
    if (!provider.tasks.includes(request.task)) {
      throw new AIError('tache_non_prise_en_charge', `${provider.label} ne prend pas en charge cette demande.`)
    }
    if (!(await provider.isAvailable())) throw new AIError('indisponible', `${provider.label} est indisponible.`)
    return provider.complete(request, signal)
  }
}

/** Les futurs fournisseurs s'enregistrent ici, et nulle part ailleurs. */
export const aiService = new AIService()
