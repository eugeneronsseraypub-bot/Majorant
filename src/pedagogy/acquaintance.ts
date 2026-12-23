/**
 * Ce que Jarvis sait de l'étudiant : uniquement ce qu'il a raconté. Il s'en sert, il ne le récite pas.
 * Une question à la fois, une seule par jour après les deux premières. Fonctions pures.
 */
import { addDays, daysBetween, weekdayOf, type ISODate } from '../domain/dates'
import type { About, DayForm, Slot, Workspace } from '../domain/schema'
import { slotsOn } from '../planning/timetable'

export const emptyAbout: About = { name: '', facts: [], skipped: [], days: [], holidayUntil: null }
export const aboutOf = (ws: Pick<Workspace, 'settings'>): About => ws.settings.about ?? emptyAbout

export type FactId = 'but' | 'pourquoi' | 'passion' | 'recharge' | 'obstacle' | 'fierte' | 'matiere' | 'soutien' | 'moment'
export type QuestionId = 'prenom' | 'forme' | 'vacances' | FactId

export interface Question {
  id: QuestionId
  text: string
  /** À quoi servira la réponse : rien n'est demandé par simple curiosité cachée. */
  use: string
  placeholder: string
  /** Nom de la réponse dans « Ce que tu lui as dit ». */
  label: string
}

export const questions: Record<QuestionId, Question> = {
  prenom: { id: 'prenom', text: 'Comment je t’appelle ?', use: 'Prénom ou surnom, comme tu préfères.', placeholder: 'Ton prénom', label: 'Je t’appelle' },
  forme: { id: 'forme', text: 'Et toi, comment ça va aujourd’hui ?', use: 'J’adapte mon ton, et la taille du premier pas.', placeholder: '', label: 'Ta forme' },
  vacances: { id: 'vacances', text: 'Rien dans ton emploi du temps aujourd’hui. Tu es en vacances jusqu’à quand ?', use: 'En vacances, je te donne des nouvelles en journée, pas seulement le soir.', placeholder: '', label: 'Vacances' },
  but: { id: 'but', text: 'Tu vises quoi, après la prépa ? Une école, un métier, une envie, même floue.', use: 'Pour te parler de ce qui compte pour toi, pas de réussite en général.', placeholder: 'Une école d’aéronautique, par exemple', label: 'Ton but' },
  pourquoi: { id: 'pourquoi', text: 'Qu’est-ce qui te plaît assez là-dedans pour tenir ?', use: 'Ça m’aide à trouver les mots les jours où c’est long.', placeholder: 'Comprendre comment les choses volent', label: 'Ta raison' },
  obstacle: { id: 'obstacle', text: 'Qu’est-ce qui t’empêche le plus souvent de t’y mettre ?', use: 'Je choisirai mes conseils d’après ça.', placeholder: 'Mon téléphone, la fatigue…', label: 'Ce qui te freine' },
  passion: { id: 'passion', text: 'En dehors de la prépa, tu aimes faire quoi ?', use: 'Il y a une vie après les exercices : je veux qu’il lui reste du temps.', placeholder: 'Du sport, de la musique…', label: 'Ce que tu aimes' },
  recharge: { id: 'recharge', text: 'Qu’est-ce qui te remet d’aplomb après une grosse journée ?', use: 'Je saurai comment te remettre debout les soirs difficiles.', placeholder: 'Un film, une balade…', label: 'Ce qui te recharge' },
  fierte: { id: 'fierte', text: 'Raconte-moi une réussite dont tu te souviens avec plaisir. Scolaire ou pas.', use: 'Je veux savoir ce qui marche chez toi, pas seulement ce qui coince.', placeholder: 'Le jour où…', label: 'Une réussite' },
  matiere: { id: 'matiere', text: 'Quelle matière te donne le plus de mal en ce moment, et pourquoi à ton avis ?', use: 'Je serai plus attentif avec celle-là.', placeholder: 'La physique, parce que…', label: 'La matière qui résiste' },
  soutien: { id: 'soutien', text: 'Quand un exercice te résiste, tu préfères que je te pousse ou que je te rassure ?', use: 'Je m’y tiendrai.', placeholder: 'Que tu me pousses', label: 'Comment t’aider' },
  moment: { id: 'moment', text: 'À quel moment de la journée tu te concentres le mieux ?', use: 'Utile les jours sans cours.', placeholder: 'Le matin, après le café', label: 'Ton meilleur moment' },
}
/** But et prénom d'abord : tout le reste en dépend. Ensuite, une par jour. */
const LIFE: FactId[] = ['pourquoi', 'obstacle', 'passion', 'recharge', 'fierte', 'matiere', 'soutien', 'moment']
/** Une question passée revient plus tard, jamais le lendemain. */
const SKIP_DAYS = 14

export const factOf = (about: About, id: FactId): string | null => about.facts.find((f) => f.id === id)?.text ?? null
export const formOn = (about: About, date: ISODate): DayForm | null => about.days.find((d) => d.date === date)?.form ?? null
export const onHoliday = (about: About, date: ISODate) => about.holidayUntil !== null && date <= about.holidayUntil

/** Cours du jour ; aucun pendant les vacances, l'emploi du temps se répétant chaque semaine. */
export function classesOn(ws: Pick<Workspace, 'settings' | 'slots'>, date: ISODate): Slot[] {
  return onHoliday(aboutOf(ws), date) ? [] : slotsOn(date, ws.slots, ws.settings.weekAReference).filter((s) => s.kind !== 'etude')
}

/** Jour sans cours : vacances, week-end libre, ou journée vide dans un emploi du temps rempli. Sans emploi du temps en semaine, inconnu : non. */
export function isDayOff(ws: Pick<Workspace, 'settings' | 'slots'>, date: ISODate): boolean {
  if (onHoliday(aboutOf(ws), date)) return true
  return classesOn(ws, date).length === 0 && (weekdayOf(date) >= 6 || ws.slots.some((s) => s.kind !== 'etude'))
}

/** Ce dont l'étudiant a besoin, deviné par mots-clés dans ses réponses. Claude, lui, lit et comprend vraiment. */
export type Need = 'ecran' | 'fatigue' | 'choix' | 'peur' | 'envie' | 'entraide' | 'soiree' | 'apres' | 'pousser' | 'rassurer' | 'bonne_heure'
const clues: [FactId, RegExp, Need][] = [
  ['obstacle', /t[ée]l[ée]phone|portable|[ée]cran|r[ée]seaux|tiktok|insta|youtube|vid[ée]o|\bjeux?\b/i, 'ecran'],
  ['obstacle', /fatigu|sommeil|dormir|[ée]puis|crev/i, 'fatigue'],
  ['obstacle', /par o[uù]|commencer|trop de|organis|m[’']y mettre/i, 'choix'],
  ['obstacle', /peur|stress|rater|[ée]chou|nul|angoiss|niveau/i, 'peur'],
  ['obstacle', /envie|flemme|ennu|motiv|paress/i, 'envie'],
  ['pourquoi', /\bamis?\b|\bamies?\b|copains|potes|classe|camarade/i, 'entraide'],
  ['pourquoi', /famille|parents|m[èe]re|p[èe]re|fr[èe]re|s(?:œ|oe)ur|copine|copain\b/i, 'soiree'],
  ['passion', /./, 'apres'],
  ['recharge', /./, 'apres'],
  ['soutien', /pouss|secou|exige/i, 'pousser'],
  ['soutien', /rassur|calm|douce/i, 'rassurer'],
]
const bestMoments = [/matin|r[ée]veil/i, /apr[èe]s[- ]midi|midi/i, /soir|nuit/i]

export function needsOf(about: About, moment: number): Need[] {
  const needs = clues.filter(([id, clue]) => clue.test(factOf(about, id) ?? '')).map(([, , need]) => need)
  if (bestMoments[moment]?.test(factOf(about, 'moment') ?? '')) needs.unshift('bonne_heure')
  return [...new Set(needs)]
}

/** La question du moment, ou null : jamais plus d'une à la fois, et pas de questionnaire. */
export function nextQuestion(ws: Pick<Workspace, 'settings' | 'slots'>, today: ISODate): Question | null {
  const about = aboutOf(ws)
  const skipped = (id: QuestionId) => about.skipped.some((s) => s.id === id && daysBetween(s.date, today) < SKIP_DAYS)
  if (!about.name && !skipped('prenom')) return questions.prenom
  if (!factOf(about, 'but') && !skipped('but')) return questions.but
  if (formOn(about, today) === null && !about.skipped.some((s) => s.id === 'forme' && s.date === today)) return questions.forme
  if (slotsOn(today, ws.slots, ws.settings.weekAReference).length === 0 && weekdayOf(today) < 6 && !onHoliday(about, today) && !skipped('vacances')) return questions.vacances
  const asked = [...about.facts, ...about.skipped].some((a) => a.date === today && LIFE.includes(a.id as FactId))
  const next = asked ? undefined : LIFE.find((id) => !factOf(about, id) && !skipped(id))
  return next ? questions[next] : null
}

export const formLabels: Record<DayForm, string> = { en_forme: 'En forme', ca_va: 'Ça va', a_plat: 'À plat', stress: 'Du stress' }
/** Réponse de Jarvis juste après : une vraie réaction, pas un accusé de réception. */
export const formReplies: Record<DayForm, string> = {
  en_forme: 'Super. On en profite pour attaquer le plus dur en premier.',
  ca_va: 'Bien. Alors pas d’excuse : on y va, une chose après l’autre.',
  a_plat: 'Merci de me l’avoir dit. Aujourd’hui, une seule chose, la plus utile. Mais on la fait.',
  stress: 'Merci de me l’avoir dit. On réduit le problème : une seule question, la première.',
}

const KEPT_DAYS = 45
const without = <T extends { id: string }>(items: T[], id: string) => items.filter((i) => i.id !== id)

/** Range une réponse. Texte vide : la question est passée. */
export function answered(about: About, id: QuestionId, text: string, today: ISODate): About {
  const value = text.trim().replace(/\s+/g, ' ')
  const skipped = without(about.skipped, id)
  if (!value) return { ...about, skipped: [...skipped, { id, date: today }].slice(-60) }
  if (id === 'prenom') return { ...about, name: value.slice(0, 40), skipped }
  if (id === 'vacances') return { ...about, holidayUntil: value, skipped }
  if (id === 'forme') return { ...about, skipped, days: [...about.days.filter((d) => d.date !== today && d.date > addDays(today, -KEPT_DAYS)), { date: today, form: value as DayForm }] }
  return { ...about, skipped, facts: [...without(about.facts, id), { id, text: value.slice(0, 300), date: today }] }
}

/** Oublie une réponse : la question pourra revenir, plus tard. */
export function forgotten(about: About, id: QuestionId, today: ISODate): About {
  const skipped = [...without(about.skipped, id), { id, date: today }]
  if (id === 'prenom') return { ...about, name: '', skipped }
  if (id === 'vacances') return { ...about, holidayUntil: null, skipped }
  if (id === 'forme') return { ...about, days: [], skipped }
  return { ...about, facts: without(about.facts, id), skipped }
}

/** Deux appareils réunis : la réponse la plus récente l'emporte, rien n'est perdu. */
export function mergeAbout(local: About | undefined, saved: About): About {
  if (!local) return saved
  const latest = <T extends { date: ISODate }>(key: (item: T) => string, items: T[]) => [...new Map([...items].sort((a, b) => a.date.localeCompare(b.date)).map((i) => [key(i), i])).values()]
  return {
    name: local.name || saved.name,
    facts: latest((f) => f.id, [...saved.facts, ...local.facts]),
    skipped: latest((s) => s.id, [...saved.skipped, ...local.skipped]),
    days: latest((d) => d.date, [...saved.days, ...local.days]).slice(-60),
    holidayUntil: [local.holidayUntil, saved.holidayUntil].reduce<ISODate | null>((max, d) => (d && (!max || d > max) ? d : max), null),
  }
}
