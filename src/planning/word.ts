/**
 * Ce que Jarvis dit de la journée : ce qui est noté, ce qui vient, pour quand, dans quel but.
 * Chaque phrase s'appuie sur une donnée de Majorant ou sur ce que l'étudiant lui a raconté.
 * Ce qui n'est pas noté est inconnu : il le dit, sans reproche. Fonctions pures.
 */
import { daysBetween, formatLongDate, formatMinutes, toISODate, type ISODate } from '../domain/dates'
import type { Attempt, Deadline, Workspace } from '../domain/schema'
import { aboutOf, factOf, formOn } from '../pedagogy/acquaintance'
import { streak, weekRecap } from '../pedagogy/mascot'
import { isProof, skillMastery } from '../pedagogy/mastery'
import type { WorkItem } from './engine'

/** Au-delà, une épreuve est trop loin pour dire « pour quand ». */
const EXAM_DAYS = 45
const MAX_QUOTED = 60

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`
const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)
export const quoted = (text: string, max = MAX_QUOTED) => `« ${text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text.replace(/[.!\s]+$/, '')} »`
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

/** Tourne avec le jour et le moment. Le décalage évite de retomber chaque jour sur la même phrase quand la liste en compte 3, 6 ou 9. */
function turn<T>(items: T[], date: ISODate, moment: number): T {
  const step = Math.abs(daysBetween('2026-01-05', date)) * 3
  return items[(step + moment + (items.length % 3 === 0 ? Math.floor(step / items.length) : 0)) % items.length]!
}

/** Un ami qui donne envie de s'y mettre, sans promesse ni leçon. */
const toStart = [
  'Allez, viens. Cinq minutes, et si c’est nul, tu m’en voudras à moi.',
  'Pas besoin d’être au top. Viens comme tu es : on fait une chose, et bien.',
  'On ne va pas tout faire. Juste la première ligne, et on voit.',
  'Je n’ai pas de bras, sinon je tiendrais ton stylo. Commence, je reste là.',
  'Le toi de ce soir va te remercier. Moi aussi, d’ailleurs.',
  'Si tu bloques, on bloquera à deux. C’est déjà moins long.',
]
const wellDone = [
  'Franchement, bien joué. La suite, c’est du bonus.',
  'T’y mettre, c’était ça, le vrai exercice. Il est fait.',
  'Tu m’impressionnes un peu, là. Ne le répète pas.',
  'Encore un peu, ou pause ? Les deux réponses sont bonnes.',
]

/**
 * Le mot d'un ami, tiré de ce qui est vrai pour l'étudiant : ses progrès, son dernier essai, ce
 * qu'il a raconté, en alternance avec des encouragements simples. Pour l'accueil et les
 * notifications ; la citation du widget vient de `quotes.ts` et n'est jamais la même.
 * `shown` : la phrase s'affichera sur un écran verrouillé, que d'autres peuvent lire. Ce qu'il a
 * confié (forme, ce qui le freine, ses raisons) n'y paraît jamais.
 */
export function cheerFor(ws: Workspace, date: ISODate, moment = 0, shown = false, started = notedOn(ws, date) !== null): string {
  const about = aboutOf(ws)
  const form = formOn(about, date)
  const recharge = factOf(about, 'recharge')
  if (shown && (form === 'a_plat' || form === 'stress')) return 'Aujourd’hui, on vise court : cinq minutes, puis tu décides.'
  if (form === 'a_plat') return `Tu m’as dit que tu étais à plat. On vise court : cinq minutes, puis tu décides.${recharge ? ` Et après : ${quoted(recharge)}.` : ''}`
  if (form === 'stress') return 'Tu m’as parlé de stress. On réduit le problème : une seule question, la première. Le reste attendra.'
  const recap = weekRecap(ws, date)
  const run = streak(ws, date)
  const last = [...ws.attempts].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)
  const recent = last && daysBetween(last.date, date) <= 7 ? last : undefined
  const fact = (id: Parameters<typeof factOf>[1], say: (text: string) => string) => {
    const text = shown && id !== 'but' && id !== 'passion' ? null : factOf(about, id)
    return text ? say(quoted(text)) : null
  }
  const own = [
    recap.skillsUp > 0 && `${plural(recap.skillsUp, 'compétence')} en hausse cette semaine. Je suis un robot, mais là, je souris.`,
    run >= 2 && `${run} jours d’affilée. Je commence à parler de toi aux autres robots.`,
    recent && !isProof(recent) && `${quoted(recent.label, 38)} t’a résisté ? Deuxième manche. Je parie sur toi.`,
    recent && isProof(recent) && `${quoted(recent.label, 38)}, réussi sans aide. Ça, personne ne te le reprend.`,
    fact('obstacle', (t) => `Ce qui te freine, tu me l’as dit : ${t}. On le prend de vitesse, cinq minutes ?`),
    fact('pourquoi', (t) => `Tu te souviens pourquoi tu fais ça ? ${t}. Moi, je m’en souviens.`),
    fact('but', (t) => `${t} : je garde ça en tête pour nous deux. Aujourd’hui, une petite étape.`),
    fact('passion', (t) => `On fait ça bien, et après : ${t}. Marché conclu ?`),
    fact('fierte', (t) => `Repense à ça : ${t}. C’était toi, et c’est encore toi.`),
  ].filter((l): l is string => Boolean(l))
  const simple = started ? wellDone : toStart
  const mixed = Array.from({ length: Math.max(own.length, simple.length) }, (_, i) => [own[i], simple[i]]).flat().filter((l): l is string => Boolean(l))
  return turn(mixed, date, moment)
}
