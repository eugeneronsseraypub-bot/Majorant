/**
 * Chemin jusqu'au bout de l'essentiel d'un chapitre trié, épreuve finale comprise : combien d'exercices, combien de
 * temps réel. Fonctions pures. L'utile et le bonus n'y sont pas.
 * Rien n'est promis : c'est ce que le programme proposerait si chaque exercice était réussi seul. Un raté l'allonge.
 */
import { addDays, type ISODate } from '../domain/dates'
import type { Attempt, Exercise, Workspace } from '../domain/schema'
import { STAGE_MINUTES } from './durations'
import { attemptsForSkill, isFluent, isProof } from './mastery'
import { chapterFocus, settledTest } from './priority'
import { nextExercise } from './session'
import { doneMinutesOn } from './work-time'

/** Garde-fou : au-delà, il manque des exercices et le calcul ne dirait plus rien. */
const MAX_DAYS = 21
/** Derniers jours qui donnent le rythme réel, et le nombre d'exercices réussis qu'il y faut pour s'y fier. */
const PACE_DAYS = 14
const PACE_MIN = 4
/** Tant qu'on ne sait pas : chercher, corriger et reprendre prend moitié plus de temps que l'exercice seul. */
const USUAL_PACE = 1.5
const SLOWEST = 4

/** Une estimation ne se donne pas à cinq minutes près. */
const ROUND = 15

export interface Road {
  /** Épreuve finale comprise. */
  exercises: number
  minutes: number
}

/**
 * Temps passé pour une minute d'exercice réussi : corrections, ratés, reprises et cours rouvert compris. C'est ce que
 * coûte vraiment un chapitre ; la durée des seuls exercices réussis ferait croire qu'il se boucle en deux heures.
 */
export function realPace(ws: Pick<Workspace, 'attempts' | 'spans'>, today: ISODate): number {
  const study = { attempts: ws.attempts.filter((a) => a.targetType === 'exercice'), spans: ws.spans.filter((s) => !s.key.startsWith('task:')), tasks: [], reviews: [] }
  let [spent, solved, proofs] = [0, 0, 0]
  for (let day = 0; day < PACE_DAYS; day++) {
    const date = addDays(today, -day)
    const won = study.attempts.filter((a) => a.date === date && isProof(a))
    const minutes = won.length > 0 || study.attempts.some((a) => a.date === date) ? doneMinutesOn(study, date) : 0
    // Un jour sans aucune durée connue ne dit rien du rythme.
    if (minutes === 0) continue
    spent += minutes
    proofs += won.length
    solved += won.reduce((sum, a) => sum + (a.targetMinutes ?? STAGE_MINUTES[a.stage]), 0)
  }
  return proofs < PACE_MIN ? USUAL_PACE : Math.min(SLOWEST, Math.max(1, spent / solved))
}

const solved = (e: Exercise, date: ISODate, quick: boolean): Attempt => ({
  id: `prevu:${e.id}:${date}`, createdAt: `${date}T12:00:00.000Z`, updatedAt: `${date}T12:00:00.000Z`, date, chapterId: e.chapterId, targetType: 'exercice', targetId: e.id, ...(e.variantOf && { variantOf: e.variantOf }), label: e.title,
  skillIds: e.skillIds, stage: e.stage, result: 'reussi', autonomy: 'seul', writing: null, minutes: quick ? e.targetMinutes : null, targetMinutes: e.targetMinutes, cause: null, errorId: null,
})

/** Null : chapitre non trié, connu, ou dont l'essentiel est déjà solide. */
export function roadToFinal(ws: Workspace, chapterId: string, today: ISODate): Road | null {
  const focus = chapterFocus(ws, chapterId)
  if (!focus || ws.chapters.some((c) => c.id === chapterId && c.status === 'connu')) return null
  const skills = new Set(focus.essentials.map((s) => s.id))
  let own: Workspace = { ...ws, exercises: ws.exercises.filter((e) => e.skillIds.some((id) => skills.has(id))) }
  const left = () => {
    const isSettled = settledTest(own)
    return focus.essentials.filter((s) => !isSettled(s))
  }
  /** Déjà à l'aise dans ce chapitre : la suite ira aussi vite. */
  const quick = focus.essentials.some((s) => isFluent(s.id, ws.attempts))
  const done: Exercise[] = []
  for (let day = 0; day < MAX_DAYS && left().length > 0; day++) {
    const date = addDays(today, day)
    for (const skill of left()) {
      if (attemptsForSkill(skill.id, own.attempts).some((a) => a.date === date)) continue
      const next = nextExercise(own, skill, date)
      if (next?.type !== 'exercice') continue
      done.push(next.exercise)
      own = { ...own, attempts: [...own.attempts, solved(next.exercise, date, quick)] }
    }
  }
  if (done.length === 0) return null
  const target = (e: Exercise) => e.targetMinutes ?? STAGE_MINUTES[e.stage]
  // L'épreuve finale se fait d'une traite, puis se corrige.
  const minutes = [...done, ...(focus.final ? [focus.final.exercise] : [])].reduce((sum, e) => sum + target(e), 0) * realPace(ws, today)
  return { exercises: done.length + Number(focus.final !== null), minutes: Math.max(ROUND, Math.round(minutes / ROUND) * ROUND) }
}
