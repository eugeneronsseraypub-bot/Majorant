/** Fiche d'un exercice : Claude note le résultat et l'erreur, l'application enregistre l'essai. */
import { z } from 'zod'
import { relayReportSchema, type RelayReport } from '../../src/domain/relay'
import { HttpError, type Env } from './common'

const field = relayReportSchema.shape

export const reportInput = z.object({
  id: z.string().max(60).describe('L’`id` de la demande où se trouve sa réponse.'),
  exercice: field.title.describe('Titre exact de l’exercice corrigé, pris dans `sujet` ou dans le dossier.'),
  resultat: field.result.describe('« reussi » : toutes les questions justes, avec les justifications indispensables. « partiel » : une partie juste, ou une erreur en route. « echec » : la méthode ne convient pas ou rien n’aboutit.'),
  redaction: field.writing.describe('Qualité de la rédaction si la copie permet d’en juger. « insuffisante » : une hypothèse ou une justification exigible manque. Vide pour une réponse dictée ou un simple résultat.').default(null),
  cause: field.cause.describe('Cause principale de l’erreur. Obligatoire sauf si tout est réussi.').default(null),
  ce_qui_n_a_pas_marche: field.mistake.describe('Deux ou trois phrases, en le tutoyant : ce que la question demandait, puis ce qu’il a fait à la place, à la ligne précise. Obligatoire sauf si tout est réussi.').default(''),
  ce_qu_il_fallait_faire: field.correction.describe('La démarche juste à cet endroit, étape par étape et avec la raison, pour qu’il puisse refaire l’exercice seul. Sans le résultat final. Obligatoire sauf si tout est réussi.').default(''),
  competences: field.skills.describe('Intitulés exacts des compétences en cause, si l’exercice en travaille plusieurs. Vide : toutes.').default([]),
})

/** Clé de l'action : une seule fiche par réponse envoyée. */
export const reportKey = (question: string) => `fiche-${question}`

export async function reportOf(input: z.infer<typeof reportInput>, env: Env): Promise<RelayReport> {
  if (!(await env.DB.prepare('SELECT id FROM questions WHERE id = ?').bind(input.id).first())) throw new HttpError(404, 'Demande introuvable : `id` doit être celui de la demande en cours.')
  const wrong = input.resultat !== 'reussi' || input.redaction === 'insuffisante'
  if (wrong && !(input.cause && input.ce_qui_n_a_pas_marche && input.ce_qu_il_fallait_faire)) {
    throw new HttpError(400, 'Fiche incomplète, rien n’est enregistré : il manque la cause, ce qui n’a pas marché ou ce qu’il fallait faire.')
  }
  return relayReportSchema.parse({
    question: input.id, title: input.exercice, result: input.resultat, writing: input.redaction, skills: input.competences,
    ...(wrong ? { cause: input.cause, mistake: input.ce_qui_n_a_pas_marche, correction: input.ce_qu_il_fallait_faire } : { cause: null, mistake: '', correction: '' }),
  })
}
