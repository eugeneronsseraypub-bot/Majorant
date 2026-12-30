/**
 * Départ en cinq minutes : le plus dur est de commencer, donc une seule chose à faire et rien à choisir.
 * Fonctions pures : la première action concrète d'une activité, et ce que dit Jarvis minute par minute.
 */
import type { ISODate } from '../domain/dates'
import type { Exercise, Task, Workspace } from '../domain/schema'
import { errorCycle } from '../pedagogy/error-cycle'
import { practiceMethod } from '../pedagogy/method'
import { chapterProgress } from '../pedagogy/progress'
import { courseOf, skillSession, unknownCourse } from '../pedagogy/session'
import { rotate, type Humor, type Mood } from './cheer'
import type { WorkItem } from './engine'
import { trainingOf } from './training'

export const LAUNCH_MINUTES = 5
const EVENING_WINDOW_MINUTES = 120
export const LAUNCH_MS = LAUNCH_MINUTES * 60_000
const SHOWN_POINTS = 4
/** Rien de lancé aujourd'hui, ou à peine : l'aide au départ sert encore. */
export const isCold = (launched: boolean, doneMinutes: number) => !launched && doneMinutes < LAUNCH_MINUTES

export interface LaunchTarget {
  /** Même clé que le minuteur : « task:<id> », « exercise:<id> », ou « depart:<activité> ». */
  key: string
  title: string
  method: string
  minutes: number | null
  /** Écran où continuer ensuite. */
  back: string
  /** Le premier geste, faisable sans réfléchir. */
  first: string
  /** Ce qu'il faut écrire de mémoire, s'il y a lieu. */
  points: string[]
}

const taskFirst: Record<Task['kind'], string> = {
  cours: 'Ouvre ton cours et écris le titre du chapitre en haut d’une feuille.',
  td: 'Recopie l’énoncé du premier exercice.',
  dm: 'Ouvre le sujet et recopie la première question.',
  revision: 'Cours fermé, écris trois choses dont tu te souviens.',
  colle: 'Écris de mémoire l’énoncé de la première question de cours.',
  ds: 'Ouvre un sujet et lis-le en entier, stylo en main.',
  autre: 'Sors ce qu’il te faut et fais le premier geste.',
}
const EXERCISE_FIRST = 'Recopie l’énoncé, puis écris ta première idée, même fausse.'
const RECALL_FIRST = 'Cours fermé, écris de mémoire :'

const exerciseTarget = (exercise: Exercise, back: string): LaunchTarget => ({
  key: `exercise:${exercise.id}`, title: exercise.title, method: practiceMethod(exercise.stage), minutes: exercise.targetMinutes, back, first: EXERCISE_FIRST, points: [],
})

export function launchTarget(ws: Workspace, item: WorkItem, today: ISODate): LaunchTarget {
  const base = { key: `depart:${item.key}`, title: item.title, method: item.method, minutes: null, points: [] }
  switch (item.source) {
    case 'task': {
      const task = ws.tasks.find((t) => t.id === item.refId)
      return { ...base, key: `task:${item.refId}`, minutes: item.minutes, back: '/', first: taskFirst[task?.kind ?? 'autre'] }
    }
    case 'practice': {
      const chosen = ws.exercises.find((e) => e.id === item.exerciseId)
      if (chosen) return exerciseTarget(chosen, '/')
      const skill = ws.skills.find((s) => s.id === item.skillId)
      const back = skill ? `/seance/${skill.id}` : `/chapitre/${item.refId}`
      const next = skill ? skillSession(ws, skill, today).next : chapterProgress(ws, item.refId, today).next
      if (next?.type === 'exercice') return exerciseTarget(next.exercise, back)
      if (next?.type === 'connaissance') {
        const course = skill ? unknownCourse(ws, skill, courseOf(ws, skill, today).items) : []
        const titles = [next.item, ...course.filter((k) => k.id !== next.item.id)].map((k) => k.title)
        return { ...base, back, first: RECALL_FIRST, points: titles.slice(0, SHOWN_POINTS) }
      }
      return { ...base, back, first: 'Ouvre ton cours à la bonne page et écris le titre sur ta feuille.' }
    }
    case 'recall':
      return { ...base, back: '/recitation', first: RECALL_FIRST, points: trainingOf(ws, today, () => 0).recall.slice(0, SHOWN_POINTS).map((k) => k.title) }
    case 'error-review': {
      const due = ws.errors.find((e) => e.nextReviewOn !== null && e.nextReviewOn <= today)
      const next = due && errorCycle(ws, due, today).next
      if (next?.type === 'exercice') return exerciseTarget(next.exercise, '/progression/erreurs')
      return { ...base, back: '/progression/erreurs', first: 'Écris ce que tu ferais autrement cette fois :', points: due ? [due.description] : [] }
    }
    case 'chapter-review':
      return { ...base, back: `/chapitre/${item.refId}`, first: 'Feuille blanche : écris le titre du chapitre, puis tout ce qui te revient.' }
    case 'deadline-prep': {
      const deadline = ws.deadlines.find((d) => d.id === item.refId)
      const chapters = ws.chapters.filter((c) => deadline?.chapterIds.includes(c.id)).map((c) => c.title)
      return { ...base, back: '/travail/echeances', first: 'Écris les chapitres au programme et note en face « sûr » ou « fragile ».', points: chapters.slice(0, SHOWN_POINTS) }
    }
  }
}

/** Une notification touchée le soir, dans les deux heures qui suivent le début de séance, lance le départ. */
export function isLaunchTime(now: Date, sessionStart: string | null): boolean {
  if (!sessionStart) return false
  const [h = 0, m = 0] = sessionStart.split(':').map(Number)
  const since = now.getHours() * 60 + now.getMinutes() - (h * 60 + m)
  return since >= 0 && since <= EVENING_WINDOW_MINUTES
}

/** Une réplique par minute, puis celle de la réussite. Jamais de reproche ni de comparaison. */
const lines: Record<Humor, string[]>[] = [
  {
    0: ['Écris la première ligne. Rien d’autre ne compte.'],
    1: ['C’est parti ! Écris, même de travers.', 'Moteur allumé. La première ligne, et c’est tout.'],
    2: ['Décollage ! La feuille est blanche, plus pour longtemps.', 'Go ! Le canapé attendra, il a toute la vie.'],
  },
  {
    0: ['Une minute de faite. Continue.'],
    1: ['Une minute ! Tu as déjà fait le plus dur : t’asseoir.', 'Une minute. La feuille n’est plus blanche, avoue.'],
    2: ['Une minute ! Récurrence initialisée, il ne reste que l’hérédité.', 'Une minute. Je sens l’inertie changer de camp.'],
  },
  {
    0: ['Deux minutes. Une ligne après l’autre.'],
    1: ['Deux minutes. Garde le stylo en mouvement !', 'Deux minutes. Bloqué ? Écris ce que tu cherches.'],
    2: ['Deux minutes. Newton n’avait pas mieux commencé.', 'Deux minutes. Ton cerveau vient de finir ses mises à jour.'],
  },
  {
    0: ['Trois minutes. Plus de la moitié.'],
    1: ['Trois minutes, plus de la moitié ! On ne lâche rien.', 'Trois minutes. Tu es dedans, continue !'],
    2: ['Trois minutes ! La procrastination demande une prolongation : refusée.', 'Trois minutes. Convergence en vue.'],
  },
  {
    0: ['Dernière minute.'],
    1: ['Dernière minute ! Va au bout de ta ligne.', 'Dernière minute, à fond !'],
    2: ['Dernière minute ! Même π n’irait pas plus loin.', 'Dernière minute. Finis en beauté.'],
  },
  {
    0: ['Cinq minutes. Le plus dur est fait.'],
    1: ['Cinq minutes ! Le plus dur est derrière toi.', 'Cinq minutes ! C’est lancé, et c’est toi qui l’as fait.'],
    2: ['Cinq minutes ! Première loi de Newton : maintenant, ça avance tout seul.', 'Cinq minutes ! Démarrage démontré. CQFD.'],
  },
]

/** `mood` : pas de blague la veille ou le jour d'une épreuve, ni quand les exercices résistent. */
export function launchLine(elapsed: number, today: ISODate, humor: Humor, mood: Mood): string {
  const step = Math.min(lines.length - 1, Math.max(0, Math.floor(elapsed / 60_000)))
  return rotate(lines[step]![mood === 'normal' ? humor : Math.min(humor, 1) as Humor], today, 'relance')
}
