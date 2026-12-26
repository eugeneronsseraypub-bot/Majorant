/** Claude désigne chapitres et exercices par leur titre : seul l'appareil connaît leurs identifiants. */
import type { Chapter, Exercise } from '../domain/schema'
import { fold } from '../documents/text'

export const isSame = (a: string, b: string) => fold(a).trim() === fold(b).trim()

/** Titre exact, sinon début de titre s'il ne désigne qu'un chapitre : « M2 ». */
export function chapterNamed(chapters: Chapter[], name: string): Chapter | undefined {
  const exact = chapters.find((c) => isSame(c.title, name))
  if (exact) return exact
  const close = chapters.filter((c) => fold(c.title).startsWith(fold(name).trim()))
  return close.length === 1 ? close[0] : undefined
}

/** Titre exact, dans le chapitre nommé d'abord. `loose` : à défaut, un titre abrégé qui ne désigne qu'un exercice. */
export function exerciseNamed(exercises: Exercise[], title: string, chapterId: string | undefined, loose: boolean): Exercise | undefined {
  const own = chapterId ? exercises.filter((e) => e.chapterId === chapterId) : exercises
  const same = own.filter((e) => isSame(e.title, title))
  if (same.length > 0) return same.length === 1 || chapterId ? same[0] : undefined
  if (!loose) return undefined
  const elsewhere = exercises.filter((e) => isSame(e.title, title))
  if (elsewhere.length === 1) return elsewhere[0]
  const close = own.filter((e) => fold(e.title).startsWith(fold(title).trim()))
  return close.length === 1 ? close[0] : undefined
}
