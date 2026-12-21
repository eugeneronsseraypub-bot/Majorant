/**
 * Conversions d'enregistrements d'une version du schéma à la suivante.
 * Partagées par la base (db.ts) et les anciennes sauvegardes (backup-service.ts).
 */
type StoredRecord = Record<string, unknown>

/** Version 3 : `chapterId` devient `chapterIds`. L'origine reste à préciser : on ne la devine pas. */
export function upgradeDocumentToV3({ chapterId, ...rest }: StoredRecord): StoredRecord {
  return { origin: null, sha256: null, chapterIds: typeof chapterId === 'string' ? [chapterId] : [], ...rest }
}

/** Version 4 : une compétence peut désigner le cours dont elle dépend. Aucun lien n'est supposé. */
export const upgradeSkillToV4 = (skill: StoredRecord): StoredRecord => ({ knowledgeIds: [], ...skill })

/**
 * Version 4 : une erreur connaît ses compétences et son niveau. Seule source fiable :
 * l'essai qui l'a créée. Une erreur notée à la main reste à relier.
 */
export function upgradeErrorToV4(error: StoredRecord, attempts: StoredRecord[], skills: StoredRecord[]): StoredRecord {
  const origin = attempts.find((a) => a.errorId === error.id)
  const known = new Set(skills.map((s) => s.id))
  const skillIds = ((origin?.skillIds as unknown[] | undefined) ?? []).filter((id) => known.has(id))
  return { skillIds, stage: origin && origin.stage !== 'theorie' ? origin.stage : null, ...error }
}

/** Version 5 : un contenu généré qui renvoie à une page y a été relevé ; sans page, on ne peut pas le savoir. */
export const upgradeSourcedToV5 = (record: StoredRecord): StoredRecord =>
  record.origin === 'genere' && typeof record.documentId === 'string' ? { transcribed: true, ...record } : record
