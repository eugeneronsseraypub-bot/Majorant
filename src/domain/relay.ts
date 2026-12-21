/**
 * Langage commun entre Majorant et son relais (dossier `relais/`).
 * Le relais valide ce que Claude demande, Majorant le valide à nouveau avant d'écrire.
 */
import { z } from 'zod'
import { priorities, taskKinds } from './schema'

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

/** Action rangée par le relais, dans l'ordre de `seq`, et appliquée une seule fois par appareil. */
export const relayActionSchema = z.object({
  id: z.string().min(1),
  seq: z.number().int().positive(),
  createdAt: z.string(),
  type: z.literal('creer_tache'),
  task: relayTaskSchema,
})

export type RelayTask = z.infer<typeof relayTaskSchema>
export type RelayAction = z.infer<typeof relayActionSchema>

/** Une copie de DS entière. Chaque photo occupe la mémoire de l'iPhone et consomme l'abonnement Claude. */
export const MAX_PHOTOS = 10
/** Longueur d'une photo en base64 : la base du relais refuse les lignes de plus de 2 Mo. */
export const MAX_PHOTO_LENGTH = 1_400_000

export const relayQuestionSchema = z
  .object({
    id: z.uuid(),
    /** Exercice concerné ; vide pour une question libre. */
    subject: z.string().max(4000),
    text: z.string().max(4000),
    photos: z.number().int().min(0).max(MAX_PHOTOS),
  })
  .refine((q) => q.text.trim() !== '' || q.photos > 0)

export const relayAnswerSchema = z.object({ seq: z.number().int().positive(), question: z.string().min(1), text: z.string().min(1), createdAt: z.string() })

export type RelayQuestion = z.infer<typeof relayQuestionSchema>
export type RelayAnswer = z.infer<typeof relayAnswerSchema>

/** Texte signé par l'appareil : une signature ne vaut que pour cette requête, ce contenu et ce moment. */
export const signedText = (method: string, path: string, timestamp: string, bodyHash = ''): string =>
  [method, path, timestamp, ...(bodyHash ? [bodyHash] : [])].join('\n')
