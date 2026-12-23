/**
 * Messages de Jarvis à heure fixe, calculés par l'application puis confiés au relais.
 * L'application fermée ne sait rien : chaque message ne dit que ce qui était noté au moment du calcul.
 */
import { addDays, formatMinutes, minutesOfDay, toISODate, type ISODate } from '../domain/dates'
import type { CoachSettings, RelayReminder } from '../domain/relay'
import type { Workspace } from '../domain/schema'
import { aboutOf, classesOn, isDayOff } from '../pedagogy/acquaintance'
import { closing, moodOf, morningTitle, nudgeTitle, returnTitle, reviewTitle, visitTitle, type Humor } from './cheer'
import { effortOn, type Demand } from './drive'
import { buildDayPlan } from './engine'
import { EVENING_DAYS } from './evening'
import { usualStart } from './habits'
import type { Voice } from './voice'
import { cheerFor, notedOn, quitWord, whenSentence, whySentence } from './word'

/** Minutes après le début de séance. À fond : trois relances, puis Jarvis se tait. */
const NUDGE_MINUTES = 30
const STRONG_NUDGES = [10, 25, 45]
/** Le relais accepte 40 messages : au-delà de ces jours, une seule relance par soir. */
const STRONG_DAYS = 3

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

/** Passages dans la journée : deux les jours sans cours, un après les cours sinon. Les plus proches seulement. */
const VISIT_DAYS = 4
const FREE_VISITS = ['10:30', '15:00']
const AFTER_CLASS = '17:45'
const REST_MINUTES = 30
/** Un passage trop près de la séance ferait doublon avec le programme du soir. */
const BEFORE_EVENING = 60

/** Un jour libre, passer juste avant l'heure où il commence d'habitude : ni trop tôt pour être ignoré, ni trop tard. */
const AHEAD_MINUTES = 20
const EARLIEST_VISIT = 8 * 60
const NOON = 12 * 60
function freeVisits(ws: Workspace, date: ISODate): string[] {
  const usual = usualStart(ws, date, true)
  if (!usual) return FREE_VISITS
  const [morning, afternoon] = FREE_VISITS.map(toMinutes) as [number, number]
  const before = Math.max(EARLIEST_VISIT, usual.minutes - AHEAD_MINUTES)
  return (before < NOON ? [Math.min(morning, before), afternoon] : [morning, Math.min(17 * 60, before)]).map(toClock)
}

/** Heures des passages de ce jour, avant la séance du soir. */
export function visitTimes(ws: Workspace, date: ISODate, eveningTime: string): string[] {
  const last = classesOn(ws, date).at(-1)
  const times = isDayOff(ws, date) ? freeVisits(ws, date) : [last ? toClock(Math.ceil((toMinutes(last.end) + REST_MINUTES) / 5) * 5) : AFTER_CLASS]
  return times.filter((t) => toMinutes(t) <= toMinutes(eveningTime) - BEFORE_EVENING)
}

/** Arrêt avant l'objectif : minutes après le dernier travail noté. Plus rien après cette heure, il faut dormir. */
const RETURN_MINUTES = [25, 60]
const LAST_RETURN = 22 * 60
/** Départ lancé mais rien de noté : une seule relance, on ne sait pas s'il travaille. */
const UNKNOWN_RETURN = [60]

/** Heure du dernier travail noté ce jour-là, en minutes ; null si rien ne l'est. */
function lastNotedAt(ws: Workspace, date: ISODate): number | null {
  const moments = [...ws.attempts.filter((a) => a.date === date).map((a) => a.createdAt), ...ws.tasks.flatMap((t) => (t.completedAt ? [t.completedAt] : []))].map((m) => new Date(m)).filter((m) => toISODate(m) === date)
  return moments.length > 0 ? Math.max(...moments.map(minutesOfDay)) : null
}

/** Quand revenir le chercher : jamais avant la séance un jour de cours. */
function returnTimes(ws: Workspace, date: ISODate, eveningTime: string): string[] {
  const last = lastNotedAt(ws, date)
  const from = last === null ? toMinutes(eveningTime) : isDayOff(ws, date) ? last : Math.max(last, toMinutes(eveningTime))
  return (last === null ? UNKNOWN_RETURN : RETURN_MINUTES).map((delay) => from + delay).filter((m) => m <= LAST_RETURN).map(toClock)
}

const firmNudge = (rank: number, evening: string, own: string, close: string) =>
  [
    rank === 0 ? `Première étape : ${evening}. Cinq minutes suffisent pour lancer la séance.\n${own}\n${close}`
    : rank === 1 ? `Tu repousses, et tu le sais. Pose tout, prends une feuille : ${evening}.`
    : `Dernier appel. Soit tu ouvres ce cahier, soit tu choisis de lâcher ta soirée : ${evening}. Personne ne décide à ta place.`,
    'Déjà fait ? Note-le dans Majorant, sinon je ne peux pas le savoir. 😉',
  ].join('\n')
const nudgeText = (rank: number, evening: string, own: string, close: string) =>
  [
    rank === 0 ? `Première étape : ${evening}. Cinq minutes suffisent pour lancer la séance.\n${own}\n${close}`
    : rank === 1 ? `Une feuille, un stylo, et la première ligne de : ${evening}. Je ne demande rien d’autre.`
    : `Ouvre Majorant et lance les cinq minutes : ${evening}. Et si ce soir c’est non, on repart demain, tout simplement.`,
    'Déjà fait ? Note-le dans Majorant, sinon je ne peux pas le savoir. 😉',
  ].join('\n')

/** Le relais garde quarante messages, dont un programme par soir. */
const MAX_MESSAGES = 40 - EVENING_DAYS

/**
 * `humor` : réglage de l'étudiant (0 sans humour, 2 taquin). Les faits restent les mêmes quel qu'il soit.
 * `launched` : un départ a été mené au bout aujourd'hui, plus rien à relancer. `quietMinutes` : un
 * minuteur tourne, aucune relance avant ce délai ; les suivantes restent si l'étudiant décroche.
 * `demand` : au-delà de « Douce », s'arrêter avant l'objectif fait revenir Jarvis.
 */
export function coachMessages(ws: Workspace, now: Date, eveningTime: string, coach: CoachSettings, humor: Humor = 1, { launched = false, quietMinutes = 0, voice = null, demand = 2 }: { launched?: boolean; quietMinutes?: number; voice?: Voice | null; demand?: Demand } = {}): Message[] {
  const today = toISODate(now)
  const { name } = aboutOf(ws)
  const messages: Message[] = []
  for (let i = 0; i < EVENING_DAYS; i++) {
    const date = addDays(today, i)
    const plan = buildDayPlan(ws, at(date, eveningTime))
    const first = plan.today[0]
    const evening = first ? `${first.title} (${formatMinutes(first.minutes)})` : null
    const noted = i === 0 ? notedOn(ws, date) : null
    const alone = i === 0 ? workNoted(ws, date).alone : 0
    const started = i === 0 && (launched || noted !== null)
    const mood = moodOf(ws, date)
    const firm = demand > 1
    const effort = effortOn(ws, date, demand)
    const short = started && effort.goal > 0 && !effort.held
    // Programme vidé mais objectif loin : la suite se prend dans ce qui pouvait attendre.
    const more = first ?? (short ? plan.later[0] : undefined)
    const onward = more ? `${more.title} (${formatMinutes(more.minutes)})` : null
    const reserve = onward ? `La suite : ${onward}.` : 'Programme vidé, objectif loin : reprends un exercice raté, ou avance le chapitre suivant.'
    const count = effort.done > 0 ? `${formatMinutes(effort.done)} notées sur ${formatMinutes(effort.goal)}` : null
    const when = whenSentence(ws, first, date)
    const why = whySentence(ws, first)
    const later = (time: string) => at(date, time).getTime() > now.getTime() + quietMinutes * 60_000

    if (coach.morning && at(date, coach.morning) > now) {
      const slots = classesOn(ws, date)
      // Demain matin, « hier » est aujourd'hui : ce qui est déjà noté se dit. Plus loin, on n'en sait rien.
      const yesterday = i <= 1 ? notedOn(ws, addDays(date, -1)) : null
      const lines = [
        yesterday && `Hier : ${yesterday}.`,
        slots.length > 0 ? `Cours de ${slots[0]!.start} à ${slots.at(-1)!.end}.` : isDayOff(ws, date) ? 'Pas de cours aujourd’hui : la journée est à toi.' : null,
        evening ? `Objectif du soir : ${evening}.` : null,
        when ?? why,
      ].filter((l): l is string => Boolean(l))
      if (lines.length > 0) messages.push({ date, time: coach.morning, title: morningTitle(date, mood, name), text: [...lines, mood === 'normal' ? cheerFor(ws, date, 0, true, started, voice, demand) : null, closing('matin', date, humor, mood)].filter(Boolean).join('\n') })
    }

    if (coach.visits !== false && i < VISIT_DAYS && (first || started) && mood !== 'examen') {
      const times = visitTimes(ws, date, eveningTime)
      times.forEach((time, rank) => {
        // Travail noté : un seul mot suffit, le dernier de la journée.
        if (!later(time) || (started && rank < times.length - 1)) return
        const said = !started || short ? cheerFor(ws, date, 1 + rank, true, started, voice, demand) : null
        const text = started
          ? short ? [noted ? `Déjà noté aujourd’hui : ${noted}.` : 'Tes cinq minutes sont faites.', `C’est un début, pas une journée. ${reserve}`, said]
          : [noted ? `Déjà noté aujourd’hui : ${noted}.` : 'Tes cinq minutes sont faites, c’était le plus dur.', evening ? `Il reste pour ce soir : ${evening}.` : 'Ton programme du jour est terminé : la soirée est à toi.']
          : [firm ? (rank === 0 ? `Commence maintenant : ${evening}. Ce soir, tu iras plus loin.` : `Si tu as travaillé, note-le, que je suive. Sinon, la journée file, et tu le sais : ${evening}.`) : rank === 0 ? `Cinq minutes maintenant, et ta soirée sera plus légère : ${evening}.` : `Ta journée avance. Si tu as travaillé, note-le, que je suive. Sinon, on commence petit : ${evening}.`, when ?? why, said]
        messages.push({ date, time, title: visitTitle(date, rank, started, name), text: text.filter(Boolean).join('\n'), slot: 'visite', ...(said && { said }) })
      })
    }

    // Le soir d'une épreuve, une seule relance : la journée a déjà été longue.
    const nudges = i < STRONG_DAYS && coach.strong !== false && mood !== 'examen' ? STRONG_NUDGES : [NUDGE_MINUTES]
    nudges.forEach((delay, rank) => {
      const minutes = toMinutes(eveningTime) + delay
      if (!coach.nudge || !evening || started || minutes >= 24 * 60 || !later(toClock(minutes))) return
      const said = mood === 'normal' ? cheerFor(ws, date, 2, true, started, voice, demand) : null
      const text = (firm && i < STRONG_DAYS ? firmNudge : nudgeText)(rank, evening, said ?? when ?? '', closing('relance', date, humor, mood)).replace(/\n\n+/g, '\n')
      messages.push({ date, time: toClock(minutes), title: nudgeTitle(date, rank, name), text, slot: 'relance', ...(said && text.includes(said) && { said }) })
    })

    if (coach.nudge && i === 0 && short && mood !== 'examen') {
      returnTimes(ws, date, eveningTime).filter(later).forEach((time, rank) => {
        const said = quitWord(ws, at(date, time), demand, voice, { rank })
        const text = [count && `${count}.`, said, reserve, 'Tu as continué sans noter ? Note-le, et je retire ce que j’ai dit. 😉']
        messages.push({ date, time, title: returnTitle(rank, name), text: text.filter(Boolean).join('\n'), slot: 'retour', ...(said && { said }) })
      })
    }

    if (coach.review && at(date, coach.review) > now && (first || noted !== null)) {
      const tomorrow = buildDayPlan(ws, at(addDays(date, 1), eveningTime)).today[0]
      const text = [
        noted !== null ? `Aujourd’hui : ${noted}. ${!short ? `${effort.held ? 'Objectif tenu. ' : ''}C’est à toi, et ça reste.` : count ? `${count} : ce n’est pas assez, et tu le sais. Demain, tu commences plus tôt.` : 'Sans durée notée, je ne peux pas compter. Toi, tu sais si c’était assez.'}`
        : firm && i === 0 && effort.goal > 0 ? 'Rien n’est noté. Si tu as travaillé, raconte-le-moi. Sinon, tu sais ce que tu t’es volé ce soir. Demain, tu le reprends.'
        : 'Raconte-moi ta journée dans Majorant, même en deux mots : ce que tu as fait, ce qui a coincé. Demain, ton programme en tiendra compte.',
        tomorrow ? `Demain : ${tomorrow.title}.` : null,
        tomorrow ? whenSentence(ws, tomorrow, addDays(date, 1)) : null,
        closing('bilan', date, humor, mood),
      ].filter((l): l is string => Boolean(l))
      messages.push({ date, time: coach.review, title: reviewTitle(noted !== null, alone > 0, name, short && noted !== null), text: text.join('\n') })
    }
  }
  return messages.sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)).slice(0, MAX_MESSAGES)
}
