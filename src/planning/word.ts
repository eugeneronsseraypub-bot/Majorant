/**
 * Ce que Jarvis dit de la journée : ce qui est noté, ce qui vient, pour quand, dans quel but.
 * Chaque phrase s'appuie sur une donnée de Majorant. Ce que l'étudiant a confié oriente le choix
 * des mots, mais ne lui est jamais récité.
 * Ce qui n'est pas noté est inconnu : il le dit. Son exigence est dans `drive.ts`. Fonctions pures.
 */
import { daysBetween, formatLongDate, formatMinutes, isLate, minutesOfDay, toISODate, type ISODate } from '../domain/dates'
import type { Attempt, Deadline, Workspace } from '../domain/schema'
import { aboutOf, factOf, formOn, needsOf, type Need } from '../pedagogy/acquaintance'
import { streak, weekRecap } from '../pedagogy/mascot'
import { isProof, skillMastery } from '../pedagogy/mastery'
import { doneMinutesOn } from '../pedagogy/work-time'
import { dodgeLines, effortOn, heldLines, moreLines, pushLines, quitLines, type Demand } from './drive'
import type { WorkItem } from './engine'
import { provenLines } from './habits'
import { writtenWord, type Moment, type Voice } from './voice'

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
  const minutes = doneMinutesOn(ws, date)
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

/** À quoi sert la mission dans le chapitre. */
export function whySentence(ws: Workspace, item: WorkItem | undefined): string | null {
  const chapter = item && ws.chapters.find((c) => c.id === chapterIdOf(ws, item))
  if (chapter) {
    const skills = ws.skills.filter((s) => s.chapterId === chapter.id)
    const solid = skills.filter((s) => skillMastery(s.id, ws.attempts).level >= 3).length
    // Sans son numéro : « 7. Équations… » se couperait après le point.
    const name = quoted(chapter.title.replace(/^\d+[A-Z]?\. /, ''))
    if (chapter.status === 'connu') return `Tu connais ${name} : un exercice pour ne pas le perdre.`
    if (skills.length === 0) return `Pour avancer dans ${name}.`
    if (solid === 0) return `Pour rendre solides les compétences de ${name}.`
    return `Déjà ${solid} compétence${solid > 1 ? 's' : ''} solide${solid > 1 ? 's' : ''} sur ${skills.length} dans ${name}.`
  }
  return null
}

/** Tourne avec le jour et le moment. Le décalage évite de retomber chaque jour sur la même phrase quand la liste en compte 3, 6 ou 9. */
function turn<T>(items: T[], date: ISODate, moment: number): T {
  const step = Math.abs(daysBetween('2026-01-05', date)) * 3
  return items[(step + moment + (items.length % 3 === 0 ? Math.floor(step / items.length) : 0)) % items.length]!
}

/** Exigence « Douce » : un ami qui donne envie de s'y mettre, sans rien réclamer. */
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

/** Un conseil par besoin deviné. Jarvis en tient compte ; il ne dit pas d'où il le tient. */
const advice: Record<Need, string> = {
  ecran: 'Petite expérience : l’écran dans la pièce d’à côté, cinq minutes. Il survivra.',
  fatigue: 'On prend la question la plus facile d’abord. L’énergie vient souvent en route.',
  choix: 'Ne choisis rien, c’est déjà fait. Ouvre, et lis la première ligne.',
  peur: 'Ce brouillon, personne ne le notera. Rature autant que tu veux.',
  envie: 'L’envie est en retard, comme d’habitude. On commence sans elle, elle nous rejoindra.',
  entraide: 'Envoie une question du chapitre à quelqu’un de ta classe, et demande-lui la sienne. À deux, ça va plus vite.',
  soiree: 'Fixe l’heure où tu t’arrêtes, et tiens-la. La soirée appartient aussi aux gens que tu aimes.',
  apres: 'Choisis maintenant ce que tu feras de bien après. On commence mieux quand on connaît la fin.',
  pousser: 'Aujourd’hui, prends la question que tu aurais laissée pour la fin. Oui, celle-là.',
  rassurer: 'Prends ton temps. Comprendre une seule ligne pour de bon, c’est déjà avancer.',
  bonne_heure: 'C’est ton meilleur créneau de la journée. On lui donne le plus dur ?',
}

/** Hors exigence « Douce », aucun conseil n'invite à s'arrêter. */
const firmAdvice: Partial<Record<Need, string>> = {
  ecran: 'L’écran dans la pièce d’à côté, et pas pour cinq minutes. Il survivra. Ton chapitre, moins.',
  peur: 'Ce brouillon, personne ne le notera. Il n’y a rien à craindre, et rien à attendre non plus.',
  envie: 'L’envie ne viendra pas te chercher. Commence sans elle, comme les jours qui comptent.',
  soiree: 'Une vraie fin de soirée, ça se gagne. Elle commence par une page ouverte, maintenant.',
  apres: 'Le reste sera bien meilleur quand ce sera fait. Vraiment fait, pas à moitié.',
  rassurer: 'Une ligne comprise pour de bon, puis la suivante. Lentement s’il le faut, mais sans t’arrêter.',
}

/**
 * Le mot d'un ami : celui que Claude a écrit pour ce moment, sinon une phrase préparée, choisie
 * d'après ses progrès, son dernier essai et ce dont il a besoin. Pour l'accueil et les
 * notifications ; la citation du widget vient de `quotes.ts` et n'est jamais la même.
 * `shown` : la phrase s'affichera sur un écran verrouillé, que d'autres peuvent lire. Ce qu'il a
 * confié (forme, ce qui le freine, ses raisons) n'y paraît jamais.
 */
export function cheerFor(ws: Workspace, date: ISODate, moment = 0, shown = false, started = notedOn(ws, date) !== null, voice: Voice | null = null, demand: Demand = 2): string {
  const { done, goal, held } = effortOn(ws, date, demand)
  const more = started && goal > 0 && !held
  const moments: Moment[] = ['morning', 'afternoon', 'evening']
  const written = writtenWord(voice, ws, date, started ? (more ? 'more' : 'done') : moments[moment] ?? 'evening')
  if (written) return written
  const about = aboutOf(ws)
  const form = formOn(about, date)
  if (shown && (form === 'a_plat' || form === 'stress')) return 'Aujourd’hui, une seule chose. Mais on la fait pour de bon.'
  if (form === 'a_plat') return `Une seule chose aujourd’hui, mais on la fait pour de bon.${factOf(about, 'recharge') ? ' Ensuite, quelque chose qui te fait vraiment du bien.' : ''}`
  if (form === 'stress') return 'On réduit le problème : une seule question, la première. Le reste attendra.'
  if (held) return turn(heldLines, date, moment)
  if (more) return turn([...(done > 0 ? [`${formatMinutes(done)} notées, ${formatMinutes(goal)} visées. Tu trouves que le compte y est ?`] : []), ...provenLines(ws, moreLines)], date, moment)
  const recap = weekRecap(ws, date)
  const run = streak(ws, date)
  const last = [...ws.attempts].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)
  const recent = last && daysBetween(last.date, date) <= 7 ? last : undefined
  const own = [
    recap.skillsUp > 0 && `${plural(recap.skillsUp, 'compétence')} en hausse cette semaine. Je suis un robot, mais là, je souris.`,
    run >= 2 && `${run} jours d’affilée. Je commence à parler de toi aux autres robots.`,
    recent && !isProof(recent) && `${quoted(recent.label, 38)} t’a résisté ? Deuxième manche. Je parie sur toi.`,
    recent && isProof(recent) && `${quoted(recent.label, 38)}, réussi sans aide. Ça, personne ne te le reprend.`,
    // Sur un écran verrouillé, même un conseil en dirait trop.
    ...(shown || started ? [] : needsOf(about, moment).map((need) => (demand > 1 && firmAdvice[need]) || advice[need])),
  ].filter((l): l is string => Boolean(l))
  const simple = started ? wellDone : provenLines(ws, demand > 1 ? pushLines : toStart)
  const mixed = Array.from({ length: Math.max(own.length, simple.length) }, (_, i) => [own[i], simple[i]]).flat().filter((l): l is string => Boolean(l))
  return turn(mixed, date, moment)
}

/**
 * Ce que Jarvis dit quand l'étudiant veut arrêter, ou repousser le départ. Null : rien à redire,
 * l'objectif est tenu, la journée est difficile, ou il est l'heure de dormir. `extra` : minutes du minuteur en cours. `rank` : quelle phrase, si l'heure ne suffit pas.
 */
export function quitWord(ws: Workspace, now: Date, demand: Demand, voice: Voice | null = null, { extra = 0, dodge = false, rank = Math.floor(minutesOfDay(now) / 10) } = {}): string | null {
  const date = toISODate(now)
  const { goal, held } = effortOn(ws, date, demand, extra)
  if (goal === 0 || held || isLate(now)) return null
  if (dodge) return turn(provenLines(ws, dodgeLines), date, now.getHours())
  // Une fois sur deux le mot de Claude ; la phrase change toutes les dix minutes, pour ne pas s'user.
  return (rank % 2 === 0 && writtenWord(voice, ws, date, 'quit')) || turn(provenLines(ws, quitLines), date, rank)
}
