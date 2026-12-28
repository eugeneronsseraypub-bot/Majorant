/**
 * D'où vient un exercice. Ceux des feuilles du professeur (TD, DM, DS) font progresser plus que
 * les autres, et c'est ce qui tombe. Ils passent donc devant, partout où un exercice se choisit.
 */
import type { DocumentMeta, Exercise } from '../domain/schema'

const SHEETS: readonly DocumentMeta['kind'][] = ['td', 'dm', 'ds']
/** Relevé dans des photos : aucun document à l'appui, le titre garde le nom de la feuille. */
const SHEET_TITLE = /^(TD|DM|DS)\b/

/** 0 : feuille du professeur. 1 : cours ou choix de l'étudiant. 2 : écrit par Claude. */
export function sourceRank(exercise: Exercise, documents: Pick<DocumentMeta, 'id' | 'kind'>[]): 0 | 1 | 2 {
  if (exercise.origin === 'genere' && !exercise.transcribed) return 2
  const document = exercise.documentId && documents.find((d) => d.id === exercise.documentId)
  return (document ? SHEETS.includes(document.kind) : SHEET_TITLE.test(exercise.title)) ? 0 : 1
}

export const isFromSheet = (exercise: Exercise, documents: Pick<DocumentMeta, 'id' | 'kind'>[]) => sourceRank(exercise, documents) === 0
