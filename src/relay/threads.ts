/**
 * Une conversation par chose à faire, en plus de la conversation générale. L'identifiant
 * se déduit de l'activité : la même tâche rouvre toujours la même conversation.
 * Fonctions pures. Claude ne reçoit que ce que `describeThread` écrit, rien d'autre.
 */
import { formatLongDate, toISODate, type ISODate } from '../domain/dates'
import { deadlineKindLabels, errorCategoryLabels, exerciseStageLabels, knowledgeKindLabels, skillLevelLabels, skillRankLabels, taskKindLabels } from '../domain/labels'
import type { Exercise, Knowledge, Skill, Workspace } from '../domain/schema'
import { skillMastery } from '../pedagogy/mastery'
import { WANTED_LEVEL } from '../pedagogy/method'
import { exerciseState } from '../pedagogy/picked'
import { cueOf, isHidden, servesOf } from '../pedagogy/priority'
import { courseOf, skillSession } from '../pedagogy/session'
import type { WorkItem } from '../planning/engine'
import { trainingOf } from '../planning/training'

export const GENERAL = ''
/** Conversation avec Jarvis, le coach : à part des discussions de travail. */
export const JARVIS = 'jarvis'
export const JARVIS_CONTEXT = 'Conversation avec Jarvis, ton coach : organisation, motivation, difficultés, bilans. Ce n’est pas une question sur un exercice précis.'
const MAX_CONTEXT = 4000
const MAX_EXERCISES = 12
const MAX_ERRORS = 3

export function threadOf(item: Pick<WorkItem, 'source' | 'refId' | 'skillId' | 'exerciseId'>): string {
  switch (item.source) {
    case 'task': return `tache:${item.refId}`
    case 'practice': return item.skillId ? `competence:${item.skillId}` : item.exerciseId ? `exercice:${item.exerciseId}` : chapterThread(item.refId)
    case 'chapter-review': return chapterThread(item.refId)
    case 'deadline-prep': return `echeance:${item.refId}`
    case 'error-review': return 'erreurs'
    case 'recall': return 'recitation'
  }
}
export const chapterThread = (chapterId: string) => `chapitre:${chapterId}`
/** Un exercice se discute avec la compétence qu'il travaille, sauf sans compétence, dans un chapitre connu ou pour une épreuve finale : il a alors sa propre conversation. Même règle que `threadOf`. */
export const exerciseThread = ({ id, skillIds, final }: Pick<Exercise, 'id' | 'skillIds' | 'final'>, known = false) => (known || final || !skillIds[0] ? `exercice:${id}` : `competence:${skillIds[0]}`)

export const threadPath = (thread: string) => (thread === JARVIS ? '/jarvis' : thread ? `/assistant/${encodeURIComponent(thread)}` : '/assistant')

/** Les deux côtés du chat : le coach, et tout le travail réuni. */
export type ChatSide = 'jarvis' | 'travail'
export const sideOf = (thread: string): ChatSide => (thread === JARVIS ? 'jarvis' : 'travail')
export const sidePath = (side: ChatSide) => (side === 'jarvis' ? '/jarvis' : '/assistant')
/** Côté ouvert par l'onglet : celui où une réponse attend, sinon le dernier regardé. */
export function sideToOpen(unread: string[], last: ChatSide): ChatSide {
  const sides = new Set(unread.map(sideOf))
  return sides.size === 1 ? [...sides][0]! : last
}

/** Sujet sur lequel l'étudiant continue quand il rouvre le chat : le dernier, s'il date du jour. */
export function lastTopic(messages: { thread: string; createdAt: string }[], today: ISODate): string {
  const last = messages.at(-1)
  return last && toISODate(new Date(last.createdAt)) === today ? last.thread : GENERAL
}

const point = (k: Knowledge) => `- ${knowledgeKindLabels[k.kind]} : ${k.title}${k.content ? `\n${k.content}` : ''}`

/** Titres exacts, étape et résultat : Claude propose un exercice qui existe, sous le nom que l'étudiant voit. */
const exerciseList = (ws: Workspace, exercises: Exercise[]) =>
  exercises.length > 0 && `Exercices déjà dans Majorant :\n${exercises.slice(0, MAX_EXERCISES).map((e) => `- ${e.title} (${exerciseStageLabels[e.stage].toLowerCase()}, ${exerciseState(e, ws).toLowerCase()})`).join('\n')}`

const rankLine = ({ rank, serves }: Skill) => rank && `Rang dans le chapitre : ${skillRankLabels[rank].toLowerCase()}.${serves ? ` ${serves}.` : ''}`
/** Le premier geste attendu. Claude y amène l'étudiant par une question, il ne le donne pas d'emblée. */
const cueLine = (cue: string | undefined) => cue && `Réflexe à lui faire trouver, sans le lui donner d’emblée : ${cue}`
/** Dernières erreurs sur cette compétence : Claude part de ce qui a vraiment coincé. */
const errorList = (ws: Workspace, skillId: string) => {
  const own = ws.errors.filter((e) => e.skillIds.includes(skillId) && e.nextReviewOn !== null).slice(0, MAX_ERRORS)
  return own.length > 0 && `Erreurs notées sur cette compétence :\n${own.map((e) => `- ${errorCategoryLabels[e.category]} : ${e.description}`).join('\n')}`
}

/** Titre et contexte transmis à Claude. Null si la chose à faire n'existe plus. */
export function describeThread(ws: Workspace, thread: string, today: ISODate): { title: string; context: string } | null {
  const separator = thread.indexOf(':')
  const kind = separator < 0 ? thread : thread.slice(0, separator)
  const id = thread.slice(separator + 1)
  const place = (chapterId: string | null, subjectId?: string | null) => {
    const chapter = ws.chapters.find((c) => c.id === chapterId)
    const subject = ws.subjects.find((s) => s.id === (chapter?.subjectId ?? subjectId))
    return [subject && `Matière : ${subject.name}`, chapter && `Chapitre : ${chapter.title}`]
  }
  const result = (title: string, lines: (string | false | null | undefined)[]) => ({ title, context: lines.filter(Boolean).join('\n').slice(0, MAX_CONTEXT) })

  switch (kind) {
    case 'tache': {
      const task = ws.tasks.find((t) => t.id === id)
      if (!task) return null
      return result(task.title, [
        `Tâche : ${task.title} (${taskKindLabels[task.kind]}, ${task.estimatedMinutes} min prévues)`,
        ...place(task.chapterId, task.subjectId),
        task.dueDate && `Date limite : ${formatLongDate(task.dueDate)}`,
        task.notes && `Notes : ${task.notes}`,
      ])
    }
    case 'competence': {
      const skill = ws.skills.find((s) => s.id === id)
      if (!skill) return null
      const { level, missing } = skillMastery(id, ws.attempts)
      const { next } = skillSession(ws, skill, today)
      const { items, open, linked } = courseOf(ws, skill, today)
      return result(skill.label, [
        `Compétence travaillée : ${skill.label}`,
        ...place(skill.chapterId),
        `Niveau prouvé : ${skillLevelLabels[level] ?? ''}. ${missing ?? ''}`,
        rankLine(skill),
        cueLine(skill.cue),
        WANTED_LEVEL,
        next?.type === 'a_ajouter' && next.spent && 'Il a raté deux fois chaque exercice qui restait : il lui faut une autre explication, puis un autre énoncé.',
        next?.type === 'exercice' && `Exercice proposé maintenant : ${next.exercise.title}\n${next.exercise.statement}`,
        exerciseList(ws, ws.exercises.filter((e) => e.skillIds.includes(id) && !isHidden(e, ws))),
        errorList(ws, id),
        linked && `Cours utile, tel qu’enregistré par l’étudiant :\n${[...items, ...open].map(point).join('\n')}`,
      ])
    }
    case 'exercice': {
      const exercise = ws.exercises.find((e) => e.id === id)
      return exercise && !isHidden(exercise, ws) ? result(exercise.title, [...place(exercise.chapterId), servesOf(exercise, ws.skills), cueLine(cueOf(exercise, ws.skills)), `Exercice à faire : ${exercise.title}\n${exercise.statement}`]) : null
    }
    case 'chapitre': {
      const chapter = ws.chapters.find((c) => c.id === id)
      if (!chapter) return null
      const skills = ws.skills.filter((s) => s.chapterId === id)
      const points = ws.knowledge.filter((k) => k.chapterId === id)
      return result(chapter.title, [
        ...place(id),
        skills.length > 0 && `Compétences :\n${skills.map((s) => `- ${s.label} (${(skillLevelLabels[skillMastery(s.id, ws.attempts).level] ?? '').toLowerCase()}${s.rank ? `, ${skillRankLabels[s.rank].toLowerCase()}` : ''})`).join('\n')}`,
        WANTED_LEVEL,
        exerciseList(ws, ws.exercises.filter((e) => e.chapterId === id && !isHidden(e, ws))),
        points.length > 0 && `Points de cours enregistrés : ${points.map((k) => k.title).join(' ; ')}`,
      ])
    }
    case 'echeance': {
      const deadline = ws.deadlines.find((d) => d.id === id)
      if (!deadline) return null
      return result(deadline.title, [
        `Échéance : ${deadline.title} (${deadlineKindLabels[deadline.kind]}), ${formatLongDate(deadline.date)}`,
        ...place(null, deadline.subjectId),
        deadline.chapterIds.length > 0 && `Au programme : ${ws.chapters.filter((c) => deadline.chapterIds.includes(c.id)).map((c) => c.title).join(', ')}`,
        deadline.notes && `Notes : ${deadline.notes}`,
      ])
    }
    case 'erreurs': {
      const due = ws.errors.filter((e) => e.nextReviewOn !== null && e.nextReviewOn <= today)
      return result('Carnet d’erreurs', ['Erreurs à revoir aujourd’hui :', ...due.map((e) => `- ${errorCategoryLabels[e.category]} : ${e.description}${e.correction ? ` Correction : ${e.correction}` : ''}`)])
    }
    case 'jarvis':
      return result('Jarvis', [JARVIS_CONTEXT])
    case 'recitation':
      return result('Récitation', ['Points de cours à réciter aujourd’hui :', ...trainingOf(ws, today, () => 0).recall.map(point)])
    default:
      return null
  }
}
