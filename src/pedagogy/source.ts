/**
 * D'où vient un exercice. Ceux des feuilles du professeur (TD, DM, DS) font progresser plus que
 * les autres, et c'est ce qui tombe. Ils passent donc devant, partout où un exercice se choisit.
 */
import type { DocumentMeta, Exercise } from '../domain/schema'

const SHEETS: readonly DocumentMeta['kind'][] = ['td', 'dm', 'ds', 'corrige_td', 'corrige_dm', 'corrige_ds']
/** Relevé dans des photos : aucun document à l'appui, le titre garde le nom de la feuille. */
const SHEET_TITLE = /^(TD|DM|DS)\b/

/** 0 : feuille du professeur. 1 : cours ou choix de l'étudiant. 2 : écrit par Claude. */
export function sourceRank(exercise: Exercise, documents: Pick<DocumentMeta, 'id' | 'kind'>[]): 0 | 1 | 2 {
  if (exercise.origin === 'genere' && !exercise.transcribed) return 2
  const document = exercise.documentId && documents.find((d) => d.id === exercise.documentId)
  return (document ? SHEETS.includes(document.kind) : SHEET_TITLE.test(exercise.title)) ? 0 : 1
}

/** Place dans la feuille : « TD 12, exercice 20 » donne 20. Zéro si le titre ne le dit pas. */
export const placeInSheet = ({ title }: Pick<Exercise, 'title'>): number => Number(/exercice (\d+)/i.exec(title)?.[1] ?? 0)

export const isFromSheet = (exercise: Exercise, documents: Pick<DocumentMeta, 'id' | 'kind'>[]) => sourceRank(exercise, documents) === 0

/** Exercice d'un devoir du professeur, DS ou DM : une annale, et non un exercice de TD. */
export const isPastPaper = (exercise: Exercise, documents: Pick<DocumentMeta, 'id' | 'kind'>[]) =>
  isFromSheet(exercise, documents) && (/^D[MS]\b/.test(exercise.title) || documents.some((d) => d.id === exercise.documentId && /d[ms]$/.test(d.kind)))
