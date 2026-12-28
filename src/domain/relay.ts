/**
 * Langage commun entre Majorant et son relais (dossier `relais/`).
 * Le relais valide ce que Claude demande, Majorant le valide à nouveau avant d'écrire.
 */
import { z } from 'zod'
import { attemptResults, deadlineKinds, errorCategories, exerciseStages, knowledgeKinds, portraitThemes, portraitTrusts, priorities, signalSlots, taskKinds, writingLevels } from './schema'

/** Refuse aussi une date bien écrite mais impossible, comme le 31 février. */
const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((d) => {
    const date = new Date(`${d}T00:00:00Z`)
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(d)
  }, 'date impossible')

export const relayTaskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  kind: z.enum(taskKinds),
  estimatedMinutes: z.number().int().min(5).max(240),
  priority: z.enum(priorities),
  dueDate: calendarDate.nullable(),
  plannedFor: calendarDate.nullable(),
  notes: z.string().max(1000),
})

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

/** Matière et chapitres arrivent par leur nom : seul l'appareil connaît leurs identifiants. */
export const relayDeadlineSchema = z.object({
  title: z.string().trim().min(1).max(200),
  kind: z.enum(deadlineKinds),
  date: calendarDate,
  time: clock.nullable(),
  subject: z.string().trim().max(100),
  chapters: z.array(z.string().trim().min(1).max(200)).max(20),
  notes: z.string().max(1000),
})

/** Point de départ d'une matière, dit par l'étudiant. Les chapitres arrivent par leur titre. */
export const relayPathwaySchema = z.object({
  title: z.string().trim().min(1).max(300),
  subject: z.string().trim().min(1).max(100),
  /** Premier chapitre à apprendre : ceux d'avant sont connus. Vide : tout ce qui a été vu est connu. */
  first: z.string().trim().max(200),
  /** Dernier chapitre vu en classe. Vide : le dernier de la matière. */
  last: z.string().trim().max(200),
})

/**
 * Exercice que Claude met dans la liste à faire. Sans énoncé : un exercice déjà enregistré, désigné par son titre.
 * Avec énoncé : un nouvel exercice, écrit par lui. Chapitre et compétence arrivent par leur titre.
 */
export const relayExerciseSchema = z.object({
  title: z.string().trim().min(1).max(200),
  chapter: z.string().trim().max(200),
  skill: z.string().trim().max(200),
  statement: z.string().trim().max(4000),
  solution: z.string().trim().max(6000),
  stage: z.enum(exerciseStages),
  minutes: z.number().int().min(2).max(180),
  /** Question du chat à laquelle il répond : l'exercice s'affiche sous la réponse. */
  question: z.string().max(60),
})

/** Matière que l'étudiant veut travailler ce jour-là. Vide : l'ordre habituel. */
export const relayFocusSchema = z.object({ title: z.string().trim().min(1).max(200), subject: z.string().trim().max(100) })

export const partStates = ['juste', 'a_reprendre', 'absente'] as const
/** Verdict d'une question. « absente » : pas dans cet envoi, l'application garde alors le verdict d'avant. */
const reportPartSchema = z.object({ name: z.string().trim().min(1).max(20), state: z.enum(partStates) })
export type ReportPart = z.infer<typeof reportPartSchema>

/**
 * Fiche remplie par Claude après avoir corrigé une réponse. La durée et l'autonomie n'y figurent pas :
 * seul l'étudiant les connaît, il les donne en envoyant sa réponse.
 */
export const relayReportSchema = z.object({
  /** Titre de l'exercice corrigé. */
  title: z.string().trim().min(1).max(200),
  /** Question du chat qui contenait la réponse. */
  question: z.string().min(1).max(60),
  result: z.enum(attemptResults),
  writing: z.enum(writingLevels).nullable(),
  cause: z.enum(errorCategories).nullable(),
  mistake: z.string().trim().max(800),
  correction: z.string().trim().max(1500),
  /** Compétences en cause, par leur intitulé. Vide : toutes celles de l'exercice. */
  skills: z.array(z.string().trim().min(1).max(200)).max(6),
  /** Questions de l'énoncé, une par une. Absent des fiches plus anciennes. */
  parts: z.array(reportPartSchema).max(30).optional(),
})

const action = z.object({ id: z.string().min(1), seq: z.number().int().positive(), createdAt: z.string() })
/** Action rangée par le relais, dans l'ordre de `seq`, et appliquée une seule fois par appareil. */
export const relayActionSchema = z.discriminatedUnion('type', [
  action.extend({ type: z.literal('creer_tache'), task: relayTaskSchema }),
  action.extend({ type: z.literal('creer_echeance'), deadline: relayDeadlineSchema }),
  action.extend({ type: z.literal('regler_parcours'), pathway: relayPathwaySchema }),
  action.extend({ type: z.literal('lister_exercice'), exercise: relayExerciseSchema }),
  action.extend({ type: z.literal('choisir_matiere'), focus: relayFocusSchema }),
  action.extend({ type: z.literal('remplir_fiche'), report: relayReportSchema }),
])

export type RelayTask = z.infer<typeof relayTaskSchema>
export type RelayDeadline = z.infer<typeof relayDeadlineSchema>
export type RelayPathway = z.infer<typeof relayPathwaySchema>
export type RelayExercise = z.infer<typeof relayExerciseSchema>
export type RelayReport = z.infer<typeof relayReportSchema>
export type RelayAction = z.infer<typeof relayActionSchema>

/** Une copie de DS entière. Chaque photo occupe la mémoire de l'iPhone et consomme l'abonnement Claude. */
export const MAX_PHOTOS = 10
/** Pages d'un cours ou d'un TD par analyse. Un document plus long s'envoie en plusieurs fois. */
export const MAX_PAGES = 20
/** Longueur d'une photo en base64 : la base du relais refuse les lignes de plus de 2 Mo. */
export const MAX_PHOTO_LENGTH = 1_400_000

/** Longueur d'un enregistrement en base64 : une demi-minute de WAV à 16 kHz. Une dictée plus longue part en plusieurs morceaux. */
export const MAX_AUDIO_LENGTH = 1_400_000

export const relayQuestionSchema = z
  .object({
    id: z.uuid(),
    /** « analyse » : relever les compétences, le cours et les exercices des pages jointes. « mots » : écrire ce que Jarvis dira ces jours-ci. « portrait » : dire ce qu'il a compris de l'étudiant. */
    kind: z.enum(['question', 'analyse', 'mots', 'portrait']).default('question'),
    /** Conversation : vide pour la générale, sinon propre à une chose à faire. */
    thread: z.string().max(80).default(''),
    /** Tâche et exercice concernés ; vide pour une question libre. */
    subject: z.string().max(8000),
    text: z.string().max(4000),
    photos: z.number().int().min(0).max(MAX_PAGES),
    /** Réponse à un exercice : Claude corrige, puis remplit la fiche. */
    report: z.boolean().default(false),
    /** Dite à voix haute, et la réponse sera écoutée : courte, sans formule à lire. */
    voice: z.boolean().default(false),
  })
  .refine((q) => (q.kind === 'analyse' ? q.photos > 0 : q.photos <= MAX_PHOTOS && (q.text.trim() !== '' || q.photos > 0)))

export const relayAnswerSchema = z.object({ seq: z.number().int().positive(), question: z.string().min(1), text: z.string().min(1), createdAt: z.string(), /** La correction est là, la fiche suit. */ report: z.boolean().optional() })

/** Telle que l'application l'envoie : ce qui a une valeur par défaut peut manquer. */
export type RelayQuestion = z.input<typeof relayQuestionSchema>
export type RelayAnswer = z.infer<typeof relayAnswerSchema>

/** Mots de Jarvis pour un jour. Ils servent aussi aux notifications : rien d'intime, l'écran peut être vu. */
const spokenWord = z.string().trim().min(5).max(120)
/** Le widget montre la citation et cette phrase en entier. */
export const QUOTE_LINE_MAX = 64
export const relayWordsSchema = z.array(
  z.object({ date: calendarDate, morning: spokenWord, afternoon: spokenWord, evening: spokenWord, /** Objectif du jour tenu. */ done: spokenWord, /** Du travail noté, mais trop peu. Absents d'un relais plus ancien. */ more: spokenWord.optional(), /** Il veut arrêter avant l'objectif. */ quit: spokenWord.optional(), /** Sous la citation du widget. */ quote: z.string().trim().min(5).max(QUOTE_LINE_MAX) }),
).min(1).max(4)
export type RelayWords = z.infer<typeof relayWordsSchema>

/** Portrait hebdomadaire écrit par Claude. L'étudiant le lit, le corrige et l'efface dans l'application. */
export const relayPortraitSchema = z.object({
  traits: z.array(z.object({ theme: z.enum(portraitThemes), text: z.string().trim().min(10).max(220), /** Faits du dossier qui l'appuient. */ proof: z.string().trim().min(5).max(220), trust: z.enum(portraitTrusts) })).min(1).max(8),
  evolution: z.string().trim().max(300),
  talk: z.string().trim().min(10).max(300),
  questions: z.array(z.object({ text: z.string().trim().min(10).max(180), use: z.string().trim().min(5).max(120) })).max(3),
})
export type RelayPortrait = z.infer<typeof relayPortraitSchema>

const key = z.string().trim().min(1).max(40)
/** Numéro de la page envoyée, de 1 à `photos` ; null si le contenu ne vient d'aucune page. */
const sentPage = z.number().int().min(1).max(MAX_PAGES).nullable()

/** Lecture d'une page manuscrite. Absents si le relais est plus ancien ou la page imprimée. */
const reading = {
  handwritten: z.boolean().optional(),
  /** Passages dont la lecture est incertaine, à comparer avec la page. */
  doubts: z.array(z.string().trim().min(1).max(300)).max(20).optional(),
  /** Schémas : page envoyée et bande de cette page, en pourcentage de sa hauteur. */
  figures: z.array(z.object({ page: z.number().int().min(1).max(MAX_PAGES), top: z.number().int().min(0).max(99), bottom: z.number().int().min(1).max(100) }).refine((f) => f.bottom > f.top)).max(6).optional(),
}

/** Ce que Claude a relevé dans des pages. Rien n'entre dans Majorant sans l'accord de l'étudiant. */
export const relayProposalSchema = z.object({
  knowledge: z.array(z.object({ key, kind: z.enum(knowledgeKinds), title: z.string().trim().min(1).max(200), content: z.string().trim().max(4000), page: sentPage, ...reading })).max(80),
  skills: z.array(z.object({ key, label: z.string().trim().min(1).max(200), knowledge: z.array(key).max(20) })).max(40),
  exercises: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(200),
        stage: z.enum(exerciseStages),
        skills: z.array(key).min(1).max(6),
        statement: z.string().trim().min(1).max(4000),
        solution: z.string().trim().max(6000),
        minutes: z.number().int().min(2).max(180),
        page: sentPage,
        ...reading,
      }),
    )
    .max(100),
})
export type RelayProposal = z.infer<typeof relayProposalSchema>

/** Message du soir préparé par l'application : le relais l'envoie à l'heure dite, sans réveiller Claude. */
export const relayReminderSchema = z.object({
  /** Adresse de notification donnée par le navigateur, et clés qui chiffrent le message pour lui seul. */
  address: z.url().max(1000),
  p256dh: z.string().regex(/^[\w-]{80,100}={0,2}$/),
  auth: z.string().regex(/^[\w-]{20,30}={0,2}$/),
  time: clock,
  /** Dernier soir préparé. Au-delà, le programme n'est plus connu. */
  until: calendarDate,
  /** Sans heure : programme du soir, envoyé à `time`. Avec heure : message de Jarvis (matin, relance, bilan). */
  messages: z
    .array(z.object({ date: calendarDate, time: clock.optional(), title: z.string().min(1).max(100), text: z.string().max(1200), /** Moment et phrase de Jarvis, rendus à l'appareil avec la notification : il retient ce qui l'a remis au travail. */ slot: z.enum(signalSlots).optional(), said: z.string().max(300).optional() }))
    .max(40),
})
export type RelayReminder = z.infer<typeof relayReminderSchema>

/**
 * Messages de Jarvis : heure du matin et du bilan (null = aucun), relance si rien n'est commencé.
 * `strong` : trois relances rapprochées au lieu d'une. Absent = oui, l'étudiant l'a demandé.
 */
export interface CoachSettings {
  morning: string | null
  nudge: boolean
  strong?: boolean
  /** Des nouvelles dans la journée, avant la séance du soir. Absent = oui, l'étudiant l'a demandé. */
  visits?: boolean
  review: string | null
}
export const defaultCoach: CoachSettings = { morning: '07:00', nudge: true, review: '22:30' }

/** Texte signé par l'appareil : une signature ne vaut que pour cette requête, ce contenu et ce moment. */
export const signedText = (method: string, path: string, timestamp: string, bodyHash = ''): string =>
  [method, path, timestamp, ...(bodyHash ? [bodyHash] : [])].join('\n')

/** Ce que les widgets de l'iPhone reçoivent, et rien d'autre : ni souvenirs, ni conversations, ni détail des erreurs. */
export interface WidgetData {
  envoye_le: string
  /** Dernier jour où Majorant a été ouvert : au-delà, les widgets ne savent rien. */
  jour: string
  echeances: { date: string; heure: string | null; quoi: string; type: string; matiere: string | null }[]
  regularite: { jours_notes: string[]; serie: number; record: number }
  semaine: { jours: number; exercices: number; seul: number; minutes: number }
  defi: { titre: string; fait: number; but: number }
  chapitres: { titre: string; matiere: string | null; maitrise: number | null; competences: number; testees: number; solides: number; erreurs: number }[]
  erreurs: number
  /** Aujourd'hui et la suite, calculés d'avance. Null : dossier d'une version plus ancienne. */
  jours: { date: string; mission: { quoi: string; minutes: number; matiere: string | null } | null; minutes_faites: number; minutes_restantes: number; mots: string[]; citation: { texte: string; auteur: string; jarvis: string } | null }[] | null
  progression: { pct: number; semaine: number } | null
}
