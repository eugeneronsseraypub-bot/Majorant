/**
 * Ce que Jarvis dit de la journée : ce qui est noté, ce qui vient, pour quand, dans quel but.
 * Chaque phrase s'appuie sur une donnée de Majorant ou sur ce que l'étudiant lui a raconté.
 * Ce qui n'est pas noté est inconnu : il le dit, sans reproche. Fonctions pures.
 */
import { daysBetween, formatLongDate, formatMinutes, minutesOfDay, toISODate, type ISODate } from '../domain/dates'
import type { Attempt, Deadline, Workspace } from '../domain/schema'
import { aboutOf, factOf, formOn } from '../pedagogy/acquaintance'
import { notedDays, streak, weekRecap } from '../pedagogy/mascot'
import { isProof, skillMastery } from '../pedagogy/mastery'
import type { WorkItem } from './engine'

/** Au-delà, une épreuve est trop loin pour dire « pour quand ». */
const EXAM_DAYS = 45
const MAX_QUOTED = 60

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`
const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)
export const quoted = (text: string) => `« ${text.length > MAX_QUOTED ? `${text.slice(0, MAX_QUOTED - 1).trimEnd()}…` : text.replace(/[.!\s]+$/, '')} »`
/** « Réciter : Signe local… » devient « réciter « Signe local… » » au milieu d'une phrase. */
export function spoken(title: string): string {
  const [, verb, rest] = /^([^:]{3,20}) : (.+)$/.exec(title) ?? []
  return verb && rest ? `${lower(verb)} ${quoted(rest)}` : quoted(title)
}
const inDays = (days: number) => (days === 0 ? 'aujourd’hui' : days === 1 ? 'demain' : `dans ${days} jours`)

export const greetingOf = (now: Date, name: string) => `${now.getHours() >= 18 || now.getHours() < 5 ? 'Bonsoir' : 'Bonjour'}${name ? ` ${name}` : ''} !`

/** Ce qui est noté ce jour-là, en une phrase sans sujet ; null si rien ne l'est. */
export function notedOn(ws: Workspace, date: ISODate): string | null {
  const attempts = ws.attempts.filter((a) => a.date === date)
  const tasks = ws.tasks.filter((t) => t.completedAt !== null && toISODate(new Date(t.completedAt)) === date)
  const recited = attempts.filter((a) => a.stage === 'theorie')
  const exercises = attempts.filter((a) => a.stage !== 'theorie')
  const alone = exercises.filter(isProof).length
  const only = <T,>(items: T[], name: (item: T) => string) => (items.length === 1 ? ` (${quoted(name(items[0]!))})` : '')
  const parts = [
    exercises.length > 0 && (alone === exercises.length
      ? `${plural(alone, 'exercice réussi', 'exercices réussis')} sans aide${only(exercises, (a: Attempt) => a.label)}`
      : `${plural(exercises.length, 'exercice')}${only(exercises, (a: Attempt) => a.label)}${alone > 0 ? `, dont ${plural(alone, 'réussi')} sans aide` : ''}`),
    recited.length > 0 && `${plural(recited.length, 'point')} de cours ${recited.length > 1 ? 'récités' : 'récité'}${only(recited, (a: Attempt) => a.label)}`,
    tasks.length > 0 && `${plural(tasks.length, 'tâche terminée', 'tâches terminées')}${only(tasks, (t) => t.title)}`,
  ].filter((p): p is string => Boolean(p))
  if (parts.length === 0) return null
  const minutes = attempts.reduce((sum, a) => sum + (a.minutes ?? 0), 0)
  return `${parts.join(', ')}${minutes > 0 ? `, ${formatMinutes(minutes)} de travail` : ''}`
}

/** Aujourd'hui, ou à défaut la dernière fois. */
export function doneSentence(ws: Workspace, today: ISODate, launched = false): string {
  const noted = notedOn(ws, today)
  if (noted) return `Aujourd’hui : ${noted}.`
  const last = [...notedDays(ws)].filter((d) => d < today).sort().at(-1)
  const before = last ? ` ${daysBetween(last, today) === 1 ? 'Hier' : `La dernière fois, ${lower(formatLongDate(last))}`} : ${notedOn(ws, last)}.` : ''
  return `${launched ? 'Tes cinq minutes sont lancées, c’était le plus dur.' : 'Rien de noté aujourd’hui pour l’instant.'}${before}`
}

const chapterIdOf = (ws: Workspace, item: WorkItem): string | null => {
  if (item.chapterId) return item.chapterId
  if (item.source === 'task') return ws.tasks.find((t) => t.id === item.refId)?.chapterId ?? null
  if (item.skillId) return ws.skills.find((s) => s.id === item.skillId)?.chapterId ?? null
  return ws.chapters.some((c) => c.id === item.refId) ? item.refId : null
}

/** Prochaine épreuve : celle qui porte sur ce chapitre si elle existe, sinon la première notée. */
export function examFor(ws: Workspace, chapterId: string | null, today: ISODate): { exam: Deadline; linked: boolean } | null {
  const exams = ws.deadlines.filter((d) => d.kind !== 'autre' && d.date >= today && daysBetween(today, d.date) <= EXAM_DAYS).sort((a, b) => a.date.localeCompare(b.date))
  const linked = chapterId ? exams.find((d) => d.chapterIds.includes(chapterId)) : undefined
  const exam = linked ?? exams[0]
  return exam ? { exam, linked: exam === linked } : null
}

/** Pour quand. Null : aucune date n'est notée. */
export function whenSentence(ws: Workspace, item: WorkItem | undefined, today: ISODate): string | null {
  const own = item?.source === 'deadline-prep' ? ws.deadlines.find((d) => d.id === item.refId) : undefined
  const found = own ? { exam: own, linked: true } : examFor(ws, item ? chapterIdOf(ws, item) : null, today)
  if (!found) return null
  const { exam, linked } = found
  const days = daysBetween(today, exam.date)
  return `${linked ? 'Pour' : 'Prochaine épreuve notée :'} ${quoted(exam.title)}, ${days <= 1 ? inDays(days) : `${lower(formatLongDate(exam.date))}, ${inDays(days)}`}.`
}

/** À quoi sert la mission dans le chapitre. Sans chapitre, le but que l'étudiant a donné. */
export function whySentence(ws: Workspace, item: WorkItem | undefined): string | null {
  const chapter = item && ws.chapters.find((c) => c.id === chapterIdOf(ws, item))
  const goal = factOf(aboutOf(ws), 'but')
  if (chapter) {
    const skills = ws.skills.filter((s) => s.chapterId === chapter.id)
    const solid = skills.filter((s) => skillMastery(s.id, ws.attempts).level >= 3).length
    // Sans son numéro : « 7. Équations… » se couperait après le point.
    const name = quoted(chapter.title.replace(/^\d+[A-Z]?\. /, ''))
    if (skills.length === 0) return `Pour avancer dans ${name}.`
    if (solid === 0) return `Pour rendre solides les compétences de ${name}.`
    return `Déjà ${solid} compétence${solid > 1 ? 's' : ''} solide${solid > 1 ? 's' : ''} sur ${skills.length} dans ${name}.`
  }
  return goal ? `Ton but : ${quoted(goal)}.` : null
}

/** Tourne avec le jour et le moment : deux ouvertures à la suite ne répètent pas la même phrase. */
const turn = <T,>(items: T[], date: ISODate, moment: number): T => items[(Math.abs(daysBetween('2026-01-05', date)) * 3 + moment) % items.length]!

/**
 * Un mot pour l'étudiant, tiré de ce qui est vrai pour lui aujourd'hui : sa forme, ses progrès,
 * son dernier essai, ce qu'il a raconté. Les phrases passe-partout ne servent que s'il n'y a rien.
 * `shown` : la phrase s'affichera sur un écran verrouillé, que d'autres peuvent lire. Ce qu'il a
 * confié (forme, ce qui le freine, ses raisons) n'y paraît jamais.
 */
export function cheerFor(ws: Workspace, date: ISODate, moment = 0, shown = false): string {
  const about = aboutOf(ws)
  const form = formOn(about, date)
  const recharge = factOf(about, 'recharge')
  if (shown && (form === 'a_plat' || form === 'stress')) return 'Aujourd’hui, on vise court : cinq minutes, puis tu décides.'
  if (form === 'a_plat') return `Tu m’as dit que tu étais à plat. On vise court : cinq minutes, puis tu décides.${recharge ? ` Et après : ${quoted(recharge)}.` : ''}`
  if (form === 'stress') return 'Tu m’as parlé de stress. On réduit le problème : une seule question, la première. Le reste attendra.'
  const recap = weekRecap(ws, date)
  const run = streak(ws, date)
  const last = [...ws.attempts].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)
  const fact = (id: Parameters<typeof factOf>[1], say: (text: string) => string) => {
    const text = shown && id !== 'but' && id !== 'passion' ? null : factOf(about, id)
    return text ? say(quoted(text)) : null
  }
  const own = [
    recap.skillsUp > 0 && `Cette semaine, ${plural(recap.skillsUp, 'compétence')} ${recap.skillsUp > 1 ? 'ont' : 'a'} progressé grâce à toi. Ça, c’est du concret.`,
    run >= 2 && `${run} jours de suite avec du travail noté. C’est comme ça qu’on construit une année.`,
    last && !isProof(last) && daysBetween(last.date, date) <= 7 && `La dernière fois, ${quoted(last.label)} n’était pas encore complet. Rien d’anormal : c’est en y revenant que ça rentre.`,
    last && isProof(last) && daysBetween(last.date, date) <= 7 && `Tu as réussi ${quoted(last.label)} sans aide. Tu peux t’appuyer dessus.`,
    fact('obstacle', (t) => `Tu m’as dit ce qui te freine : ${t}. Alors on commence avant d’y penser : cinq minutes, je compte avec toi.`),
    fact('pourquoi', (t) => `Souviens-toi de ta raison : ${t}.`),
    fact('but', (t) => `Tu vises ${t}. Ça se joue aussi un jour ordinaire comme celui-ci.`),
    fact('passion', (t) => `On fait ça bien, et ensuite : ${t}.`),
    fact('fierte', (t) => `Tu m’as raconté ${t}. Tu sais déjà ce que ça fait d’y arriver.`),
  ].filter((l): l is string => Boolean(l))
  if (own.length > 0) return turn(own, date, moment)
  return turn(['Les cinq premières minutes sont les plus dures. Je les compte avec toi.', 'Pas besoin d’avoir envie pour commencer. L’envie arrive souvent après la première ligne.', 'Une feuille, un stylo, une ligne. Le reste suivra.'], date, moment)
}

/** Moment de la journée, pour faire tourner les phrases : matin, après-midi, soir. */
export const momentOf = (now: Date) => (minutesOfDay(now) < 12 * 60 ? 0 : minutesOfDay(now) < 18 * 60 ? 1 : 2)

export interface DailyWord {
  greeting: string
  cheer: string
  done: string
  /** Null : aucune épreuve notée, à proposer d'ajouter. */
  when: string | null
  why: string | null
  /** Le but que l'étudiant a donné, s'il n'est pas déjà dans `why`. */
  goal: string | null
}

export function dailyWord(ws: Workspace, now: Date, item: WorkItem | undefined, launched: boolean): DailyWord {
  const today = toISODate(now)
  const why = whySentence(ws, item)
  const goal = factOf(aboutOf(ws), 'but')
  return {
    greeting: greetingOf(now, aboutOf(ws).name),
    cheer: cheerFor(ws, today, momentOf(now)),
    done: doneSentence(ws, today, launched),
    when: whenSentence(ws, item, today),
    why,
    goal: goal && !why?.includes(quoted(goal)) ? `Plus loin, ton but : ${quoted(goal)}.` : null,
  }
}

