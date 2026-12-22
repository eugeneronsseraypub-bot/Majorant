/** Analyse d'un cours ou d'un TD : Claude dépose ce qu'il relève, l'application le propose à l'étudiant. */
import { z } from 'zod'
import { MAX_PAGES, relayProposalSchema, type RelayProposal } from '../../src/domain/relay'
import { HttpError, type Env } from './common'

const MAX_BATCHES = 30
/** Entraînement minimal pour qu'une compétence puisse devenir solide. */
const EXERCISES_PER_SKILL = 2
/** En pourcentage de la hauteur de la page. */
const FIGURE_MARGIN = 5
const { knowledge, skills, exercises } = relayProposalSchema.shape
const point = knowledge.element.shape
const skill = skills.element.shape
const exercise = exercises.element.shape
const page = z.number().int().min(1).max(MAX_PAGES).nullable().default(null).describe('Numéro de la page envoyée où cela se trouve (celui de lire_photo). Vide si tu l’as rédigé toi-même.')
/** Lecture d'une page manuscrite : ce qui est incertain se signale, un schéma se garde en image. */
const lecture = {
  manuscrit: z.boolean().default(false).describe('Vrai si la page est écrite à la main.'),
  doutes: z.array(z.string().max(300)).max(20).default([]).describe('Un par passage incertain : ce que tu as écrit, où il se trouve, ce que ce pourrait être d’autre. « 3e ligne de la preuve : lu n+1, peut-être n-1 ».'),
  schemas: z
    .array(z.object({ page: z.number().int().min(1).max(MAX_PAGES), haut: z.number().int().min(0).max(99), bas: z.number().int().min(1).max(100) }))
    .max(6)
    .default([])
    .describe('Schémas, figures, tableaux de variations et graphes à montrer en image : page envoyée, puis bande où se trouve le schéma, en pourcentage de la hauteur de la page. Prends large.'),
}
const read = (item: { manuscrit: boolean; doutes: string[]; schemas: { page: number; haut: number; bas: number }[] }) => ({
  ...(item.manuscrit && { handwritten: true }),
  ...(item.doutes.length > 0 && { doubts: item.doutes.map((d) => d.trim()).filter(Boolean) }),
  // Claude situe un schéma à peu près : une marge évite de le couper. Bornes inversées : la page entière.
  ...(item.schemas.length > 0 && { figures: item.schemas.map(({ page, haut, bas }) => (bas > haut ? { page, top: Math.max(0, haut - FIGURE_MARGIN), bottom: Math.min(100, bas + FIGURE_MARGIN) } : { page, top: 0, bottom: 100 })) }),
})

export const proposalInput = z.object({
  id: z.string().max(60),
  lot: z.number().int().min(1).max(MAX_BATCHES).describe('Numéro de l’envoi : 1, puis 2, etc. Renvoyer le même numéro remplace ce lot.'),
  cours: z
    .array(
      z.object({
        cle: point.key.describe('Repère court et unique dans l’analyse, par exemple « c3 ».'),
        nature: point.kind,
        titre: point.title.describe('Ce que l’étudiant devra réciter, par exemple « Théorème de la limite monotone ». Sans LaTeX.'),
        contenu: point.content.describe('Énoncé exact du cours, avec toutes ses hypothèses. Formules en LaTeX entre $ ou $$. Passage illisible : [?] à sa place exacte.'),
        page,
        ...lecture,
      }),
    )
    .max(20)
    .default([]),
  competences: z
    .array(
      z.object({
        cle: skill.key.describe('Repère court et unique dans l’analyse, par exemple « k2 ».'),
        intitule: skill.label.describe('Ce qu’il faut savoir faire, avec un verbe : « Montrer qu’une suite converge par encadrement ». Sans LaTeX.'),
        cours: skill.knowledge.default([]).describe('Repères des points de cours nécessaires, y compris d’un lot précédent.'),
      }),
    )
    .max(20)
    .default([]),
  exercices: z
    .array(
      z.object({
        titre: exercise.title.describe('« TD 8, exercice 3 » s’il vient du document, sinon un titre parlant. Sans LaTeX.'),
        etape: exercise.stage,
        competences: exercise.skills.describe('Repères des compétences travaillées, la principale en premier.'),
        enonce: exercise.statement.describe('Énoncé complet, formules en LaTeX.'),
        corrige: exercise.solution.default('').describe('Solution rédigée et vérifiée.'),
        minutes: exercise.minutes.describe('Durée raisonnable pour un élève de PCSI.'),
        page,
        ...lecture,
      }),
    )
    .max(20)
    .default([]),
})

export async function propose({ id, lot, ...content }: z.infer<typeof proposalInput>, env: Env): Promise<string> {
  const question = await env.DB.prepare('SELECT genre, reponse_seq FROM questions WHERE id = ?').bind(id).first<{ genre: string; reponse_seq: number | null }>()
  if (question?.genre !== 'analyse') throw new HttpError(404, 'Analyse introuvable.')
  if (question.reponse_seq) throw new HttpError(409, 'Cette analyse est déjà terminée : rien n’a été ajouté.')
  const part: RelayProposal = {
    knowledge: content.cours.map((c) => ({ key: c.cle, kind: c.nature, title: c.titre, content: c.contenu, page: c.page, ...read(c) })),
    skills: content.competences.map((c) => ({ key: c.cle, label: c.intitule, knowledge: c.cours })),
    exercises: content.exercices.map((e) => ({ title: e.titre, stage: e.etape, skills: e.competences, statement: e.enonce, solution: e.corrige, minutes: e.minutes, page: e.page, ...read(e) })),
  }
  const now = new Date().toISOString()
  await env.DB.batch([
    env.DB.prepare('INSERT INTO propositions (question, lot, contenu, cree_le) VALUES (?, ?, ?, ?) ON CONFLICT (question, lot) DO UPDATE SET contenu = excluded.contenu').bind(id, lot, JSON.stringify(part), now),
    // Une analyse longue reste réservée tant qu'elle avance.
    env.DB.prepare('UPDATE questions SET pris_le = ? WHERE id = ?').bind(now, id),
  ])

  const all = await load(id, env)
  const count = (key: string) => all.exercises.filter((e) => e.skills.includes(key)).length
  const missing = all.skills.filter((s) => count(s.key) < EXERCISES_PER_SKILL).map((s) => `${s.key} (${count(s.key)})`)
  const known = new Set(all.skills.map((s) => s.key))
  const unknown = [...new Set(all.exercises.flatMap((e) => e.skills).filter((key) => !known.has(key)))]
  return [
    `Lot ${lot} enregistré. En tout : ${all.knowledge.length} points de cours, ${all.skills.length} compétences, ${all.exercises.length} exercices.`,
    missing.length > 0 && `Compétences avec moins de ${EXERCISES_PER_SKILL} exercices : ${missing.join(', ')}.`,
    unknown.length > 0 && `Repères de compétences encore inconnus : ${unknown.join(', ')}.`,
    missing.length + unknown.length === 0 && `Chaque compétence a au moins ${EXERCISES_PER_SKILL} exercices. Termine par « repondre » quand tout est envoyé.`,
  ].filter(Boolean).join(' ')
}

/** Réunit les lots. Un repère répété garde sa dernière version. */
async function load(id: string, env: Env): Promise<RelayProposal> {
  const { results } = await env.DB.prepare('SELECT contenu FROM propositions WHERE question = ? ORDER BY lot').bind(id).all<{ contenu: string }>()
  const parts = results.map((r) => JSON.parse(r.contenu) as RelayProposal)
  const last = <T extends { key: string }>(items: T[]) => [...new Map(items.map((i) => [i.key, i])).values()]
  return {
    knowledge: last(parts.flatMap((p) => p.knowledge)).slice(0, 80),
    skills: last(parts.flatMap((p) => p.skills)).slice(0, 40),
    exercises: parts.flatMap((p) => p.exercises).slice(0, 100),
  }
}

export async function proposalOf(id: string, device: string, env: Env): Promise<{ proposition: RelayProposal }> {
  const question = await env.DB.prepare('SELECT id FROM questions WHERE id = ? AND appareil = ?').bind(id, device).first()
  if (!question) throw new HttpError(404, 'Introuvable.')
  return { proposition: await load(id, env) }
}
