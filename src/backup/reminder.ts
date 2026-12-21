/** Rappel de sauvegarde : seulement s'il y a du travail récent à perdre. Fonction pure. */
import { daysBetween, toISODate, type ISODate } from '../domain/dates'
import type { Workspace } from '../domain/schema'

const BACKUP_EVERY_DAYS = 7

/** Jours pendant lesquels du travail est resté sans copie, ou null si rien ne presse. */
export function daysWithoutBackup(ws: Workspace, today: ISODate): number | null {
  const { lastBackupAt } = ws.settings
  const unsaved = [ws.attempts, ws.documents, ws.knowledge, ws.exercises, ws.errors]
    .flatMap((items) => items.filter((item) => !item.demo).map((item) => item.createdAt))
    .filter((createdAt) => lastBackupAt === null || createdAt > lastBackupAt)
  if (unsaved.length === 0) return null
  const oldest = unsaved.reduce((first, createdAt) => (createdAt < first ? createdAt : first))
  const days = daysBetween(toISODate(new Date(oldest)), today)
  return days >= BACKUP_EVERY_DAYS ? days : null
}
