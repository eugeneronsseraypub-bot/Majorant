import Dexie, { type Table } from 'dexie'
import type {
  Attempt,
  Chapter,
  CityMove,
  Deadline,
  DocumentFile,
  DocumentMeta,
  DocumentPage,
  ErrorEntry,
  Exercise,
  Knowledge,
  Review,
  Settings,
  Signal,
  Skill,
  Slot,
  Span,
  Subject,
  Task,
} from '../domain/schema'
import { upgradeDocumentToV3, upgradeErrorToV4, upgradeSkillToV4, upgradeSourcedToV5 } from './migrations'

/**
 * Version du schéma de données, enregistrée dans chaque sauvegarde.
 * Toute évolution ajoute un bloc `this.version(n)` : ne jamais modifier un bloc publié.
 */
export const SCHEMA_VERSION = 16

export class MajorantDatabase extends Dexie {
  subjects!: Table<Subject, string>
  chapters!: Table<Chapter, string>
  tasks!: Table<Task, string>
  deadlines!: Table<Deadline, string>
  slots!: Table<Slot, string>
  skills!: Table<Skill, string>
  errors!: Table<ErrorEntry, string>
  documents!: Table<DocumentMeta, string>
  documentFiles!: Table<DocumentFile, string>
  documentPages!: Table<DocumentPage, [string, number]>
  reviews!: Table<Review, string>
  knowledge!: Table<Knowledge, string>
  exercises!: Table<Exercise, string>
  attempts!: Table<Attempt, string>
  signals!: Table<Signal, string>
  spans!: Table<Span, string>
  city!: Table<CityMove, string>
  settings!: Table<Settings, string>

  constructor(name = 'majorant') {
    super(name)
    this.version(1).stores({
      subjects: 'id',
      chapters: 'id, subjectId',
      tasks: 'id, subjectId, chapterId, deadlineId, dueDate',
      deadlines: 'id, subjectId, date, *chapterIds',
      slots: 'id, subjectId, weekday',
      skills: 'id, chapterId',
      errors: 'id, subjectId, chapterId, nextReviewOn',
      documents: 'id, subjectId, chapterId',
      documentFiles: 'id',
      reviews: 'id, targetId, date',
      settings: 'id',
    })
    // Mission 02 : connaissances, exercices et essais. Aucune donnée existante n'est modifiée.
    this.version(2).stores({
      knowledge: 'id, chapterId, documentId',
      exercises: 'id, chapterId, documentId, *skillIds',
      attempts: 'id, chapterId, targetId, date',
    })
    // Bibliothèque : plusieurs chapitres par document, origine, empreinte, texte par page.
    // Les fichiers PDF ne sont ni lus ni réécrits.
    this.version(3)
      .stores({
        documents: 'id, subjectId, *chapterIds',
        documentPages: '[documentId+page], documentId, [documentId+status], version',
      })
      .upgrade((tx) =>
        tx
          .table('documents')
          .toCollection()
          .modify((record, ref) => {
            ref.value = upgradeDocumentToV3(record)
          }),
      )
    // Apprentissage actif : liens compétence → cours et erreur → compétences. Ajouts seuls.
    this.version(4)
      .stores({})
      .upgrade(async (tx) => {
        const [attempts, skills] = await Promise.all([tx.table('attempts').toArray(), tx.table('skills').toArray()])
        await tx.table('skills').toCollection().modify((record, ref) => {
          ref.value = upgradeSkillToV4(record)
        })
        await tx.table('errors').toCollection().modify((record, ref) => {
          ref.value = upgradeErrorToV4(record, attempts, skills)
        })
      })
    // Contenus générés : ce qui vient d'une page se distingue de ce que Claude a écrit. Ajout seul.
    this.version(5)
      .stores({})
      .upgrade(async (tx) => {
        for (const name of ['knowledge', 'exercises']) {
          await tx.table(name).toCollection().modify((record, ref) => {
            ref.value = upgradeSourcedToV5(record)
          })
        }
      })
    // Tâches : `spentMinutes` facultatif. Rien à convertir, aucune donnée touchée.
    this.version(6).stores({})
    // Khôlles : `knowledgeIds` facultatif sur les échéances. Rien à convertir, aucune donnée touchée.
    this.version(7).stores({})
    // Réglages : `about` facultatif, ce que l'étudiant raconte à Jarvis. Contenus : `figures` facultatif, schémas gardés en image. Rien à convertir, aucune donnée touchée.
    this.version(8).stores({})
    // Journal de ce que l'étudiant fait dans Majorant, pour que Jarvis apprenne. Table ajoutée, aucune donnée touchée.
    this.version(9).stores({ signals: 'id, date' })
    // Chapitres : avancement « connu », déclaré par l'étudiant. Rien à convertir, aucune donnée touchée.
    this.version(10).stores({})
    // Liste à faire : `picked` facultatif sur les exercices, `focus` facultatif dans les réglages. Rien à convertir, aucune donnée touchée.
    this.version(11).stores({})
    // Fiches remplies par Claude : `origin` facultatif sur les essais et les erreurs. Rien à convertir, aucune donnée touchée.
    this.version(12).stores({})
    // Chapitres triés : `rank`, `serves`, `example` facultatifs sur les compétences, `serves`, `example`, `final` sur les exercices. Rien à convertir, aucune donnée touchée.
    this.version(13).stores({})
    // Journal de la ville : fondation, achats, coffres ouverts, journées arrêtées. Table ajoutée, aucune donnée touchée.
    this.version(14).stores({ city: 'id' })
    // Réflexes : `cue` facultatif sur les compétences. Rien à convertir, aucune donnée touchée.
    this.version(15).stores({})
    // Temps de travail mesuré : table ajoutée. Ville : champs facultatifs. Aucune donnée touchée.
    this.version(16).stores({ spans: 'id, date' })
  }
}

export const db = new MajorantDatabase()

/** Tables d'entités (hors réglages, fichiers binaires et texte extrait). */
export const entityTables = [
  'subjects',
  'chapters',
  'tasks',
  'deadlines',
  'slots',
  'skills',
  'errors',
  'documents',
  'reviews',
  'knowledge',
  'exercises',
  'attempts',
  'signals',
  'spans',
  'city',
] as const

export type EntityTableName = (typeof entityTables)[number]
