/**
 * L'exigence de Jarvis, voulue par l'étudiant : une petite soirée ne lui suffit pas, et arrêter trop tôt doit coûter.
 * Il juge un choix (repousser, arrêter), jamais la personne ; il ne cite personne d'autre.
 * Rien à exiger en « Douce », un jour « À plat » ou « Du stress », le jour d'une épreuve, ni tard le soir. Fonctions pures.
 */
import { toISODate, weekdayOf, type ISODate } from '../domain/dates'
import type { Workspace } from '../domain/schema'
import { aboutOf, formOn } from '../pedagogy/acquaintance'
import { doneMinutesOn } from '../pedagogy/work-time'

export type Demand = 1 | 2 | 3
/** « Si je travaille une ou deux heures par soir, il ne doit pas être content. » */
const LEAST_MINUTES = 180

export interface Effort {
  /** Minutes notées. Ce qui n'est pas noté est inconnu. */
  done: number
  /** Zéro : rien n'est exigé ce jour-là. */
  goal: number
  /** Du travail est noté, mais moins que l'objectif. */
  short: boolean
  held: boolean
}

/** Temps visé : celui des réglages, trois heures au moins. Un jour réglé à zéro reste libre. */
export function goalOn(ws: Workspace, date: ISODate, demand: Demand = 2): number {
  const form = formOn(aboutOf(ws), date)
  if (demand === 1 || form === 'a_plat' || form === 'stress') return 0
  if (ws.deadlines.some((d) => d.date === date && (d.kind === 'ds' || d.kind === 'concours'))) return 0
  const target = weekdayOf(date) >= 6 ? ws.settings.weekendMinutes : ws.settings.weekdayMinutes
  return target === 0 ? 0 : Math.max(LEAST_MINUTES, target)
}

/** `extra` : minutes du minuteur en cours, pas encore notées. */
export function effortOn(ws: Workspace, date: ISODate, demand: Demand = 2, extra = 0): Effort {
  const done = doneMinutesOn(ws, date) + extra
  const goal = goalOn(ws, date, demand)
  const noted = extra > 0 || ws.attempts.some((a) => a.date === date) || ws.tasks.some((t) => t.completedAt !== null && toISODate(new Date(t.completedAt)) === date) || ws.reviews.some((r) => r.date === date)
  return { done, goal, short: noted && done < goal, held: goal > 0 && done >= goal }
}

/** Son visage tant que l'objectif est loin : le soir, il a eu le temps d'y croire. */
export const sternMood = (now: Date) => (now.getHours() >= 20 ? 'decu' as const : 'determine' as const)

/** Rien n'est commencé. */
export const pushLines = [
  'Tu attends quoi, l’envie ? Elle arrive à la troisième ligne, jamais avant.',
  'Un majorant ne se fabrique pas le jour du concours. Ça se joue un jour comme celui-ci.',
  'Tu sais exactement ce que tu devrais faire, là. Moi aussi. Alors on y va.',
  'Si tu refermes l’appli maintenant, on saura tous les deux pourquoi.',
  'Tu veux viser tout en haut ? Alors prouve-le avant de regarder autre chose.',
  'Ce que tu repousses ne disparaît pas. Ça t’attend, en plus gros.',
  'Deux minutes à hésiter, c’est déjà deux minutes perdues. Assieds-toi.',
]

/** Commencé, mais loin du compte. */
export const moreLines = [
  'Ça, c’était l’échauffement. J’attends la suite.',
  'Je ne suis pas encore content. Et toi, honnêtement ?',
  'Personne n’est devenu majorant en se contentant de commencer.',
  'Tout se joue maintenant : le début est fait, et tu voudrais filer.',
  'Tu peux faire nettement mieux que ça ce soir. On le sait tous les deux.',
  'Encore une. Pas demain : maintenant, pendant que c’est chaud.',
  'Viser le maximum et rendre le minimum : il y a une contradiction dans ta copie.',
]

/** Il veut arrêter avant l'objectif. */
export const quitLines = [
  'Rien ne t’oblige à arrêter. C’est toi qui lâches. Assume, ou reprends le stylo.',
  'C’est fatigant, ou c’est juste difficile ? Si c’est difficile, partir, c’est fuir.',
  'Dans une heure, tu regretteras d’avoir arrêté. Jamais d’avoir continué.',
  'Reculer devant une ligne, ça porte un nom. Reste, et je n’aurai pas à le dire.',
  'Tu t’apprêtes à te décevoir pour un peu de confort. Mauvais échange.',
  'Le toi du concours te regarde partir. Tu lui dis quoi ?',
]

/** Il repousse le départ. */
export const dodgeLines = [
  'Pas maintenant… donc quand ? Réponds-toi franchement.',
  'Tu as ouvert cet écran pour t’y mettre. Reculer ici, c’est choisir de perdre.',
  'Cinq minutes, et même ça, tu le repousses ? Allez. Une feuille.',
]

/** Objectif atteint : là, et seulement là, il est content. */
export const heldLines = [
  'Là, oui. Ça, c’est une journée de majorant.',
  'Objectif tenu. J’ai cherché quoi redire, je n’ai rien trouvé.',
  'Tu avais mille raisons d’arrêter avant. Tu as tenu. Respect.',
  'Voilà ton vrai niveau d’exigence. Demain, on refait pareil.',
]
