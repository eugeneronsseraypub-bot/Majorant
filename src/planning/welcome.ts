/**
 * L'accueil de Jarvis à l'ouverture : où on en était, puis une petite blague. Le mot d'ami vient de `cheerFor`.
 * Le récapitulatif ne dit que ce qui est noté. La blague suit le chapitre en cours et la date. Fonctions pures.
 */
import { daysBetween, formatLongDate, formatShortDate, isLate, minutesOfDay, toISODate, weekdayOf, type ISODate } from '../domain/dates'
import type { Workspace } from '../domain/schema'
import { aboutOf, formOn } from '../pedagogy/acquaintance'
import { difficultPeriod, notedDays } from '../pedagogy/mascot'
import { isProof } from '../pedagogy/mastery'
import { effortOn, sternMood, type Demand } from './drive'
import type { WorkItem } from './engine'
import { openChapters } from './pathway'
import type { Voice } from './voice'
import { cheerFor, greetingOf, notedOn, whenSentence, whySentence } from './word'


function dayName(day: ISODate, today: ISODate): string {
  const ago = daysBetween(day, today)
  if (ago === 1) return 'Hier'
  if (ago === 2) return 'Avant-hier'
  return ago < 7 ? formatLongDate(day).split(' ')[0]! : `La dernière fois, le ${formatShortDate(day)}`
}

/** Où on en était : aujourd'hui, ou à défaut la dernière fois. */
export function recapSentence(ws: Workspace, today: ISODate, launched = false): string {
  const now = notedOn(ws, today)
  if (now) return `Aujourd’hui, déjà : ${now}.`
  if (launched) return 'Tes cinq minutes sont lancées, c’était le plus dur.'
  const last = [...notedDays(ws)].filter((d) => d < today).sort().at(-1)
  if (!last) return 'On n’a encore rien noté ensemble : le premier souvenir est à écrire.'
  const attempts = ws.attempts.filter((a) => a.date === last)
  const open = attempts.length > 0 && !attempts.some(isProof) && attempts.some((a) => a.result !== 'reussi')
  const after = daysBetween(last, today) > 2 ? ' Si tu as travaillé depuis, raconte-moi.' : open ? ' Pas encore complet : on y retourne ?' : ''
  return `${dayName(last, today)} : ${notedOn(ws, last)}.${after}`
}

/** Blagues liées au chapitre en cours : un mot de son titre suffit. */
const chapterJokes: [RegExp, string[]][] = [
  [/limite/i, [
    'J’ai voulu finir le chapitre sur les limites. On s’en approche autant qu’on veut, paraît-il.',
    'Pour tout epsilon de motivation, il existe un delta de café.',
    'Ma patience tend vers l’infini. Mon frigo, lui, tend vers zéro.',
    '0/0 : même moi, je refuse de me prononcer. C’est indéterminé.',
  ]],
  [/continu/i, [
    'La continuité, c’est le seul chapitre où lever le crayon est une faute.',
    'Cette nuit tu dormais, là non. Par continuité, il y a eu un moment à 50 %.',
  ]],
  [/dériv/i, ['J’ai dérivé une constante. Ambiance : zéro.', 'Exponentielle est la plus zen : on la dérive, elle ne change pas d’humeur.']],
  [/suite/i, ['J’ai une blague sur les suites. Elle ne converge pas, mais elle est bornée.', 'Deux suites adjacentes, c’est une histoire d’amour : elles finissent au même endroit.']],
  [/complexe/i, ['On m’a dit d’être réel. J’ai répondu que c’était plus complexe.']],
  [/matri/i, ['Chaussettes puis chaussures, ou l’inverse ? Voilà. Les matrices ne commutent pas non plus.']],
  [/polyn/i, ['Un polynôme sans racine réelle, ça existe. Il a juste une vie imaginaire.']],
  [/primitive|intégral/i, ['J’ai oublié la constante d’intégration. Elle, elle ne m’a pas oublié.']],
  [/différenti/i, ['Une équation différentielle, c’est une devinette qui bouge.']],
  [/récurrence/i, ['Si tu ris à cette blague, tu riras à la suivante. Reste à initialiser.']],
  [/logique|ensemble/i, ['L’ensemble vide est inclus partout. L’invité parfait : il ne mange rien.']],
  [/filtr/i, ['Je me suis réglé en passe-bas : j’entends surtout tes soupirs.']],
  [/oscillateur/i, ['Un lundi, je suis un oscillateur amorti : grand élan, puis de moins en moins.']],
  [/onde|interférence/i, ['Deux révisions en phase, ça s’additionne. En opposition, ça s’appelle le dimanche soir.']],
]

const everydayJokes = [
  'J’ai compté les moutons cette nuit. L’ensemble est dénombrable, mais c’est long.',
  'J’ai dormi 0,3 seconde. Ne me parle pas avant mon électricité.',
  'Mon café est virtuel. Je fais semblant depuis des mois, personne n’a rien dit.',
  'J’ai rangé mes circuits. J’ai trouvé trois « trivialement » et un signe moins à toi.',
  'Quelque part, un corrigé dit « il est clair que ». Il ment.',
  'J’ai essayé le sport. J’ai couru un programme, ça ne compte pas, apparemment.',
  'Un signe moins a disparu. Aucun suspect, mais je regarde ton brouillon.',
  'Statistiquement, ton stylo te lâchera au milieu d’un calcul. Prends-en deux.',
  'J’ai un humour de robot : ça marche une fois sur zéro. Attends, non.',
  'J’ai demandé à ta calculatrice si elle m’aimait. Syntax error.',
  'Je connais 299 blagues de maths. Les autres sont laissées en exercice.',
]
/** Réservées à l'humour taquin. */
const teasingJokes = [
  'Ton téléphone m’a dit que vous vous voyiez beaucoup. Je ne suis pas jaloux. Un peu.',
  'Ton bureau et toi, vous avez l’air en froid. Je peux organiser une rencontre.',
  'Je t’ai gardé la place. Enfin, la chaise. Elle demandait de tes nouvelles.',
]
const dateJokes: Record<string, string> = {
  '12-24': 'Ce soir, c’est réveillon : un epsilon de travail, un delta de chocolat.',
  '12-25': 'Joyeux Noël ! Ton cadeau : une journée où je ne parle pas d’epsilon. Zut.',
  '12-31': 'Dernier jour de l’année. Elle est bornée, on a la démonstration.',
  '01-01': 'Bonne année ! Initialisation réussie. Pour l’hérédité, on compte sur toi.',
  '03-14': 'Le 14 mars, c’est le jour de π. On mange une tarte, et c’est du travail.',
  '04-01': 'Demain, DS surprise de six heures. Poisson d’avril. Respire.',
}

/** La blague du moment. Null : sans humour, ou un jour où ce ne serait pas drôle. */
export function jokeFor(ws: Workspace, date: ISODate, moment: number, humor: 0 | 1 | 2): string | null {
  const form = formOn(aboutOf(ws), date)
  if (humor === 0 || form === 'a_plat' || form === 'stress' || difficultPeriod(ws, date)) return null
  const special = dateJokes[date.slice(5)]
  if (special && moment === 0) return special
  const open = openChapters(ws, date)
  const titles = ws.chapters.filter((c) => c.status === 'en_cours' && open.has(c.id)).map((c) => c.title)
  const own = chapterJokes.flatMap(([word, jokes]) => (titles.some((t) => word.test(t)) ? jokes : []))
  const everyday = [
    ...everydayJokes,
    ...(humor === 2 ? teasingJokes : []),
    ...(weekdayOf(date) === 1 ? ['Lundi : le seul jour qui revient plus souvent que les autres. Vérifié.'] : []),
  ]
  // Une fois sur deux sur le chapitre en cours : assez pour sourire, pas assez pour lasser.
  const turn = Math.abs(daysBetween('2026-01-05', date)) * 3 + moment
  const pool = own.length > 0 && turn % 2 === 0 ? own : everyday
  return pool[Math.floor(turn / 2) % pool.length]!
}

/** Moment de la journée, pour faire tourner les phrases : matin, après-midi, soir. */
export const momentOf = (now: Date) => (minutesOfDay(now) < 12 * 60 ? 0 : minutesOfDay(now) < 18 * 60 ? 1 : 2)

export interface DailyWord {
  greeting: string
  /** Où on en était, en une phrase. */
  recap: string
  /** Null : sans humour, ou un jour où ce ne serait pas drôle. */
  joke: string | null
  /** Le mot d'un ami. */
  cheer: string
  /** Du travail commencé, l'objectif loin : ni blague ni compliment à côté. Son visage, sinon null. */
  stern: 'decu' | 'determine' | null
  /** Null : aucune épreuve notée, à proposer d'ajouter. */
  when: string | null
  why: string | null
}

export function dailyWord(ws: Workspace, now: Date, item: WorkItem | undefined, launched: boolean, humor: 0 | 1 | 2 = 1, voice: Voice | null = null, demand: Demand = 2): DailyWord {
  const today = toISODate(now)
  const started = launched || notedOn(ws, today) !== null
  const { goal, held } = effortOn(ws, today, demand)
  const stern = started && goal > 0 && !held && !isLate(now) ? sternMood(now) : null
  return {
    greeting: greetingOf(now, aboutOf(ws).name),
    recap: recapSentence(ws, today, launched),
    stern,
    joke: stern ? null : jokeFor(ws, today, momentOf(now), humor),
    cheer: cheerFor(ws, today, momentOf(now), false, started, voice, demand),
    when: whenSentence(ws, item, today),
    why: whySentence(ws, item),
  }
}
