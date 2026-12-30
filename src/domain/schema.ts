/**
 * Source unique de vérité du modèle de données.
 * Les types TypeScript sont déduits des schémas, et ces mêmes schémas valident
 * les sauvegardes avant restauration. Voir DATA_MODEL.md.
 */
import { z } from 'zod'

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const reference = z.string().min(1).nullable()

const entity = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** Présent uniquement sur les données de démonstration. */
  demo: z.boolean().optional(),
})

export const subjectColors = ['bleu', 'vert', 'ocre', 'rouge', 'violet', 'turquoise', 'rose', 'gris'] as const
/** « connu » : l'étudiant dit bien le connaître. Ce n'est pas une preuve, seulement un point de départ. */
export const chapterStatuses = ['a_venir', 'en_cours', 'termine', 'connu'] as const
export const taskKinds = ['cours', 'td', 'dm', 'revision', 'colle', 'ds', 'autre'] as const
export const taskStatuses = ['a_faire', 'en_cours', 'termine'] as const
export const priorities = ['basse', 'normale', 'haute'] as const
export const deadlineKinds = ['ds', 'colle', 'dm', 'concours', 'autre'] as const
export const slotKinds = ['cours', 'td', 'tp', 'colle', 'ds', 'etude', 'autre'] as const
export const slotWeeks = ['toutes', 'A', 'B'] as const
export const errorCategories = ['cours', 'methode', 'calcul', 'comprehension', 'redaction', 'etourderie', 'temps'] as const
export const documentKinds = ['cours', 'td', 'dm', 'ds', 'colle', 'corrige_td', 'corrige_dm', 'corrige_ds', 'corrige_colle', 'corrige', 'autre'] as const
export const reviewOutcomes = ['oublie', 'difficile', 'acquis'] as const
export const knowledgeKinds = ['notion', 'definition', 'theoreme', 'demonstration', 'methode', 'erreur_classique'] as const
/** Étapes de l'apprentissage actif, dans l'ordre. « theorie » se vérifie sur les connaissances, le reste par exercice. */
export const exerciseStages = ['comprehension', 'application', 'intermediaire', 'difficile', 'transversal'] as const
export const attemptStages = ['theorie', ...exerciseStages] as const
/** D'où vient un contenu. Rien n'est attribué au professeur sans choix explicite. */
export const origins = ['professeur', 'personnel', 'genere'] as const
export const attemptResults = ['echec', 'partiel', 'reussi'] as const
export const autonomyLevels = ['corrige', 'indice', 'seul'] as const
export const writingLevels = ['insuffisante', 'correcte', 'rigoureuse'] as const
/**
 * Résultat de la lecture d'une page de PDF. « scan » et « a_verifier » sont des présomptions :
 * image sur l'essentiel de la page, ou contenu visible sans texte exploitable.
 */
export const pageStatuses = ['texte', 'vide', 'scan', 'a_verifier', 'echec'] as const

export const subjectSchema = entity.extend({
  name: z.string().min(1),
  color: z.enum(subjectColors),
  /** Importance relative dans la planification, de 1 à 5. */
  weight: z.number().int().min(1).max(5),
  order: z.number(),
})

export const chapterSchema = entity.extend({
  subjectId: z.string().min(1),
  title: z.string().min(1),
  order: z.number(),
  status: z.enum(chapterStatuses),
  notes: z.string(),
  /** Répétition espacée : palier atteint et prochaine révision. */
  reviewStage: z.number().int().min(0),
  nextReviewOn: isoDate.nullable(),
})

export const taskSchema = entity.extend({
  title: z.string().min(1),
  kind: z.enum(taskKinds),
  status: z.enum(taskStatuses),
  priority: z.enum(priorities),
  estimatedMinutes: z.number().int().positive(),
  /** Durée mesurée par le minuteur ; absente si la tâche a été cochée sans lui. */
  spentMinutes: z.number().int().positive().nullable().optional(),
  dueDate: isoDate.nullable(),
  /** Jour où l'on a choisi de faire la tâche (distinct de la date limite). */
  plannedFor: isoDate.nullable(),
  completedAt: z.string().nullable(),
  subjectId: reference,
  chapterId: reference,
  deadlineId: reference,
  notes: z.string(),
})

export const deadlineSchema = entity.extend({
  title: z.string().min(1),
  kind: z.enum(deadlineKinds),
  date: isoDate,
  time: clock.nullable(),
  subjectId: reference,
  chapterIds: z.array(z.string()),
  /** Khôlle : questions de cours données par le professeur. Absent ou vide = tout énoncé des chapitres peut tomber. */
  knowledgeIds: z.array(z.string()).optional(),
  notes: z.string(),
})

export const slotSchema = entity.extend({
  title: z.string(),
  kind: z.enum(slotKinds),
  /** 1 = lundi … 7 = dimanche. */
  weekday: z.number().int().min(1).max(7),
  start: clock,
  end: clock,
  week: z.enum(slotWeeks),
  subjectId: reference,
  location: z.string(),
})

/** Rang d'une méthode dans son chapitre, d'après ce que demandent les DS et les TD de l'étudiant. */
export const skillRanks = ['essentiel', 'utile', 'bonus'] as const
/** Exemple corrigé étape par étape, à ouvrir quand on est bloqué. Écrit par Claude, donc signalé à l'écran. */
export const exampleSchema = z.object({ statement: z.string().min(1), solution: z.string().min(1) })

export const skillSchema = entity.extend({
  chapterId: z.string().min(1),
  label: z.string().min(1),
  /** Auto-évaluation, 0 = aucune … 4. Simple ressenti : ne prouve jamais la maîtrise (voir `attempts`). */
  level: z.number().int().min(0).max(4),
  assessedAt: z.string().nullable(),
  /** Points de cours nécessaires, vérifiés en début de séance. Vide = ceux du chapitre. */
  knowledgeIds: z.array(z.string()),
  /** Absent partout dans un chapitre : il n'est pas trié, tout s'y travaille comme avant (voir pedagogy/priority.ts). */
  rank: z.enum(skillRanks).optional(),
  /** Où la méthode sert, d'après un sujet ou un TD précis : « Tombé au DS 5 de l'an dernier ». */
  serves: z.string().optional(),
  /** Réflexe : ce qu'il faut reconnaître dans un énoncé, et le premier geste. Une ou deux phrases, à se redire de tête. */
  cue: z.string().optional(),
  example: exampleSchema.optional(),
})

/** Bande d'une page du document, en pourcentage de sa hauteur : un schéma se garde en image, jamais redessiné. */
export const figureSchema = z.object({ page: z.number().int().positive(), top: z.number().int().min(0).max(99), bottom: z.number().int().min(1).max(100) })

/** Origine d'un contenu et page du PDF où le retrouver. */
const sourced = entity.extend({
  chapterId: z.string().min(1),
  title: z.string().min(1),
  origin: z.enum(origins),
  documentId: reference,
  page: z.number().int().positive().nullable(),
  /** Présent et vrai si Claude l'a relevé dans une page de l'étudiant. Absent d'un contenu généré : Claude l'a écrit lui-même. */
  transcribed: z.boolean().optional(),
  /** Schémas du document d'origine à montrer avec le texte. */
  figures: z.array(figureSchema).optional(),
})

/** Ce qu'il faut savoir dans un chapitre. */
export const knowledgeSchema = sourced.extend({
  kind: z.enum(knowledgeKinds),
  content: z.string(),
})

export const pickedSchema = z.object({
  /** Moment du choix : un essai plus récent sort l'exercice de la liste. */
  at: z.string().min(1),
  by: z.enum(['etudiant', 'claude']),
  /** Question du chat dans laquelle Claude l'a proposé, pour le retrouver sous sa réponse. */
  question: z.string().optional(),
  /** Retiré de la liste par l'étudiant, sans l'avoir fait. */
  removed: z.boolean().optional(),
})

export const exerciseSchema = sourced.extend({
  stage: z.enum(exerciseStages),
  skillIds: z.array(z.string()),
  statement: z.string(),
  solution: z.string(),
  targetMinutes: z.number().int().positive().nullable(),
  /** Mis dans la liste à faire, par l'étudiant ou par Claude. Absent : l'application décide seule quand le proposer. */
  picked: pickedSchema.optional(),
  /** Où il sert, et son exemple corrigé. Absents : ceux de sa compétence. */
  serves: z.string().optional(),
  example: exampleSchema.optional(),
  /** Épreuve finale du chapitre : cachée tant que l'essentiel n'est pas solide, faite une seule fois, seul et chronométré. */
  final: z.literal(true).optional(),
  /** Même exercice, autres valeurs : identifiant de l'original. Se refait seul après avoir lu le corrigé. */
  variantOf: z.string().optional(),
})

/**
 * Un essai sur une connaissance ou un exercice : la seule preuve de maîtrise.
 * Intitulé, étape, compétences et durée visée sont recopiés pour que la preuve
 * survive à la modification ou à la suppression de l'exercice.
 */
export const attemptSchema = entity.extend({
  chapterId: z.string().min(1),
  targetType: z.enum(['connaissance', 'exercice']),
  targetId: z.string().min(1),
  /** Essai sur une variante : identifiant de l'original. Les deux ne comptent que pour un exercice. */
  variantOf: z.string().optional(),
  label: z.string(),
  skillIds: z.array(z.string()),
  stage: z.enum(attemptStages),
  result: z.enum(attemptResults),
  autonomy: z.enum(autonomyLevels),
  /** null = rédaction ou durée non relevée. */
  writing: z.enum(writingLevels).nullable(),
  minutes: z.number().int().positive().nullable(),
  targetMinutes: z.number().int().positive().nullable(),
  cause: z.enum(errorCategories).nullable(),
  errorId: reference,
  date: isoDate,
  /** Corrigé et noté par Claude, d'après la réponse envoyée. Absent : noté par l'étudiant. */
  origin: z.literal('genere').optional(),
})

export const errorSchema = entity.extend({
  subjectId: reference,
  chapterId: reference,
  category: z.enum(errorCategories),
  /** Compétences en cause : ce sont leurs exercices qui prouvent la correction. */
  skillIds: z.array(z.string()),
  /** Niveau où l'erreur a été commise, donc à réussir ; null = non précisé. */
  stage: z.enum(exerciseStages).nullable(),
  source: z.string(),
  description: z.string().min(1),
  correction: z.string(),
  reviewStage: z.number().int().min(0),
  /** null = erreur considérée comme corrigée. */
  nextReviewOn: isoDate.nullable(),
  /** Rédigée par Claude en corrigeant une réponse. Absent : notée par l'étudiant. */
  origin: z.literal('genere').optional(),
})

export const documentSchema = entity.extend({
  name: z.string().min(1),
  kind: z.enum(documentKinds),
  subjectId: reference,
  /** Un document peut servir dans plusieurs chapitres : le fichier, lui, n'existe qu'une fois. */
  chapterIds: z.array(z.string()),
  /** null = non précisée. Jamais attribuée au professeur sans choix de l'étudiant. */
  origin: z.enum(origins).nullable(),
  /** Empreinte du fichier d'origine ; null tant qu'elle n'est pas calculée. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
  size: z.number().nonnegative(),
  pageCount: z.number().int().positive(),
  lastPage: z.number().int().positive(),
})

/** Historique des révisions, conservé pour le suivi de progression. */
export const reviewSchema = entity.extend({
  targetType: z.enum(['chapitre', 'erreur']),
  targetId: z.string().min(1),
  subjectId: reference,
  outcome: z.enum(reviewOutcomes),
  minutes: z.number().nonnegative(),
  date: isoDate,
})

export const signalKinds = ['depart', 'arret', 'report', 'evite', 'message', 'raison'] as const
export const signalSlots = ['visite', 'seance', 'relance', 'retour'] as const
export const stopReasons = ['fatigue', 'difficulte', 'ennui', 'telephone', 'imprevu', 'fini'] as const

/** Un geste fait dans Majorant : c'est de là que Jarvis apprend. Aucun contenu de travail, aucune activité hors de l'application. */
export const signalSchema = entity.extend({
  date: isoDate,
  kind: z.enum(signalKinds),
  /** Message reçu : à quel moment de la journée. */
  slot: z.enum(signalSlots).nullable(),
  /** Phrase dite par Jarvis ; pour « evite », la matière laissée de côté. */
  text: z.string().max(300),
  /** Arrêt ou report : vrai si l'étudiant est finalement resté. */
  stayed: z.boolean().nullable(),
  /** Arrêt : minutes faites au minuteur. */
  minutes: z.number().nonnegative().nullable(),
  /** « raison » : pourquoi il s'est arrêté ; null s'il n'a pas voulu le dire. */
  reason: z.enum(stopReasons).nullable(),
})

export const spanKinds = ['chrono', 'ecran', 'envoi', 'jour'] as const
/**
 * Temps passé à travailler dans Majorant, mesuré sur l'appareil et jamais déclaré. « chrono » : le minuteur tournait ;
 * « ecran » : un écran de travail était ouvert et utilisé ; « envoi » : une copie ou une question est partie ;
 * « jour » : une journée ancienne, réduite à son total. Voir pedagogy/work-time.ts.
 */
export const spanSchema = entity.extend({
  date: isoDate,
  kind: z.enum(spanKinds),
  start: z.string(),
  end: z.string(),
  /** « exercise:<id> » ou « task:<id> » ; vide si l'activité n'est pas connue. */
  key: z.string().max(200),
  /** Total de la journée, pour « jour » seulement. */
  minutes: z.number().nonnegative().optional(),
})

/** La ville. Le barème est dans planning/city-rules.ts, les noms affichés dans domain/city-labels.ts. */
export const decorIds = ['banc', 'fanion', 'parterre', 'horloge', 'haie', 'etal', 'fontaine', 'kiosque', 'automate', 'bassin', 'verger', 'oiseaux', 'dirigeable', 'feux', 'neige', 'aurore'] as const
export const buildingIds = ['immeuble', 'etable', 'fonderie', 'gare', 'chaudiere', 'entrepot', 'parc', 'atelier', 'marche'] as const
/** Travaux de toute la ville, sans terrain. */
export const workIds = ['rues', 'lampes', 'arbres', 'train', 'monument'] as const
export const steamModes = ['priorite', 'normal', 'arret'] as const
export const goodIds = ['metal', 'vivres'] as const
export const dayGrades = ['bonne', 'faible', 'vide', 'calme'] as const
export const contractKinds = ['metal', 'vivres', 'habitants', 'quotas', 'chantiers'] as const
export const modEffects = ['vapeur', 'metal', 'vivres', 'pieces', 'arrivees'] as const
const count = z.number().int().min(0)
const amount = z.number().nonnegative()
export const cityPlotSchema = z.object({
  /** Numéro du terrain. */
  n: count,
  kind: z.enum(buildingIds),
  level: z.number().int().positive(),
  /** Usure, de 0 à 100. À 100, la machine est en panne. */
  wear: z.number().min(0).max(100),
  mode: z.enum(steamModes),
  /** Tout ce qu'il a coûté : la démolition en rend une partie. */
  paid: z.object({ coins: count, metal: count }),
  /** Produit et pas encore ramassé. `gold` : une part vient d'un jour doré. */
  ready: z.object({ coins: amount, metal: amount, gold: z.literal(true).optional() }).optional(),
})
export const cityOfferSchema = z.object({ kind: z.enum(contractKinds), tier: z.number().int().min(0).max(2), target: z.number().int().positive(), coins: count, gears: count })
export const cityReportSchema = z.object({
  date: isoDate,
  grade: z.enum(dayGrades),
  minutes: amount,
  metal: amount,
  vivres: amount,
  coins: amount,
  /** Habitants arrivés moins habitants partis. */
  people: z.number().int(),
  trust: z.number(),
  /** Habitants qui n'ont pas mangé. */
  hungry: count,
  quota: z.enum(['tenu', 'rate']).nullable(),
  contract: z.enum(['tenu', 'rate']).nullable(),
  /** Terrains tombés en panne dans la nuit. */
  broken: z.array(count),
  /** Ce qu'une soirée trop courte a coûté. */
  lost: z.object({ coins: amount, metal: amount }).optional(),
  /** Ce que l'équipe de nuit a laissé dans les bâtiments. */
  night: z.object({ coins: amount, metal: amount }).optional(),
  /** Élan avant et après cette journée. */
  streak: z.object({ from: count, to: count }).optional(),
})
/** La ville à la fin d'une journée. Les engrenages gagnés par le travail se comptent à part : ce nombre peut être négatif. */
export const cityStateSchema = z.object({
  coins: amount,
  metal: amount,
  vivres: amount,
  gears: z.number().int(),
  people: count,
  trust: z.number().min(0).max(100),
  plots: z.array(cityPlotSchema),
  works: z.record(z.enum(workIds), count),
  decor: z.array(z.enum(decorIds)),
  mods: z.array(z.object({ effect: z.enum(modEffects), factor: z.number().positive(), until: isoDate })),
  contract: z.object({ week: isoDate, offers: z.array(cityOfferSchema), chosen: cityOfferSchema.nullable(), progress: amount, done: z.boolean() }).nullable(),
  /** Quotas tenus de suite ; négatif s'ils sont ratés. */
  quotaRun: z.number().int(),
  /** Journées sans travail noté, de suite. */
  emptyDays: count,
  /** Dernières décisions proposées, pour ne pas les revoir trop vite. */
  seen: z.array(z.string()),
  /** Coffres pas encore ouverts. `minutes` manque sur les plus anciens. */
  chests: z.array(z.object({ date: isoDate, tier: z.enum(['simple', 'beau', 'grand']), minutes: amount.optional() })),
  /** Bâtiments offerts, pas encore posés. */
  gifts: z.array(z.object({ date: isoDate, minutes: amount })).optional(),
  /** Bonnes journées de suite. */
  streak: count.optional(),
  /** Niveau atteint par la ville. Il ne redescend pas. */
  rank: count.optional(),
  report: cityReportSchema.nullable(),
})
const cityMove = entity.extend({ date: isoDate })
/**
 * Journal de la ville : ce que l'étudiant décide, et la ville au soir de chaque journée arrêtée.
 * Le reste se recalcule à partir du travail noté (planning/city.ts).
 */
export const cityMoveSchema = z.discriminatedUnion('kind', [
  cityMove.extend({ kind: z.literal('fondation') }),
  /** `minutes`, `goal` : ce qui a compté ce jour-là. Un réglage changé plus tard ne réécrit pas le passé. */
  cityMove.extend({ kind: z.literal('jour'), minutes: amount, goal: amount, state: cityStateSchema }),
  /** `date` : la journée qui a gagné le coffre, pas celle où il est ouvert. */
  cityMove.extend({ kind: z.literal('coffre'), item: z.enum(decorIds).optional() }),
  /** Bâtiment offert. `date` : la journée qui l'a gagné. Sur un terrain déjà construit, il ajoute un niveau. */
  cityMove.extend({ kind: z.literal('poser'), plot: count, building: z.enum(buildingIds) }),
  /** Vide ces bâtiments dans la réserve. */
  cityMove.extend({ kind: z.literal('recolter'), plots: z.array(count).min(1) }),
  cityMove.extend({ kind: z.literal('construire'), plot: count, building: z.enum(buildingIds) }),
  cityMove.extend({ kind: z.literal('ameliorer'), plot: count }),
  cityMove.extend({ kind: z.literal('demolir'), plot: count }),
  cityMove.extend({ kind: z.literal('reparer'), plot: count }),
  cityMove.extend({ kind: z.literal('regler'), plot: count, mode: z.enum(steamModes) }),
  cityMove.extend({ kind: z.literal('travaux'), item: z.enum(workIds) }),
  /** Positif : acheté. Négatif : vendu. */
  cityMove.extend({ kind: z.literal('commerce'), good: z.enum(goodIds), quantity: z.number().int() }),
  cityMove.extend({ kind: z.literal('decision'), card: z.string().min(1), option: count }),
  /** Le contrat signé est gardé en entier : ses chiffres ne bougent plus. */
  cityMove.extend({ kind: z.literal('contrat'), offer: cityOfferSchema }),
])

export const portraitThemes = ['declic', 'frein', 'rythme', 'methode', 'moral', 'matiere', 'ambition'] as const
export const portraitTrusts = ['hypothese', 'probable', 'sur'] as const
/** Ce que Claude conclut de ses données. Une interprétation, jamais un fait : l'étudiant tranche. */
export const portraitSchema = z.object({
  date: isoDate,
  traits: z.array(z.object({ theme: z.enum(portraitThemes), text: z.string().max(300), proof: z.string().max(300), trust: z.enum(portraitTrusts), confirmed: z.boolean().default(false) })).max(8),
  /** Ce qui a changé depuis le portrait précédent. */
  evolution: z.string().max(400),
  /** Comment lui parler pour qu'il se mette au travail. */
  talk: z.string().max(400),
  questions: z.array(z.object({ id: z.string().max(40), text: z.string().max(200), use: z.string().max(200) })).max(3),
})

export const dayForms = ['en_forme', 'ca_va', 'a_plat', 'stress'] as const

/** Ce que l'étudiant a raconté de lui à Jarvis, avec ses mots. Seul `portrait` est déduit, par Claude, et reste signalé comme tel. */
export const aboutSchema = z.object({
  /** Prénom ou surnom choisi. */
  name: z.string().max(40).default(''),
  /** Réponses aux questions de Jarvis : une par question, la dernière donnée. */
  facts: z.array(z.object({ id: z.string().max(40), text: z.string().max(300), date: isoDate, /** Texte de la question, quand elle n'est pas dans la liste de l'application. */ question: z.string().max(200).optional() })).max(60).default([]),
  /** Questions passées : Jarvis attend avant d'y revenir. */
  skipped: z.array(z.object({ id: z.string().max(40), date: isoDate })).max(60).default([]),
  /** Forme du jour, dite d'un geste. */
  days: z.array(z.object({ date: isoDate, form: z.enum(dayForms) })).max(60).default([]),
  /** Dernier jour des vacances en cours. */
  holidayUntil: isoDate.nullable().default(null),
  /** Dernier portrait écrit par Claude. */
  portrait: portraitSchema.optional(),
  /** Traits refusés par l'étudiant, et ce qui est vrai s'il l'a dit : Claude n'y revient pas. */
  refused: z.array(z.object({ text: z.string().max(300), truth: z.string().max(300), date: isoDate })).max(30).optional(),
  /** Ce qui a changé, portrait après portrait. */
  path: z.array(z.object({ date: isoDate, text: z.string().max(400) })).max(30).optional(),
})

export const settingsSchema = z.object({
  id: z.literal('app'),
  /** Temps de travail personnel visé, sans créneau d'étude dans l'emploi du temps. */
  weekdayMinutes: z.number().int().min(0),
  weekendMinutes: z.number().int().min(0),
  /** Lundi d'une semaine A ; null = pas d'alternance A/B. */
  weekAReference: isoDate.nullable(),
  lastBackupAt: z.string().nullable(),
  /** Fournisseur d'IA choisi. Jamais de clé ici. */
  aiProviderId: z.string().nullable(),
  /** Absent tant que l'étudiant n'a rien raconté. */
  about: aboutSchema.optional(),
  /** Matière à faire passer en premier, ce jour-là seulement. */
  focus: z.object({ date: isoDate, subjectId: z.string().min(1) }).nullable().optional(),
})

export type Entity = z.infer<typeof entity>
export type Subject = z.infer<typeof subjectSchema>
export type Chapter = z.infer<typeof chapterSchema>
export type Task = z.infer<typeof taskSchema>
export type Deadline = z.infer<typeof deadlineSchema>
export type Slot = z.infer<typeof slotSchema>
export type Skill = z.infer<typeof skillSchema>
export type SkillRank = (typeof skillRanks)[number]
export type Example = z.infer<typeof exampleSchema>
export type ErrorEntry = z.infer<typeof errorSchema>
export type DocumentMeta = z.infer<typeof documentSchema>
export type Review = z.infer<typeof reviewSchema>
export type Knowledge = z.infer<typeof knowledgeSchema>
export type Exercise = z.infer<typeof exerciseSchema>
export type Figure = z.infer<typeof figureSchema>
export type Attempt = z.infer<typeof attemptSchema>
export type AttemptStage = Attempt['stage']
export type Signal = z.infer<typeof signalSchema>
export type Span = z.infer<typeof spanSchema>
export type CityMove = z.infer<typeof cityMoveSchema>
export type CityState = z.infer<typeof cityStateSchema>
export type CityPlot = z.infer<typeof cityPlotSchema>
export type CityOffer = z.infer<typeof cityOfferSchema>
export type CityReport = z.infer<typeof cityReportSchema>
export type DecorId = (typeof decorIds)[number]
export type BuildingId = (typeof buildingIds)[number]
export type WorkId = (typeof workIds)[number]
export type SteamMode = (typeof steamModes)[number]
export type GoodId = (typeof goodIds)[number]
export type DayGrade = (typeof dayGrades)[number]
export type ContractKind = (typeof contractKinds)[number]
export type ModEffect = (typeof modEffects)[number]
export type StopReason = (typeof stopReasons)[number]
export type Portrait = z.infer<typeof portraitSchema>
export type Settings = z.infer<typeof settingsSchema>
export type About = z.infer<typeof aboutSchema>
export type DayForm = (typeof dayForms)[number]
export type ReviewOutcome = (typeof reviewOutcomes)[number]
export type SubjectColor = (typeof subjectColors)[number]

/** Contenu binaire d'un document, séparé de ses métadonnées pour garder les listes rapides. */
export interface DocumentFile {
  id: string
  data: ArrayBuffer
}

/** Texte lu sur une page. Recalculable à partir du PDF : jamais sauvegardé, jamais modifié à la main. */
export interface DocumentPage {
  documentId: string
  page: number
  status: (typeof pageStatuses)[number]
  text: string
  /** Version de l'extracteur : une amélioration entraîne une nouvelle lecture. */
  version: number
}

export type NewEntity<T extends Entity> = Omit<T, 'id' | 'createdAt' | 'updatedAt'>

export const defaultSettings: Settings = {
  id: 'app',
  weekdayMinutes: 180,
  weekendMinutes: 300,
  weekAReference: null,
  lastBackupAt: null,
  aiProviderId: null,
}

/** Toutes les données hors fichiers binaires : ce que lisent l'interface et les moteurs. */
export interface Workspace {
  subjects: Subject[]
  chapters: Chapter[]
  tasks: Task[]
  deadlines: Deadline[]
  slots: Slot[]
  skills: Skill[]
  errors: ErrorEntry[]
  documents: DocumentMeta[]
  reviews: Review[]
  knowledge: Knowledge[]
  exercises: Exercise[]
  /** Du plus ancien au plus récent. */
  attempts: Attempt[]
  /** Gestes notés pour que Jarvis apprenne. Du plus ancien au plus récent. */
  signals: Signal[]
  /** Temps de travail mesuré. */
  spans: Span[]
  /** Journal de la ville, du plus ancien au plus récent. Vide tant qu'elle n'est pas fondée. */
  city: CityMove[]
  settings: Settings
}
