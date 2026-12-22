/**
 * Messages de Jarvis à heure fixe, calculés par l'application puis confiés au relais.
 * L'application fermée ne sait rien : chaque message ne dit que ce qui était noté au moment du calcul.
 */
import { addDays, daysBetween, formatMinutes, toISODate, type ISODate } from '../domain/dates'
import type { CoachSettings, RelayReminder } from '../domain/relay'
import type { Workspace } from '../domain/schema'
import { closing, moodOf, morningTitle, nudgeTitle, reviewTitle, type Humor } from './cheer'
import { buildDayPlan } from './engine'
import { EVENING_DAYS } from './evening'
import { slotsOn } from './timetable'

/** Minutes après le début de séance. À fond : trois relances, puis Jarvis se tait. */
const NUDGE_MINUTES = 30
const STRONG_NUDGES = [10, 25, 45]
/** Le relais accepte 40 messages : au-delà de ces jours, une seule relance par soir. */
const STRONG_DAYS = 4
const SOON_DAYS = 3

type Message = RelayReminder['messages'][number]

const toMinutes = (time: string) => {
  const [h = 0, m = 0] = time.split(':').map(Number)
  return h * 60 + m
}
const toClock = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
const at = (date: ISODate, time: string) => {
  const [y = 0, mo = 1, d = 1] = date.split('-').map(Number)
  const minutes = toMinutes(time)
  return new Date(y, mo - 1, d, Math.floor(minutes / 60), minutes % 60)
}

/** Ce qui est noté ce jour-là : essais et tâches terminées. */
export function workNoted(ws: Workspace, date: ISODate) {
  const attempts = ws.attempts.filter((a) => a.date === date)
  const tasks = ws.tasks.filter((t) => t.completedAt !== null && toISODate(new Date(t.completedAt)) === date)
  return { attempts: attempts.length, alone: attempts.filter((a) => a.result === 'reussi' && a.autonomy === 'seul').length, tasks: tasks.length }
}

function soonExam(ws: Workspace, date: ISODate): string | null {
  const exam = ws.deadlines.filter((d) => d.kind !== 'autre' && d.date >= date && daysBetween(date, d.date) <= SOON_DAYS).sort((a, b) => a.date.localeCompare(b.date))[0]
  if (!exam) return null
  const days = daysBetween(date, exam.date)
  return `${exam.title} ${days === 0 ? 'aujourd’hui' : days === 1 ? 'demain' : `dans ${days} jours`}.`
}

const nudgeText = (rank: number, evening: string, close: string) =>
  [
    rank === 0 ? `Première étape : ${evening}. Cinq minutes suffisent pour lancer la séance.\n${close}`
    : rank === 1 ? `Une feuille, un stylo, et la première ligne de : ${evening}. Je ne demande rien d’autre.`
    : `Ouvre Majorant et lance les cinq minutes : ${evening}. Et si ce soir c’est non, on repart demain, tout simplement.`,
    'Déjà fait ? Note-le dans Majorant, sinon je ne peux pas le savoir. 😉',
  ].join('\n')

/**
 * `humor` : réglage de l'étudiant (0 sans humour, 2 taquin). Les faits restent les mêmes quel qu'il soit.
 * `launched` : un départ a été mené au bout aujourd'hui, plus rien à relancer. `quietMinutes` : un
 * minuteur tourne, aucune relance avant ce délai ; les suivantes restent si l'étudiant décroche.
 */
export function coachMessages(ws: Workspace, now: Date, eveningTime: string, coach: CoachSettings, humor: Humor = 1, { launched = false, quietMinutes = 0 }: { launched?: boolean; quietMinutes?: number } = {}): Message[] {
  const today = toISODate(now)
  const messages: Message[] = []
  for (let i = 0; i < EVENING_DAYS; i++) {
    const date = addDays(today, i)
    const plan = buildDayPlan(ws, at(date, eveningTime))
    const first = plan.today[0]
    const evening = first ? `${first.title} (${formatMinutes(first.minutes)})` : null
    const noted = workNoted(ws, date)
    const started = i === 0 && (launched || noted.attempts + noted.tasks > 0)
    const mood = moodOf(ws, date)

    if (coach.morning && at(date, coach.morning) > now) {
      const slots = slotsOn(date, ws.slots, ws.settings.weekAReference).filter((s) => s.kind !== 'etude')
      const lines = [
        slots.length > 0 ? `Cours de ${slots[0]!.start} à ${slots.at(-1)!.end}.` : null,
        soonExam(ws, date),
        evening ? `Objectif du soir : ${evening}.` : null,
      ].filter((l): l is string => l !== null)
      if (lines.length > 0) messages.push({ date, time: coach.morning, title: morningTitle(date, mood), text: [...lines, closing('matin', date, humor, mood)].join('\n') })
    }

    // Le soir d'une épreuve, une seule relance : la journée a déjà été longue.
    const nudges = i < STRONG_DAYS && coach.strong !== false && mood !== 'examen' ? STRONG_NUDGES : [NUDGE_MINUTES]
    nudges.forEach((delay, rank) => {
      const minutes = toMinutes(eveningTime) + delay
      if (!coach.nudge || !evening || started || minutes >= 24 * 60 || at(date, toClock(minutes)).getTime() <= now.getTime() + quietMinutes * 60_000) return
      messages.push({ date, time: toClock(minutes), title: nudgeTitle(date, rank), text: nudgeText(rank, evening, closing('relance', date, humor, mood)) })
    })

    if (coach.review && at(date, coach.review) > now && (first || noted.attempts + noted.tasks > 0)) {
      const done = noted.attempts + noted.tasks > 0
      const tomorrow = buildDayPlan(ws, at(addDays(date, 1), eveningTime)).today[0]
      const text = [
        done && i === 0
          ? `Noté aujourd’hui : ${noted.attempts} essai${noted.attempts > 1 ? 's' : ''}${noted.alone > 0 ? `, dont ${noted.alone} réussi${noted.alone > 1 ? 's' : ''} seul` : ''}${noted.tasks > 0 ? `, ${noted.tasks} tâche${noted.tasks > 1 ? 's' : ''} terminée${noted.tasks > 1 ? 's' : ''}` : ''}.`
          : 'Note dans Majorant ce que tu as fait aujourd’hui : demain, ton programme en tiendra compte.',
        tomorrow ? `Demain : ${tomorrow.title}.` : null,
        closing('bilan', date, humor, mood),
      ].filter((l): l is string => l !== null)
      messages.push({ date, time: coach.review, title: reviewTitle(done && i === 0, i === 0 && noted.alone > 0), text: text.join('\n') })
    }
  }
  return messages
}
