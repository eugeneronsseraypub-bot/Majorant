/** Libellés français des valeurs énumérées. Les valeurs stockées, elles, ne changent jamais. */
import type { Attempt, AttemptStage, Chapter, Deadline, DocumentMeta, DocumentPage, ErrorEntry, Exercise, Knowledge, ReviewOutcome, SkillRank, Slot, SubjectColor, Task } from './schema'

export const chapterStatusLabels: Record<Chapter['status'], string> = {
  a_venir: 'À venir',
  en_cours: 'En cours',
  termine: 'Terminé',
  connu: 'Connu',
}

export const taskKindLabels: Record<Task['kind'], string> = {
  cours: 'Cours',
  td: 'TD',
  dm: 'DM',
  revision: 'Révision',
  colle: 'Khôlle',
  ds: 'DS',
  autre: 'Autre',
}

export const priorityLabels: Record<Task['priority'], string> = {
  basse: 'Basse',
  normale: 'Normale',
  haute: 'Haute',
}

export const deadlineKindLabels: Record<Deadline['kind'], string> = {
  ds: 'DS',
  colle: 'Khôlle',
  dm: 'DM',
  concours: 'Concours',
  autre: 'Autre',
}

export const slotKindLabels: Record<Slot['kind'], string> = {
  cours: 'Cours',
  td: 'TD',
  tp: 'TP',
  colle: 'Khôlle',
  ds: 'DS',
  etude: 'Travail personnel',
  autre: 'Autre',
}

export const slotWeekLabels: Record<Slot['week'], string> = {
  toutes: 'Toutes les semaines',
  A: 'Semaine A',
  B: 'Semaine B',
}

export const errorCategoryLabels: Record<ErrorEntry['category'], string> = {
  cours: 'Cours non su',
  methode: 'Méthode',
  calcul: 'Calcul',
  comprehension: 'Compréhension',
  redaction: 'Rédaction',
  etourderie: 'Étourderie',
  temps: 'Gestion du temps',
}

/** Pour trancher honnêtement entre les causes. */
export const errorCategoryCriteria: Record<ErrorEntry['category'], string> = {
  cours: 'Je ne savais pas énoncer la définition, le théorème ou une hypothèse.',
  methode: 'Je savais le cours, mais pas comment démarrer ni quelle méthode choisir.',
  calcul: 'La démarche était bonne, un calcul est faux.',
  comprehension: 'J’ai mal compris l’énoncé ou le sens d’une notion.',
  redaction: 'Le résultat est juste, mais mal justifié ou mal rédigé.',
  etourderie: 'Je sais le faire et une relecture l’aurait vu.',
  temps: 'J’aurais su le faire avec plus de temps.',
}

/** Consigne donnée avec l'exercice suivant. */
export const errorCategoryAdvice: Record<ErrorEntry['category'], string> = {
  cours: 'Récite d’abord le cours sans support, hypothèses comprises.',
  methode: 'Écris les étapes de la méthode avant de commencer.',
  calcul: 'Contrôle chaque ligne avant de passer à la suivante.',
  comprehension: 'Reformule l’énoncé avec tes mots avant de chercher.',
  redaction: 'Rédige tout, puis fais relire : sans relecture, rien n’est prouvé.',
  etourderie: 'Garde du temps pour relire et contrôler ton résultat.',
  temps: 'Chronomètre-toi et note la durée réelle.',
}

export const documentKindLabels: Record<DocumentMeta['kind'], string> = {
  cours: 'Cours',
  td: 'TD',
  dm: 'DM',
  ds: 'DS',
  colle: 'Khôlle',
  corrige_td: 'Corrigé de TD',
  corrige_dm: 'Corrigé de DM',
  corrige_ds: 'Corrigé de DS',
  corrige_colle: 'Corrigé de khôlle',
  corrige: 'Autre corrigé',
  autre: 'Autre',
}

export const documentOriginLabels: Record<NonNullable<DocumentMeta['origin']>, string> = {
  professeur: 'Professeur',
  personnel: 'Personnel',
  genere: 'Généré, à vérifier',
}

export const pageStatusLabels: Record<DocumentPage['status'], string> = {
  texte: 'Texte lu',
  vide: 'Vide',
  scan: 'Probablement scannée',
  a_verifier: 'À vérifier',
  echec: 'Lecture échouée',
}

export const reviewOutcomeLabels: Record<ReviewOutcome, string> = {
  oublie: 'Oublié',
  difficile: 'Difficile',
  acquis: 'Acquis',
}

export const knowledgeKindLabels: Record<Knowledge['kind'], string> = {
  notion: 'Notion fondamentale',
  definition: 'Définition',
  theoreme: 'Théorème ou propriété',
  demonstration: 'Démonstration exigible',
  methode: 'Méthode',
  erreur_classique: 'Erreur classique',
}

export const knowledgeGroupLabels: Record<Knowledge['kind'], string> = {
  notion: 'Notions fondamentales',
  definition: 'Définitions',
  theoreme: 'Théorèmes et propriétés',
  demonstration: 'Démonstrations exigibles',
  methode: 'Méthodes',
  erreur_classique: 'Erreurs classiques',
}

export const stageLabels: Record<AttemptStage, string> = {
  theorie: 'Cours',
  comprehension: 'Compréhension',
  application: 'Application directe',
  intermediaire: 'Intermédiaire',
  difficile: 'Difficile',
  transversal: 'Transversal',
}

export const exerciseStageLabels: Record<Exercise['stage'], string> = {
  comprehension: stageLabels.comprehension,
  application: stageLabels.application,
  intermediaire: stageLabels.intermediaire,
  difficile: stageLabels.difficile,
  transversal: stageLabels.transversal,
}

export const skillRankLabels: Record<SkillRank, string> = { essentiel: 'Essentiel', utile: 'Utile', bonus: 'Bonus' }

export const originLabels: Record<Knowledge['origin'], string> = {
  professeur: 'Professeur',
  personnel: 'Ajout personnel',
  genere: 'Généré, à vérifier',
}

/** Sépare ce que Claude a relevé dans une page de ce qu'il a écrit lui-même. */
export const contentOrigin = ({ origin, transcribed }: Pick<Knowledge, 'origin' | 'transcribed'>): string =>
  origin === 'genere' && transcribed ? 'Relevé par Claude, à vérifier' : originLabels[origin]

export const attemptResultLabels: Record<Attempt['result'], string> = {
  echec: 'Échoué',
  partiel: 'Partiel',
  reussi: 'Réussi',
}

export const autonomyLabels: Record<Attempt['autonomy'], string> = {
  corrige: 'Avec corrigé',
  indice: 'Avec aide',
  seul: 'Seul',
}

export const writingLabels: Record<NonNullable<Attempt['writing']>, string> = {
  insuffisante: 'Insuffisante',
  correcte: 'Correcte',
  rigoureuse: 'Rigoureuse',
}

export const skillLevelLabels = ['Non évaluée', 'Fragile', 'Partielle', 'Solide', 'Maîtrisée'] as const

export const subjectColorLabels: Record<SubjectColor, string> = {
  bleu: 'Bleu',
  vert: 'Vert',
  ocre: 'Ocre',
  rouge: 'Rouge',
  violet: 'Violet',
  turquoise: 'Turquoise',
  rose: 'Rose',
  gris: 'Gris',
}

export const weekdayLabels = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'] as const
