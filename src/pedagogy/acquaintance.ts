/**
 * Ce que l'étudiant a raconté à Jarvis. Il s'en sert, il ne le récite pas. Ce qu'il en déduit est ailleurs : `portrait.ts`.
 * Une question à la fois, deux par jour au plus sans que l'étudiant en redemande. Fonctions pures.
 */
import { addDays, daysBetween, weekdayOf, type ISODate } from '../domain/dates'
import type { About, DayForm, Slot, Workspace } from '../domain/schema'
import { slotsOn } from '../planning/timetable'

export const emptyAbout: About = { name: '', facts: [], skipped: [], days: [], holidayUntil: null }
export const aboutOf = (ws: Pick<Workspace, 'settings'>): About => ws.settings.about ?? emptyAbout

export type FactId =
  | 'but' | 'pourquoi' | 'passion' | 'recharge' | 'obstacle' | 'fierte' | 'matiere' | 'soutien' | 'moment'
  | 'excuse' | 'evite' | 'declic' | 'decrochage' | 'pique' | 'interdit' | 'apres_echec' | 'lieu' | 'sommeil' | 'methode' | 'sommet' | 'soiree'
export type QuestionId = 'prenom' | 'forme' | 'vacances' | FactId

export interface Question {
  /** `QuestionId`, ou un identifiant libre pour une question née de la situation ou écrite par Claude. */
  id: string
  text: string
  /** À quoi servira la réponse : rien n'est demandé par simple curiosité cachée. */
  use: string
  placeholder: string
  /** Nom de la réponse dans « Ce que tu lui as raconté ». */
  label: string
  /** Réaction de Jarvis à la réponse. Il ne la commente pas : il dit ce qu'il va en faire. */
  reply?: string
  /** Absente de la liste ci-dessous : son texte est gardé avec la réponse. */
  own?: boolean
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
  excuse: { id: 'excuse', text: 'Quelle est l’excuse que tu te sers le plus souvent pour ne pas t’y mettre ?', use: 'La prochaine fois, je la verrai arriver.', placeholder: 'Je serai plus efficace demain', label: 'Ton excuse favorite', reply: 'Elle vient de perdre la moitié de son pouvoir. L’autre moitié, on s’en occupe.' },
  evite: { id: 'evite', text: 'Quel chapitre fais-tu semblant de ne pas voir en ce moment ?', use: 'Celui-là, on ira le chercher.', placeholder: 'Les espaces vectoriels', label: 'Ce que tu évites', reply: 'Le nommer, c’était le premier pas. Le deuxième, c’est de l’ouvrir.' },
  declic: { id: 'declic', text: 'La dernière fois que tu t’y es mis sans te forcer, qu’est-ce qui avait changé ?', use: 'Je cherche ce qui te lance, pour le refaire exprès.', placeholder: 'Je venais de comprendre un truc', label: 'Ce qui te lance', reply: 'Voilà une piste. On va voir si ça marche plus d’une fois.' },
  decrochage: { id: 'decrochage', text: 'Quand tu décroches au milieu d’une séance, qu’est-ce qui s’est passé juste avant ?', use: 'Pour intervenir avant, pas après.', placeholder: 'Un calcul qui ne tombe pas juste', label: 'Ce qui te fait décrocher', reply: 'Bon. Je surveillerai ce moment-là.' },
  pique: { id: 'pique', text: 'Qu’est-ce qui te pique assez pour te faire te rasseoir ?', use: 'Je n’en ferai pas une phrase toute faite. Je saurai juste où appuyer.', placeholder: 'Qu’on doute de moi', label: 'Ce qui te pique', reply: 'Je m’en servirai. Pas aujourd’hui, pas mot pour mot. Mais je m’en servirai.' },
  interdit: { id: 'interdit', text: 'Qu’est-ce que je ne dois jamais te dire, même pour te pousser ?', use: 'Je le transmets à Claude, qui écrit mes mots : cette limite-là, il ne la passe pas.', placeholder: 'Me comparer à quelqu’un', label: 'La limite à ne pas passer', reply: 'Compris. Je pousse, mais pas là.' },
  apres_echec: { id: 'apres_echec', text: 'Le soir d’une mauvaise note, tu fais quoi, en vrai ?', use: 'Pour savoir comment te remettre dessus sans en rajouter.', placeholder: 'Je range la copie et je passe à autre chose', label: 'Après une mauvaise note', reply: 'Merci d’être franc. La prochaine, on la lira ensemble.' },
  lieu: { id: 'lieu', text: 'Tu travailles où, et qu’est-ce qui traîne à portée de main ?', use: 'Ce qu’il y a sur la table décide souvent de la soirée.', placeholder: 'Dans ma chambre, le téléphone à côté', label: 'Là où tu travailles', reply: 'Je vois la scène. On enlèvera ce qui gêne.' },
  sommeil: { id: 'sommeil', text: 'Tu dors combien d’heures en semaine, honnêtement ?', use: 'En dessous d’un certain point, te pousser ne sert à rien.', placeholder: 'Six heures et demie', label: 'Ton sommeil', reply: 'C’est noté. Le soir tard, je préférerai toujours que tu dormes.' },
  methode: { id: 'methode', text: 'Pour apprendre une démonstration, tu fais comment, concrètement ?', use: 'S’il y a plus efficace, je te le dirai.', placeholder: 'Je la relis plusieurs fois', label: 'Ta façon d’apprendre', reply: 'Merci. On verra à tes essais si ça tient.' },
  sommet: { id: 'sommet', text: 'Finir majorant, ça changerait quoi pour toi ?', use: 'Le jour où tu voudras viser moins haut, je saurai quoi te répondre.', placeholder: 'Me prouver que je peux', label: 'Ce que ça changerait', reply: 'Alors on ne négociera pas l’objectif. Le chemin, si.' },
  soiree: { id: 'soiree', text: 'À 23 h, qu’est-ce qui te fait dire que la soirée a été bonne ?', use: 'C’est cette soirée-là que je veux t’aider à refaire.', placeholder: 'Avoir fini ce que j’avais prévu', label: 'Une bonne soirée', reply: 'Voilà un critère qui me va. On le vise dès ce soir.' },
}
/** But et prénom d'abord : tout le reste en dépend. Ensuite, ce qui aide le plus vite à bien le pousser. */
const LIFE: FactId[] = ['pourquoi', 'obstacle', 'excuse', 'interdit', 'pique', 'declic', 'decrochage', 'evite', 'matiere', 'moment', 'soutien', 'lieu', 'sommet', 'methode', 'apres_echec', 'sommeil', 'soiree', 'recharge', 'passion', 'fierte']
/** Sans que l'étudiant en redemande : au-delà, c'est un questionnaire. */
const DAILY_QUESTIONS = 2
/** Une épreuve se raconte à chaud, ou plus du tout. */
const EXAM_ASK_DAYS = 3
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
  ['excuse', /demain|plus tard|envie|flemme|motiv/i, 'envie'],
  ['decrochage', /t[ée]l[ée]phone|notif|message|[ée]cran|vid[ée]o/i, 'ecran'],
  ['lieu', /t[ée]l[ée]phone|portable|[ée]cran|console|\btv\b|t[ée]l[ée]\b/i, 'ecran'],
  ['sommeil', /\b[3-6]\s*h|\b(trois|quatre|cinq|six)\b|peu|mal\b|pas assez/i, 'fatigue'],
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

/** Question sur l'épreuve qui vient de passer. L'identifiant tient dans les quarante caractères d'une réponse. */
function examQuestion(ws: Pick<Workspace, 'deadlines'>, today: ISODate, known: (id: string) => boolean): Question | null {
  const exam = ws.deadlines
    .filter((d) => ['ds', 'colle', 'concours'].includes(d.kind) && d.date < today && daysBetween(d.date, today) <= EXAM_ASK_DAYS && !known(`epreuve-${d.id.slice(0, 32)}`))
    .sort((a, b) => a.date.localeCompare(b.date))
    .at(-1)
  if (!exam) return null
  const title = exam.title.length > 70 ? `${exam.title.slice(0, 69).trimEnd()}…` : exam.title
  return {
    id: `epreuve-${exam.id.slice(0, 32)}`, own: true, text: `« ${title} » : ça s’est passé comment, et qu’est-ce qui t’a manqué ?`, use: 'Ce qui a coincé là, je le veux dans la suite de ton travail.',
    placeholder: 'J’ai bloqué sur la dernière partie', label: `Après « ${title} »`, reply: 'Merci. C’est de ça qu’on repart, pas de la note.',
  }
}

/** La question du moment, ou null : jamais plus d'une à la fois. `more` : questions redemandées par l'étudiant aujourd'hui. */
export function nextQuestion(ws: Pick<Workspace, 'settings' | 'slots' | 'deadlines'>, today: ISODate, more = 0): Question | null {
  const about = aboutOf(ws)
  const known = (id: string) => about.facts.some((f) => f.id === id) || skipped(id)
  const skipped = (id: string) => about.skipped.some((s) => s.id === id && daysBetween(s.date, today) < SKIP_DAYS)
  if (!about.name && !skipped('prenom')) return questions.prenom
  if (!factOf(about, 'but') && !skipped('but')) return questions.but
  if (formOn(about, today) === null && !about.skipped.some((s) => s.id === 'forme' && s.date === today)) return questions.forme
  if (slotsOn(today, ws.slots, ws.settings.weekAReference).length === 0 && weekdayOf(today) < 6 && !onHoliday(about, today) && !skipped('vacances')) return questions.vacances
  const exam = examQuestion(ws, today, known)
  if (exam) return exam
  const written = about.portrait?.questions ?? []
  const asked = [...about.facts, ...about.skipped].filter((a) => a.date === today && (LIFE.includes(a.id as FactId) || written.some((q) => q.id === a.id))).length
  if (asked >= DAILY_QUESTIONS + more) return null
  // Celles de Claude d'abord : elles viennent de ce qu'il n'a pas encore compris.
  const own = written.find((q) => !known(q.id))
  if (own) return { ...own, own: true, placeholder: 'Réponds comme ça vient', label: own.text }
  const next = LIFE.find((id) => !known(id))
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

/** Réponses aux questions hors liste gardées : les plus anciennes ont déjà servi au portrait. */
const KEPT_OWN = 30
const isListed = (id: string): id is QuestionId => id in questions

/** Range une réponse. Texte vide : la question est passée. `question` : son texte, si elle n'est pas dans la liste. */
export function answered(about: About, id: string, text: string, today: ISODate, question?: string): About {
  const value = text.trim().replace(/\s+/g, ' ')
  const skipped = without(about.skipped, id)
  if (!value) return { ...about, skipped: [...skipped, { id, date: today }].slice(-60) }
  if (id === 'prenom') return { ...about, name: value.slice(0, 40), skipped }
  if (id === 'vacances') return { ...about, holidayUntil: value, skipped }
  if (id === 'forme') return { ...about, skipped, days: [...about.days.filter((d) => d.date !== today && d.date > addDays(today, -KEPT_DAYS)), { date: today, form: value as DayForm }] }
  const facts = [...without(about.facts, id), { id, text: value.slice(0, 300), date: today, ...(question && { question: question.slice(0, 200) }) }]
  const own = facts.filter((f) => !isListed(f.id)).slice(-KEPT_OWN)
  return { ...about, skipped, facts: facts.filter((f) => isListed(f.id) || own.includes(f)) }
}

/** Oublie une réponse : la question pourra revenir, plus tard. */
export function forgotten(about: About, id: string, today: ISODate): About {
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
  const portrait = [saved.portrait, local.portrait].reduce((best, p) => (p && (!best || p.date >= best.date) ? p : best), undefined)
  const refused = latest((r) => r.text, [...(saved.refused ?? []), ...(local.refused ?? [])]).slice(-30)
  const path = latest((p) => p.date, [...(saved.path ?? []), ...(local.path ?? [])]).slice(-30)
  return {
    name: local.name || saved.name,
    facts: latest((f) => f.id, [...saved.facts, ...local.facts]),
    skipped: latest((s) => s.id, [...saved.skipped, ...local.skipped]),
    days: latest((d) => d.date, [...saved.days, ...local.days]).slice(-60),
    holidayUntil: [local.holidayUntil, saved.holidayUntil].reduce<ISODate | null>((max, d) => (d && (!max || d > max) ? d : max), null),
    ...(portrait && { portrait }),
    ...(refused.length > 0 && { refused }),
    ...(path.length > 0 && { path }),
  }
}
