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

/** Texte signé par l'appareil : une signature ne vaut que pour cette requête, à ce moment. */
export const signedText = (method: string, path: string, timestamp: string): string => `${method}\n${path}\n${timestamp}`
