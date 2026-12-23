/** Portrait de l'étudiant : l'application le demande chaque semaine, Claude l'écrit d'après le dossier. */
import { z } from 'zod'
import { relayPortraitSchema } from '../../src/domain/relay'
import { isLong, repeats } from '../../src/domain/voice'
import { answer } from './chat'
import { HttpError, type Env } from './common'
import { confidences } from './words'

const { traits, evolution, talk, questions } = relayPortraitSchema.shape
const trait = traits.element.shape
const question = questions.element.shape
export const portraitInput = z.object({
  id: z.string().max(60),
  traits: z
    .array(
      z.object({
        theme: trait.theme.describe('« declic » : ce qui le met au travail ; « frein » : ce qui l’arrête ; « rythme » : ses heures et ses durées ; « methode » : sa façon de travailler ; « moral » : ce qui le relève ou l’abat ; « matiere » : son rapport à une matière ; « ambition » : ce qu’il vise et ce qu’il fait pour.'),
        texte: trait.text.describe('Ta conclusion, adressée à lui en tutoyant. Pas ce qu’il a dit : ce que tu en déduis.'),
        preuve: trait.proof.describe('Les faits du dossier qui l’appuient, avec leurs nombres.'),
        confiance: trait.trust.describe('« hypothese » : un ou deux indices ; « probable » : plusieurs faits concordants ; « sur » : répété, sur au moins deux semaines.'),
      }),
    )
    .min(1)
    .max(8),
  evolution: evolution.describe('Ce qui a changé depuis le portrait précédent, en une ou deux phrases. Vide pour le premier.'),
  comment_lui_parler: talk.describe('Ce qui marche et ce qui ne marche pas pour le mettre au travail. Sert ensuite à écrire les mots de Jarvis.'),
  questions: z.array(z.object({ texte: question.text.describe('Une question précise, dont la réponse changerait ta façon de l’aider.'), utilite: question.use.describe('À quoi servira la réponse, en une phrase, dite par Jarvis.') })).max(3),
})

export async function writePortrait(input: z.infer<typeof portraitInput>, env: Env): Promise<string> {
  const asked = await env.DB.prepare("SELECT appareil FROM questions WHERE id = ? AND genre = 'portrait'").bind(input.id).first<{ appareil: string }>()
  if (!asked) throw new HttpError(404, 'Cette demande n’attend pas de portrait. Utilise repondre.')
  const told = (await confidences(asked.appareil, env)).filter(isLong)
  const texts: [string, string][] = [
    ...input.traits.flatMap((t, i): [string, string][] => [[`trait ${i + 1}, texte`, t.texte], [`trait ${i + 1}, preuve`, t.preuve]]),
    ['evolution', input.evolution],
    ['comment_lui_parler', input.comment_lui_parler],
    ...input.questions.map((q, i): [string, string] => [`question ${i + 1}`, q.texte]),
  ]
  const copied = texts.filter(([, text]) => repeats(text, told)).map(([where]) => where)
  if (copied.length > 0) throw new HttpError(400, `Rien n’est enregistré : ces textes reprennent les mots de l’étudiant (${copied.join(' ; ')}). Dis ce que tu en conclus, pas ce qu’il a écrit, puis renvoie tout.`)
  const portrait = {
    traits: input.traits.map((t) => ({ theme: t.theme, text: t.texte, proof: t.preuve, trust: t.confiance })),
    evolution: input.evolution,
    talk: input.comment_lui_parler,
    questions: input.questions.map((q) => ({ text: q.texte, use: q.utilite })),
  }
  await answer({ id: input.id, texte: JSON.stringify(relayPortraitSchema.parse(portrait)) }, env)
  return 'Portrait enregistré. L’étudiant le lira dans Majorant.'
}

/** Dernier portrait écrit pour cet appareil. */
export async function latestPortrait(device: string, env: Env): Promise<{ portrait: { question: string; contenu: unknown } | null }> {
  const row = await env.DB.prepare("SELECT r.question AS question, r.texte AS texte FROM reponses r JOIN questions q ON q.id = r.question WHERE q.appareil = ? AND q.genre = 'portrait' ORDER BY r.seq DESC LIMIT 1")
    .bind(device)
    .first<{ question: string; texte: string }>()
  return { portrait: row && { question: row.question, contenu: JSON.parse(row.texte) as unknown } }
}
