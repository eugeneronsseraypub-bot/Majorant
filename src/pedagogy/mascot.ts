/**
 * Humeur de Jarvis : choisie à partir de ce qui est noté dans Majorant, jamais d'un appel à l'IA.
 * Fonctions pures. Ce qui n'est pas noté est inconnu : aucune réplique ne prétend le contraire.
 */
import { addDays, daysBetween, formatMinutes, mondayOf, toISODate, type ISODate } from '../domain/dates'
import type { Attempt, Workspace } from '../domain/schema'
import { buildDayPlan } from '../planning/engine'
import { slotsOn } from '../planning/timetable'
import { errorState } from './error-cycle'
import { isProof, MAX_LEVEL, skillMastery } from './mastery'

export const moods = ['neutre', 'content', 'fier', 'concentre', 'intrigue', 'surpris', 'decu', 'determine', 'fatigue', 'fete'] as const
export type Mood = (typeof moods)[number]
export type Tone = 'humour' | 'encouragement' | 'exigence' | 'info'

export const moodLabels: Record<Mood, string> = {
  neutre: 'attentif', content: 'content', fier: 'fier de toi', concentre: 'concentré', intrigue: 'intrigué',
  surpris: 'surpris', decu: 'un peu déçu', determine: 'déterminé', fatigue: 'calme', fete: 'en fête',
}

export interface MascotPrefs {
  /** Ampleur des réactions : 1 sobre, 3 expansif. */
  intensity: 1 | 2 | 3
  humor: 0 | 1 | 2
  demand: 1 | 2 | 3
  /** « important » : seulement les événements ; « silencieux » : visage seul, aucune phrase. */
  frequency: 'souvent' | 'important' | 'silencieux'
  animations: boolean
  discreetInClass: boolean
}
export const defaultPrefs: MascotPrefs = { intensity: 2, humor: 1, demand: 2, frequency: 'souvent', animations: true, discreetInClass: true }

/** Ce que la mascotte a déjà montré, sur cet appareil. */
export interface MascotMemory {
  lastAttemptAt: string | null
  lastErrorAt: string | null
  /** null tant que la mascotte n'a jamais été vue : l'historique ne déclenche aucune fête. */
  badges: string[] | null
  lastLines: string[]
  lastOpenDay: ISODate | null
  /** Retours de l'étudiant par ton : positif, il en veut plus. */
  feedback: Record<Tone, number>
}
export const emptyMemory: MascotMemory = { lastAttemptAt: null, lastErrorAt: null, badges: null, lastLines: [], lastOpenDay: null, feedback: { humour: 0, encouragement: 0, exigence: 0, info: 0 } }

export interface Badge {
  id: string
  title: string
  detail: string
  /** Ce que la mascotte porte ensuite. */
  accessory?: Accessory
}
export type Accessory = 'etoile' | 'lunettes' | 'echarpe'

export interface Reaction {
  mood: Mood
  line: string | null
  tone: Tone
  /** Grande réaction : célébration complète. */
  big: boolean
  situation: string
}

export type Place = 'accueil' | 'jarvis' | 'seance'

export interface MascotInput {
  ws: Workspace
  now: Date
  memory: MascotMemory
  prefs: MascotPrefs
  place: Place
  /** Début de la séance du soir, si connu (heure de la notification). */
  sessionStart: string | null
}

const HARD_STAGES: Attempt['stage'][] = ['intermediaire', 'difficile', 'transversal']
const stageLabels: Partial<Record<Attempt['stage'], string>> = { intermediaire: 'intermédiaire', difficile: 'difficile', transversal: 'transversal' }
const CLASS_KINDS = ['cours', 'td', 'tp', 'colle', 'ds']

const minutesOf = (date: Date) => date.getHours() * 60 + date.getMinutes()
const toMinutes = (time: string) => {
  const [h = 0, m = 0] = time.split(':').map(Number)
  return h * 60 + m
}

/** Jours d'affilée avec du travail noté, jusqu'à aujourd'hui ou hier. */
/** Jours où du travail est noté : un essai ou une tâche terminée. Un jour absent n'est pas un jour sans travail. */
export function notedDays(ws: Workspace): Set<ISODate> {
  return new Set([...ws.attempts.map((a) => a.date), ...ws.tasks.flatMap((t) => (t.completedAt ? [toISODate(new Date(t.completedAt))] : []))])
}

/** Plus longue suite de jours consécutifs. */
export function longestRun(days: Iterable<ISODate>): number {
  const sorted = [...new Set(days)].sort()
  let best = 0
  let run = 0
  sorted.forEach((day, i) => {
    run = i > 0 && daysBetween(sorted[i - 1]!, day) === 1 ? run + 1 : 1
    best = Math.max(best, run)
  })
  return best
}

export function streak(ws: Workspace, today: ISODate): number {
  const days = notedDays(ws)
  let day = days.has(today) ? today : addDays(today, -1)
  let count = 0
  while (days.has(day)) {
    count++
    day = addDays(day, -1)
  }
  return count
}

export function earnedBadges(ws: Workspace, today: ISODate): Badge[] {
  const badges: Badge[] = []
  if (ws.attempts.length > 0) badges.push({ id: 'premier-essai', title: 'Premier essai noté', detail: 'Tout commence par une trace.' })
  const longest = longestStreak(ws)
  if (longest >= 5) badges.push({ id: 'regulier-5', title: 'Cinq jours d’affilée', detail: 'La régularité bat le talent qui se repose. Je mets mon écharpe.', accessory: 'echarpe' })
  if (longest >= 14) badges.push({ id: 'regulier-14', title: 'Deux semaines d’affilée', detail: 'Là, ce n’est plus de la motivation, c’est une habitude.' })
  if (ws.attempts.some((a) => isProof(a) && (a.stage === 'difficile' || a.stage === 'transversal'))) badges.push({ id: 'difficile-seul', title: 'Exercice difficile réussi seul', detail: 'Niveau devoir surveillé, sans aide. J’ai sorti mes lunettes pour vérifier.', accessory: 'lunettes' })
  if (ws.skills.some((s) => skillMastery(s.id, ws.attempts).level === MAX_LEVEL)) badges.push({ id: 'premiere-maitrisee', title: 'Première compétence maîtrisée', detail: 'Une étoile au-dessus de ma tête. Elle est à toi.', accessory: 'etoile' })
  if (ws.errors.some((e) => errorState(e, ws).phase === 'corrigee')) badges.push({ id: 'erreur-vaincue', title: 'Erreur vaincue', detail: 'Une erreur du carnet corrigée pour de bon.' })
  const solidChapter = ws.chapters.find((c) => {
    const skills = ws.skills.filter((s) => s.chapterId === c.id)
    return skills.length >= 3 && skills.every((s) => skillMastery(s.id, ws.attempts).level >= 3)
  })
  if (solidChapter) badges.push({ id: 'chapitre-solide', title: 'Chapitre solide', detail: `« ${solidChapter.title} » : toutes les compétences au moins solides.` })
  void today
  return badges
}

const longestStreak = (ws: Workspace) => longestRun(ws.attempts.map((a) => a.date))

export const accessoriesOf = (badges: Badge[]): Accessory[] => badges.flatMap((b) => (b.accessory ? [b.accessory] : []))

/** Réplique d'une banque : `humor` est le niveau d'humour minimal pour la dire. */
interface Line {
  text: string
  tone: Tone
  humor?: 0 | 1 | 2
  demand?: 1 | 2 | 3
}

function pick(lines: Line[], input: MascotInput, seed: string, humor: number): Line {
  const allowed = lines.filter((l) => (l.humor ?? 0) <= humor && (l.demand === undefined || l.demand <= input.prefs.demand))
  const pool = allowed.length > 0 ? allowed : lines
  const fresh = pool.filter((l) => !input.memory.lastLines.includes(l.text))
  const candidates = fresh.length > 0 ? fresh : pool
  // Les tons que l'étudiant a aimés passent devant, puis le plus drôle permis.
  const score = (l: Line) => input.memory.feedback[l.tone] * 2 + (l.humor ?? 0) * (humor > 0 ? 1 : 0)
  const best = Math.max(...candidates.map(score))
  const top = candidates.filter((l) => score(l) >= best)
  let hash = 0
  for (const c of seed) hash = (hash * 31 + c.charCodeAt(0)) >>> 0
  return top[hash % top.length]!
}

/** Humour voulu : le réglage, réduit d'un cran si l'étudiant a dit plusieurs fois que l'humour ne l'aide pas. */
export function wantedHumor(prefs: MascotPrefs, memory: MascotMemory): 0 | 1 | 2 {
  return Math.max(0, prefs.humor - (memory.feedback.humour <= -2 ? 1 : 0)) as 0 | 1 | 2
}

/** Humour effectif : coupé quand la période est dure. */
function effectiveHumor(input: MascotInput, hard: boolean): number {
  return hard ? 0 : wantedHumor(input.prefs, input.memory)
}

export function difficultPeriod(ws: Workspace, today: ISODate): boolean {
  const recent = ws.attempts.filter((a) => daysBetween(a.date, today) <= 7)
  return recent.length >= 5 && recent.filter(isProof).length / recent.length < 0.3
}

const inClass = (ws: Workspace, now: Date) => {
  const today = toISODate(now)
  const minutes = minutesOf(now)
  return slotsOn(today, ws.slots, ws.settings.weekAReference).some((s) => CLASS_KINDS.includes(s.kind) && toMinutes(s.start) <= minutes && minutes < toMinutes(s.end))
}

interface Situation {
  id: string
  mood: Mood
  big?: boolean
  /** Dite même en fréquence « important ». */
  important?: boolean
  lines: Line[]
}

/** Ce qui s'est passé depuis la dernière fois, du plus marquant au plus banal. */
function events(input: MascotInput, today: ISODate): Situation | null {
  const { ws, memory } = input
  if (memory.lastAttemptAt === null && memory.badges === null) return null
  const fresh = ws.attempts.filter((a) => memory.lastAttemptAt !== null && a.createdAt > memory.lastAttemptAt)
  const before = ws.attempts.filter((a) => !fresh.includes(a))
  const skillName = (id: string) => ws.skills.find((s) => s.id === id)?.label ?? 'cette compétence'

  const mastered = ws.skills.find((s) => skillMastery(s.id, ws.attempts).level === MAX_LEVEL && skillMastery(s.id, before).level < MAX_LEVEL && fresh.some((a) => a.skillIds.includes(s.id)))
  if (mastered) {
    return {
      id: 'maitrisee', mood: 'fete', big: true, important: true, lines: [
        { text: `« ${mastered.label} » : maîtrisée. Ce mot-là, je ne le distribue pas au hasard.`, tone: 'info' },
        { text: `Compétence maîtrisée, preuves à l’appui : « ${mastered.label} ». Je sors ma pirouette des grands jours.`, tone: 'humour', humor: 1 },
      ],
    }
  }

  const newBadge = memory.badges === null ? undefined : earnedBadges(ws, today).find((b) => !memory.badges!.includes(b.id))
  if (newBadge) return { id: `badge-${newBadge.id}`, mood: 'fete', big: true, important: true, lines: [{ text: `${newBadge.title}. ${newBadge.detail}`, tone: 'info' }] }

  for (const a of fresh.filter(isProof)) {
    for (const skillId of a.skillIds) {
      const struggles = before.filter((b) => b.skillIds.includes(skillId) && !isProof(b))
      if (struggles.length >= 2 && daysBetween(struggles[0]!.date, today) >= 2) {
        const chapter = ws.chapters.find((c) => c.id === a.chapterId)?.title ?? 'ce chapitre'
        return {
          id: 'retour', mood: 'fier', important: true, lines: [
            { text: `Tu te souviens de « ${chapter} », qui nous avait donné du fil à retordre ? Regarde où tu en es.`, tone: 'encouragement' },
            { text: `« ${skillName(skillId)} » : ${struggles.length} essais difficiles, puis réussi seul aujourd’hui. C’est exactement ça, progresser.`, tone: 'info' },
            { text: `Il y a quelques jours, « ${skillName(skillId)} » te résistait. Aujourd’hui, c’est elle qui a cédé.`, tone: 'humour', humor: 1 },
          ],
        }
      }
    }
  }

  const hard = fresh.find((a) => isProof(a) && HARD_STAGES.includes(a.stage))
  if (hard) {
    return {
      id: 'difficile', mood: 'fier', important: true, lines: [
        { text: 'Bon. Là, je dois reconnaître que c’était du beau travail.', tone: 'humour', humor: 1 },
        { text: `Exercice ${stageLabels[hard.stage]} réussi seul. Je note, et je souligne deux fois.`, tone: 'info' },
        { text: 'Je vérifie… non, je ne rêve pas. Réussi seul.', tone: 'humour', humor: 2 },
        { text: `Exercice ${stageLabels[hard.stage]} réussi sans aide. C’est solide.`, tone: 'info' },
      ],
    }
  }

  const failed = fresh.filter((a) => a.result === 'echec')
  const todayAttempts = ws.attempts.filter((a) => a.date === today)
  const effort = failed.find((a) => (a.minutes !== null && a.targetMinutes !== null && a.minutes >= a.targetMinutes) || todayAttempts.length >= 3)
  if (effort) {
    return {
      id: 'effort', mood: 'determine', important: true, lines: [
        { text: 'Ça n’a pas cédé aujourd’hui, mais tu as insisté. C’est comme ça qu’un exercice finit par tomber.', tone: 'encouragement' },
        { text: 'Échec noté, pas jugé. Relis la première ligne fausse du corrigé, et on y revient dans deux jours.', tone: 'info' },
        ...(effort.minutes ? [{ text: `Raté après ${formatMinutes(effort.minutes)} d’effort : ce n’est pas un manque de volonté. C’est un point précis à travailler.`, tone: 'encouragement' as const }] : []),
      ],
    }
  }

  const careless = ws.errors.find((e) => e.category === 'etourderie' && memory.lastErrorAt !== null && e.createdAt > memory.lastErrorAt)
  if (careless) {
    return {
      id: 'etourderie', mood: 'surpris', lines: [
        { text: 'On va faire comme si je n’avais pas vu cette ligne. Enfin… reprenons.', tone: 'humour', humor: 1 },
        { text: 'Une étourderie ? Toi ? Bon, on la range au carnet : elle ne reviendra pas.', tone: 'humour', humor: 2 },
        { text: 'Étourderie notée. Relis la ligne en cause avant de passer à la suite.', tone: 'info' },
      ],
    }
  }

  const proofs = fresh.filter(isProof)
  if (proofs.length > 0) {
    const minutes = todayAttempts.reduce((sum, a) => sum + (a.minutes ?? 0), 0)
    if (minutes > 0 && minutes <= 25) {
      return {
        id: 'court', mood: 'content', lines: [
          { text: 'Séance courte, mais efficace. Dans mon carnet, ça compte.', tone: 'encouragement' },
          { text: `${formatMinutes(minutes)}, et du solide. La durée ne fait pas tout.`, tone: 'info' },
        ],
      }
    }
    return {
      id: 'reussi', mood: 'content', lines: [
        { text: 'Réussi. Un de plus dans la colonne des preuves.', tone: 'info' },
        { text: 'Propre. On enchaîne ?', tone: 'humour', humor: 1 },
        { text: 'Si les exercices avaient un classement, celui-là viendrait de perdre une place.', tone: 'humour', humor: 2 },
      ],
    }
  }
  return null
}

/** Réaction à montrer maintenant. */
export function mascotReaction(input: MascotInput): Reaction {
  const { ws, now, prefs, place } = input
  const today = toISODate(now)
  const hard = difficultPeriod(ws, today)
  const humor = effectiveHumor(input, hard)
  const silent = prefs.frequency === 'silencieux' || (prefs.discreetInClass && inClass(ws, now))
  const plan = buildDayPlan(ws, now)
  const first = plan.today[0] ?? null
  const mission = first ? `${first.title} (${formatMinutes(first.minutes)})` : null

  const situation = events(input, today) ?? (place === 'seance' ? null : context(input, today, hard, mission, plan.today.length === 0 && plan.doneMinutes > 0))
  if (!situation) return { mood: 'concentre', line: null, tone: 'info', big: false, situation: 'seance' }
  let mood = situation.mood
  let big = situation.big ?? false
  if (prefs.intensity === 1 && mood === 'fete') {
    mood = 'fier'
    big = false
  }
  if (prefs.intensity === 3 && situation.id === 'difficile') big = true
  const quiet = silent || (prefs.frequency === 'important' && !situation.important) || (place === 'seance' && !situation.important && situation.id !== 'reussi' && situation.id !== 'court')
  const line = pick(situation.lines, input, `${today}:${situation.id}`, humor)
  return { mood: silent && mood !== 'fete' ? (inClass(ws, now) ? 'concentre' : mood) : mood, line: quiet ? null : line.text, tone: line.tone, big, situation: situation.id }
}

function context(input: MascotInput, today: ISODate, hard: boolean, mission: string | null, allDone: boolean): Situation {
  const { ws, now, memory, sessionStart } = input
  const minutes = minutesOf(now)
  if (allDone) {
    return {
      id: 'tout-fait', mood: 'fier', important: true, lines: [
        { text: 'Toutes les missions du jour sont faites. Le reste de la soirée t’appartient.', tone: 'encouragement' },
        { text: 'Programme vidé. Je n’ai plus rien à te reprocher, c’est presque frustrant.', tone: 'humour', humor: 2 },
        { text: 'Tout est fait. Repos mérité : demain, ton programme sera prêt.', tone: 'info' },
      ],
    }
  }
  if (minutes >= 22 * 60 + 30 || minutes < 5 * 60) {
    return {
      id: 'tard', mood: 'fatigue', lines: [
        { text: 'Il est tard. Note ce que tu as fait, puis repos : un cerveau reposé retient mieux.', tone: 'info' },
        { text: 'À cette heure-ci, même les intégrales dorment. Bilan, et au lit ?', tone: 'humour', humor: 2 },
        { text: 'Fin de journée. Ce qui n’est pas fait passera demain : je m’en occupe.', tone: 'encouragement' },
      ],
    }
  }
  if (hard) {
    return {
      id: 'periode-dure', mood: 'determine', important: true, lines: [
        { text: 'La semaine est rude, et ça se voit dans tes essais. On allège : un exercice d’application, puis on s’arrête.', tone: 'encouragement' },
        { text: 'Beaucoup d’échecs ces jours-ci : souvent, un point de cours manque. On récite avant d’attaquer ?', tone: 'info' },
      ],
    }
  }
  const exam = ws.deadlines.filter((d) => (d.kind === 'ds' || d.kind === 'colle') && d.date >= today && daysBetween(today, d.date) <= 2).sort((a, b) => a.date.localeCompare(b.date))[0]
  if (exam) {
    const days = daysBetween(today, exam.date)
    const when = days === 0 ? 'aujourd’hui' : days === 1 ? 'demain' : 'dans deux jours'
    return {
      id: 'examen', mood: 'determine', important: true, lines: [
        { text: `${exam.title} ${when}. On sécurise d’abord les points sûrs.`, tone: 'info' },
        { text: `${exam.title} ${when}. Mode concentration activé, blagues en option.`, tone: 'humour', humor: 1 },
        { text: `${exam.title} ${when}. Une révision ciblée vaut mieux que trois relectures.`, tone: 'exigence' },
      ],
    }
  }
  const lastDay = [...ws.attempts.map((a) => a.date)].sort().at(-1)
  const quietDays = lastDay ? daysBetween(lastDay, today) : 0
  if (quietDays >= 3) {
    return {
      id: 'sans-nouvelles', mood: 'determine', important: true, lines: [
        { text: `Rien de noté depuis ${quietDays} jours. Pause ou séances non notées, je ne peux pas savoir. On reprend avec dix minutes ?`, tone: 'encouragement' },
        { text: `${quietDays} jours sans nouvelles. Pas de reproche : un exercice court, et on relance la machine.`, tone: 'info' },
      ],
    }
  }
  const noted = ws.attempts.some((a) => a.date === today)
  if (mission && sessionStart && !noted && minutes >= toMinutes(sessionStart) + 30) {
    return {
      id: 'demarrage', mood: 'determine', important: true, lines: [
        { text: 'Ton exercice ne va malheureusement pas se résoudre par télépathie. On commence par la première question ?', tone: 'humour', humor: 2 },
        { text: `Je commençais à croire que tu avais changé de filière. Allez : ${mission}.`, tone: 'humour', humor: 2 },
        { text: `Fun fact : la procrastination n’est pas au programme de PCSI. ${mission}, si.`, tone: 'humour', humor: 2 },
        { text: `Le plus dur, c’est la première ligne. Ouvre ${mission}, écris l’énoncé, c’est tout.`, tone: 'encouragement', humor: 1 },
        { text: `Ta séance devait commencer à ${sessionStart}. Première étape : ${mission}.`, tone: 'info' },
        { text: `On avait dit ${sessionStart}. Pas d’excuse élégante : ${mission}, maintenant.`, tone: 'exigence', demand: 3 },
      ],
    }
  }
  const run = streak(ws, today)
  if (run >= 3 && noted) {
    return {
      id: 'serie', mood: 'fier', lines: [
        { text: `${run} jours d’affilée avec du travail noté. La régularité, c’est ton meilleur coefficient.`, tone: 'encouragement' },
        { text: `${run} jours de suite. À ce rythme, je vais devoir revoir mes répliques.`, tone: 'humour', humor: 1 },
      ],
    }
  }
  if (memory.lastOpenDay !== today && minutes < 12 * 60) {
    const slots = slotsOn(today, ws.slots, ws.settings.weekAReference).filter((s) => CLASS_KINDS.includes(s.kind))
    const day = slots.length > 0 ? `Cours de ${slots[0]!.start} à ${slots.at(-1)!.end}. ` : ''
    return {
      id: 'matin', mood: 'content', lines: mission
        ? [
            { text: `Bonjour ! ${day}Ce soir : ${mission}.`, tone: 'info' },
            { text: `Bonjour. J’ai préparé ton programme pendant que tu dormais : ${mission}.`, tone: 'humour', humor: 1 },
            { text: `Nouvelle journée. ${day}Objectif du soir : ${mission}.`, tone: 'encouragement' },
          ]
        : [{ text: `Bonjour ! ${day}Rien d’imposé ce soir : tu choisis.`, tone: 'info' }],
    }
  }
  if (!mission) {
    return {
      id: 'libre', mood: 'intrigue', lines: [
        { text: 'Rien de prévu. Une compétence à consolider ? Je te laisse choisir… pour cette fois.', tone: 'humour', humor: 1 },
        { text: 'Rien d’urgent aujourd’hui. Un exercice d’avance ne fait jamais de mal.', tone: 'info' },
      ],
    }
  }
  return {
    id: 'mission', mood: 'neutre', lines: [
      { text: `Prochaine mission : ${mission}.`, tone: 'info' },
      { text: `Je te propose ${mission}. Promis, c’est moins long que ça en a l’air.`, tone: 'humour', humor: 1 },
      { text: `${mission}. Je dirais bien que c’est facile, mais je préfère que tu me le prouves.`, tone: 'humour', humor: 2 },
      { text: `${mission}. Concentré, sans téléphone : vingt minutes bien faites valent une heure distraite.`, tone: 'exigence', demand: 3 },
    ],
  }
}

/** Mémoire après avoir montré une réaction : les mêmes événements ne sont plus fêtés. */
export function acknowledge(memory: MascotMemory, ws: Workspace, reaction: Reaction | null, now: Date): MascotMemory {
  const latest = (dates: string[]) => dates.reduce<string | null>((max, d) => (max === null || d > max ? d : max), null)
  return {
    ...memory,
    lastAttemptAt: latest(ws.attempts.map((a) => a.createdAt)) ?? memory.lastAttemptAt ?? new Date(0).toISOString(),
    lastErrorAt: latest(ws.errors.map((e) => e.createdAt)) ?? memory.lastErrorAt ?? new Date(0).toISOString(),
    badges: earnedBadges(ws, toISODate(now)).map((b) => b.id),
    lastLines: reaction?.line ? [...memory.lastLines.filter((l) => l !== reaction.line), reaction.line].slice(-12) : memory.lastLines,
    lastOpenDay: toISODate(now),
  }
}

export interface WeekRecap {
  from: ISODate
  activeDays: number
  attempts: number
  alone: number
  minutes: number
  skillsUp: number
  errorsFixed: number
}

/** Les sept derniers jours, aujourd'hui compris. */
export function weekRecap(ws: Workspace, today: ISODate): WeekRecap {
  const from = addDays(today, -6)
  const inWeek = (date: ISODate) => date >= from && date <= today
  const week = ws.attempts.filter((a) => inWeek(a.date))
  const before = ws.attempts.filter((a) => a.date < from)
  return {
    from,
    activeDays: new Set(week.map((a) => a.date)).size,
    attempts: week.length,
    alone: week.filter(isProof).length,
    minutes: week.reduce((sum, a) => sum + (a.minutes ?? 0), 0),
    skillsUp: ws.skills.filter((s) => skillMastery(s.id, ws.attempts).level > skillMastery(s.id, before).level).length,
    errorsFixed: ws.errors.filter((e) => errorState(e, ws).phase === 'corrigee' && ws.attempts.some((a) => inWeek(a.date) && e.skillIds.some((k) => a.skillIds.includes(k)))).length,
  }
}

export function recapLine(recap: WeekRecap): { mood: Mood; text: string } {
  if (recap.attempts === 0) return { mood: 'determine', text: 'Rien de noté cette semaine. Si tu as travaillé sans noter, je n’en sais rien : note la prochaine séance, et on repart.' }
  if (recap.activeDays >= 5) return { mood: 'fier', text: `${recap.activeDays} jours de travail sur 7. Ça, c’est de la régularité.` }
  if (recap.skillsUp > 0) return { mood: 'content', text: `${recap.skillsUp} compétence${recap.skillsUp > 1 ? 's' : ''} en progrès cette semaine. On garde le cap.` }
  return { mood: 'determine', text: `${recap.activeDays} jour${recap.activeDays > 1 ? 's' : ''} de travail sur 7. Visons un soir de plus la semaine prochaine.` }
}

export interface Challenge {
  title: string
  done: number
  goal: number
}

/** Défi de la semaine en cours, du lundi au dimanche, choisi d'après la semaine passée. */
export function weeklyChallenge(ws: Workspace, today: ISODate): Challenge {
  const monday = mondayOf(today)
  const thisWeek = ws.attempts.filter((a) => a.date >= monday && a.date <= today)
  const lastWeek = ws.attempts.filter((a) => a.date >= addDays(monday, -7) && a.date < monday)
  const days = (list: Attempt[]) => new Set(list.map((a) => a.date)).size
  if (days(lastWeek) < 4) return { title: 'Noter une séance 4 soirs cette semaine', done: days(thisWeek), goal: 4 }
  const hardAlone = (list: Attempt[]) => list.filter((a) => isProof(a) && HARD_STAGES.includes(a.stage)).length
  if (hardAlone(lastWeek) < 3) return { title: 'Réussir seul 3 exercices intermédiaires ou difficiles', done: hardAlone(thisWeek), goal: 3 }
  return { title: 'Réussir seul 5 exercices intermédiaires ou difficiles', done: hardAlone(thisWeek), goal: 5 }
}

/** Humeur que Claude met en tête de réponse dans la conversation Jarvis : « [humeur:fier] ». */
export function splitMood(text: string): { mood: Mood | null; text: string } {
  const match = /^\s*\[humeur\s*:\s*([a-zé]+)\]\s*/i.exec(text)
  if (!match) return { mood: null, text }
  const mood = match[1]!.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') as Mood
  return { mood: moods.includes(mood) ? mood : null, text: text.slice(match[0].length) }
}
