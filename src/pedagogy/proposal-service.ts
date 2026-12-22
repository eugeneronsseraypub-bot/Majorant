/** Ajoute au chapitre ce que l'étudiant a gardé d'une analyse de Claude. Tout reste signalé comme généré. */
import { db } from '../data/db'
import { createId } from '../data/id'
import { fold } from '../documents/text'
import { toISODate } from '../domain/dates'
import type { RelayProposal } from '../domain/relay'
import type { Chapter, Exercise, Figure, Knowledge, Skill } from '../domain/schema'
import type { Transcribed } from './transcription'
import { setChapterStatus } from './review-service'

/** Repères des cours et compétences gardés, et rang des exercices gardés. */
export interface ProposalChoice {
  knowledge: string[]
  skills: string[]
  exercises: number[]
}
export interface AddedCounts {
  knowledge: number
  skills: number
  exercises: number
}

/** Origine d'une page envoyée : le rang 1 correspond à la première page. */
export type SentPage = { documentId: string | null; page: number | null }

const same = (a: string, b: string) => fold(a).replace(/\s+/g, ' ').trim() === fold(b).replace(/\s+/g, ' ').trim()

/** Ce qui existe déjà sous le même nom dans le chapitre n'est ni doublé ni modifié. */
export async function addProposal(chapter: Chapter, proposal: RelayProposal, sources: SentPage[], choice: ProposalChoice): Promise<AddedCounts> {
  const start = Date.now()
  let created = 0
  const added: AddedCounts = { knowledge: 0, skills: 0, exercises: 0 }
  const base = () => {
    // Une milliseconde d'écart : l'affichage et le programme suivent l'ordre du cours.
    const at = new Date(start + created++).toISOString()
    return { id: createId(), createdAt: at, updatedAt: at, chapterId: chapter.id }
  }
  await db.transaction('rw', db.knowledge, db.skills, db.exercises, db.documents, async () => {
    const documents = new Set(await db.documents.toCollection().primaryKeys())
    const origin = ({ page: sent, figures = [] }: Transcribed): Pick<Knowledge, 'origin' | 'documentId' | 'page' | 'transcribed' | 'figures'> => {
      const source = sent === null ? undefined : sources[sent - 1]
      if (!source) return { origin: 'genere', documentId: null, page: null }
      // Une photo n'est pas gardée : le contenu reste marqué comme relevé, sans renvoi.
      const linked = source.documentId !== null && documents.has(source.documentId)
      // Un schéma se retrouve par son numéro de page dans le même document que le texte.
      const kept = figures.flatMap(({ page, top, bottom }): Figure[] => {
        const from = sources[page - 1]
        return linked && from?.documentId === source.documentId && from.page !== null ? [{ page: from.page, top, bottom }] : []
      })
      return { origin: 'genere', transcribed: true, documentId: linked ? source.documentId : null, page: linked ? source.page : null, ...(kept.length > 0 && { figures: kept }) }
    }
    const [points, skills, exercises] = await Promise.all([
      db.knowledge.where('chapterId').equals(chapter.id).toArray(),
      db.skills.where('chapterId').equals(chapter.id).toArray(),
      db.exercises.where('chapterId').equals(chapter.id).toArray(),
    ])

    const pointIds = new Map<string, string>()
    for (const point of proposal.knowledge) {
      const { key, kind, title, content } = point
      const existing = points.find((k) => k.kind === kind && same(k.title, title))
      if (existing) pointIds.set(key, existing.id)
      if (existing || !choice.knowledge.includes(key)) continue
      const record: Knowledge = { ...base(), kind, title, content, ...origin(point) }
      await db.knowledge.add(record)
      points.push(record)
      pointIds.set(key, record.id)
      added.knowledge++
    }

    const skillIds = new Map<string, string>()
    for (const { key, label, knowledge } of proposal.skills) {
      const existing = skills.find((s) => same(s.label, label))
      if (existing) skillIds.set(key, existing.id)
      if (existing || !choice.skills.includes(key)) continue
      const record: Skill = { ...base(), label, level: 0, assessedAt: null, knowledgeIds: [...new Set(knowledge.flatMap((k) => pointIds.get(k) ?? []))] }
      await db.skills.add(record)
      skills.push(record)
      skillIds.set(key, record.id)
      added.skills++
    }

    for (const [i, exercise] of proposal.exercises.entries()) {
      const { title, stage, skills: keys, statement, solution, minutes } = exercise
      if (!choice.exercises.includes(i) || exercises.some((e) => same(e.title, title) && same(e.statement, statement))) continue
      const record: Exercise = { ...base(), title, stage, statement, solution, targetMinutes: minutes, skillIds: [...new Set(keys.flatMap((k) => skillIds.get(k) ?? []))], ...origin(exercise) }
      await db.exercises.add(record)
      exercises.push(record)
      added.exercises++
    }
  })
  // Un chapitre « à venir » n'entre pas dans le programme du soir.
  if (chapter.status === 'a_venir') await setChapterStatus(chapter, 'en_cours', toISODate(new Date()))
  return added
}
