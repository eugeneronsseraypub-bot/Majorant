/**
 * Parcours d'une matière : ce que l'étudiant connaît déjà, ce qu'il apprend maintenant, ce qui attend son tour.
 * Fonctions pures.
 *
 * L'application s'adopte en cours d'année : repartir du premier chapitre ferait tourner en rond.
 * - « connu » : dit par l'étudiant. Le chapitre ne se réapprend pas ; un exercice difficile y revient de
 *   temps en temps, et seule une compétence ratée rouvre du travail ;
 * - en cours : les chapitres s'ouvrent dans l'ordre, deux à la fois par matière. Le suivant s'ouvre quand
 *   chaque compétence a été essayée une fois : une compétence qui résiste revient, mais ne bloque pas la suite.
 *
 * Dire « je connais » ne change aucun niveau : seuls les essais prouvent.
 */
import { daysBetween, type ISODate } from '../domain/dates'
import type { Chapter, Deadline, Exercise, Subject, Workspace } from '../domain/schema'
import { pick } from '../pedagogy/choice'
import { STAGE_RANK } from '../pedagogy/mastery'
import { heldBack } from '../pedagogy/priority'

/** Chapitres neufs menés de front dans une matière. Plus, ce serait s'éparpiller. */
const OPEN_AT_ONCE = 2
/** Un exercice d'un chapitre connu tous les trois jours : assez pour ne pas l'oublier, trop peu pour freiner la suite. */
const REMINDER_EVERY_DAYS = 3
const EXAM_HORIZON_DAYS = 7
export const PACE_HORIZON_DAYS = 21

/** Prochaine évaluation, dans l'horizon donné, qui porte sur ce chapitre. */
export const examOf = (ws: Pick<Workspace, 'deadlines'>, chapterId: string, today: ISODate, days = EXAM_HORIZON_DAYS): Deadline | undefined =>
  ws.deadlines.find((d) => d.chapterIds.includes(chapterId) && d.date >= today && daysBetween(today, d.date) <= days)

const inOrder = (chapters: Chapter[]) => [...chapters].sort((a, b) => a.order - b.order)

/** Chapitres commencés dont les compétences nouvelles peuvent entrer au programme. */
export function openChapters(ws: Workspace, today: ISODate): Set<string> {
  const tried = new Set(ws.attempts.filter((a) => a.targetType === 'exercice').flatMap((a) => a.skillIds))
  // Sans exercice enregistré, une compétence ne pourra jamais être essayée : elle ne retient pas la suite.
  const trainable = new Set(ws.exercises.flatMap((e) => e.skillIds))
  // Chapitre trié : ce qui attend derrière l'essentiel ne retient pas la suite non plus.
  const held = heldBack(ws)
  const unfinished = new Set(ws.skills.filter((s) => trainable.has(s.id) && !tried.has(s.id) && !held.has(s.id)).map((s) => s.chapterId))
  const taken = new Map<string, number>()
  const open = new Set<string>()
  for (const chapter of inOrder(ws.chapters)) {
    if (chapter.status === 'a_venir' || chapter.status === 'connu') continue
    // Terminé en classe, déjà entamé jusqu'au bout, ou au programme d'une épreuve : il n'attend pas son tour.
    if (chapter.status === 'termine' || !unfinished.has(chapter.id) || examOf(ws, chapter.id, today, PACE_HORIZON_DAYS)) {
      open.add(chapter.id)
      continue
    }
    const count = taken.get(chapter.subjectId) ?? 0
    if (count >= OPEN_AT_ONCE) continue
    taken.set(chapter.subjectId, count + 1)
    open.add(chapter.id)
  }
  return open
}

export interface Reminder {
  chapter: Chapter
  exercise: Exercise
  /** Épreuve proche qui porte sur ce chapitre : le rappel devient quotidien. */
  exam: Deadline | undefined
}

/** Un exercice difficile d'un chapitre connu, celui laissé de côté depuis le plus longtemps. Null : pas aujourd'hui. */
export function reminderOf(ws: Workspace, today: ISODate): Reminder | null {
  const known = inOrder(ws.chapters.filter((c) => c.status === 'connu'))
  if (known.length === 0) return null
  const last = new Map<string, ISODate>()
  for (const a of ws.attempts) if (a.targetType === 'exercice' && a.date > (last.get(a.chapterId) ?? '')) last.set(a.chapterId, a.date)
  const lastOf = (chapters: Chapter[]) => chapters.map((c) => last.get(c.id) ?? '').reduce((a, b) => (b > a ? b : a), '')

  const examined = known.filter((c) => examOf(ws, c.id, today))
  const latest = lastOf(known)
  if (latest && daysBetween(latest, today) < (examined.length > 0 ? 1 : REMINDER_EVERY_DAYS)) return null

  const weight = new Map(ws.subjects.map((s) => [s.id, s.weight]))
  /** Jamais repris d'abord ; les matières alternent, la plus importante commence, puis les chapitres dans l'ordre. */
  const rank = (chapter: Chapter) => [lastOf([chapter]), lastOf(known.filter((c) => c.subjectId === chapter.subjectId))] as const
  const queue = (examined.length > 0 ? examined : known)
    .map((chapter) => ({ chapter, rank: rank(chapter) }))
    .sort((a, b) => a.rank[0].localeCompare(b.rank[0]) || a.rank[1].localeCompare(b.rank[1]) || (weight.get(b.chapter.subjectId) ?? 3) - (weight.get(a.chapter.subjectId) ?? 3))
  for (const { chapter } of queue) {
    const hard = ws.exercises.filter((e) => e.chapterId === chapter.id && STAGE_RANK[e.stage] >= STAGE_RANK.intermediaire)
    const exercise = pick(ws, hard, 'difficile', today, true)
    if (exercise) return { chapter, exercise, exam: examOf(ws, chapter.id, today) }
  }
  return null
}

export interface Pathway {
  subject: Subject
  known: Chapter[]
  /** Au programme maintenant. */
  open: Chapter[]
  /** Vus en classe, à apprendre ensuite. */
  waiting: Chapter[]
  /** Pas encore commencés. */
  ahead: Chapter[]
}

export function pathwayOf(ws: Workspace, subject: Subject, today: ISODate): Pathway {
  const own = inOrder(ws.chapters.filter((c) => c.subjectId === subject.id))
  const open = openChapters(ws, today)
  const started = own.filter((c) => c.status === 'en_cours' || c.status === 'termine')
  return {
    subject,
    known: own.filter((c) => c.status === 'connu'),
    open: started.filter((c) => open.has(c.id)),
    waiting: started.filter((c) => !open.has(c.id)),
    ahead: own.filter((c) => c.status === 'a_venir'),
  }
}

/** Jarvis a de quoi travailler dans cette matière, mais ne sait pas où l'étudiant en est. */
export const isUnplaced = ({ known, open, waiting, ahead }: Pathway, ws: Pick<Workspace, 'skills'>): boolean =>
  known.length + open.length + waiting.length === 0 && ahead.some((c) => ws.skills.some((s) => s.chapterId === c.id))

/** Point de départ dit par l'étudiant. `from` null : tout ce qui a été vu est connu. `to` : dernier chapitre vu en classe. */
export interface PathwayRange {
  from: string | null
  to: string
}

/** Avancement de chaque chapitre d'une matière d'après ce point de départ. Seuls ceux qui changent sont rendus. */
export function pathwayChanges(chapters: Chapter[], { from, to }: PathwayRange): { chapter: Chapter; status: Chapter['status'] }[] {
  const own = inOrder(chapters)
  const end = own.findIndex((c) => c.id === to)
  const start = from === null ? end + 1 : own.findIndex((c) => c.id === from)
  if (end < 0 || start < 0) return []
  const last = from === null ? end : Math.max(start, end)
  return own
    .map((chapter, i) => ({ chapter, status: i < start ? ('connu' as const) : i <= last ? ('en_cours' as const) : ('a_venir' as const) }))
    .filter(({ chapter, status }) => chapter.status !== status)
}
