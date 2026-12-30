/**
 * Sauvegarde et restauration. Une sauvegarde est un ZIP lisible sans Majorant :
 *   manifest.json   version, date, contenu
 *   data.json       toutes les tables
 *   files/<id>.pdf  les documents (facultatif)
 *
 * Les PDF passent un par un, à l'aller comme au retour, pour ne pas saturer la mémoire
 * d'un téléphone. Le texte extrait des pages n'est pas sauvegardé : il se recalcule.
 *
 * La restauration valide l'intégralité du fichier avant la première écriture, puis
 * change les données dans une seule transaction : elle réussit entièrement ou ne change rien.
 */
import { strFromU8, strToU8 } from 'fflate'
import { z } from 'zod'
import { linkedTables, repairReferences } from '../data/commands'
import { db, entityTables, SCHEMA_VERSION, type EntityTableName } from '../data/db'
import { upgradeDocumentToV3, upgradeErrorToV4, upgradeSkillToV4, upgradeSourcedToV5 } from '../data/migrations'
import { updateSettings } from '../data/repositories'
import { mergeAbout } from '../pedagogy/acquaintance'
import { readDocumentFile } from '../documents/document-service'
import { fingerprint, sameBytes } from '../documents/fingerprint'
import { toISODate } from '../domain/dates'
import {
  attemptSchema,
  chapterSchema,
  cityMoveSchema,
  deadlineSchema,
  documentSchema,
  errorSchema,
  exerciseSchema,
  knowledgeSchema,
  reviewSchema,
  settingsSchema,
  signalSchema,
  spanSchema,
  defaultSettings,
  skillSchema,
  slotSchema,
  subjectSchema,
  taskSchema,
  type DocumentFile,
  type Entity,
} from '../domain/schema'
import { completeDocument, completeTwin, mergeRecord, redirect, sameContent } from './merge'
import { MAX_ZIP_BYTES, openZip, ZipWriter, type ZipEntries } from './zip'

const FORMAT_VERSION = 1

const manifestSchema = z.object({
  app: z.literal('majorant'),
  formatVersion: z.number().int().positive(),
  schemaVersion: z.number().int().positive(),
  exportedAt: z.string(),
  includesDocuments: z.boolean(),
  /** Documents dont le fichier manquait déjà sur l'appareil sauvegardé. */
  missingFiles: z.array(z.string()).default([]),
})

const dataSchema = z.object({
  subjects: z.array(subjectSchema),
  chapters: z.array(chapterSchema),
  tasks: z.array(taskSchema),
  deadlines: z.array(deadlineSchema),
  slots: z.array(slotSchema),
  skills: z.array(skillSchema),
  errors: z.array(errorSchema),
  documents: z.array(documentSchema),
  reviews: z.array(reviewSchema),
  knowledge: z.array(knowledgeSchema),
  exercises: z.array(exerciseSchema),
  attempts: z.array(attemptSchema),
  signals: z.array(signalSchema),
  spans: z.array(spanSchema),
  city: z.array(cityMoveSchema),
  settings: settingsSchema.nullable(),
})

/** Amène les données d'une ancienne sauvegarde au schéma actuel, version par version. */
function upgradeData(data: Record<string, unknown>, from: number): Record<string, unknown> {
  let current = data
  if (from < 2) current = { ...current, knowledge: [], exercises: [], attempts: [] }
  if (from < 3 && Array.isArray(current.documents)) current = { ...current, documents: current.documents.map(upgradeDocumentToV3) }
  const { skills, errors, attempts } = current
  if (from < 4 && Array.isArray(skills) && Array.isArray(errors) && Array.isArray(attempts)) {
    current = { ...current, skills: skills.map(upgradeSkillToV4), errors: errors.map((e) => upgradeErrorToV4(e, attempts, skills)) }
  }
  const { knowledge, exercises } = current
  if (from < 5 && Array.isArray(knowledge) && Array.isArray(exercises)) {
    current = { ...current, knowledge: knowledge.map(upgradeSourcedToV5), exercises: exercises.map(upgradeSourcedToV5) }
  }
  if (from < 9) current = { ...current, signals: [] }
  if (from < 14) current = { ...current, city: [] }
  if (from < 16) current = { ...current, spans: [] }
  return current
}

export interface Backup {
  manifest: z.infer<typeof manifestSchema>
  data: z.infer<typeof dataSchema>
  /** Lecture à la demande : le contenu des PDF ne reste pas en mémoire. */
  files: Map<string, () => Promise<ArrayBuffer>>
}

export type RestoreMode = 'remplacer' | 'fusionner'

export class BackupError extends Error {}

const filePath = (id: string) => `files/${id}.pdf`

/** Documents connus mais dont le PDF n'est pas sur cet appareil. */
export async function documentsWithoutFile(): Promise<{ id: string; name: string }[]> {
  const present = new Set(await db.documentFiles.toCollection().primaryKeys())
  return (await db.documents.toArray()).filter((d) => !present.has(d.id)).map(({ id, name }) => ({ id, name }))
}

export async function createBackup(options: { includeDocuments: boolean; now?: Date }): Promise<File> {
  const now = options.now ?? new Date()
  const data = await db.transaction('r', [...entityTables.map((name) => db.table(name)), db.settings], async () => {
    const tables: Record<string, unknown> = {}
    for (const name of entityTables) tables[name] = name === 'documents' && !options.includeDocuments ? [] : await db.table(name).toArray()
    tables.settings = (await db.settings.get('app')) ?? null
    return tables
  })
  const included = data.documents as { id: string; size: number }[]
  if (included.reduce((sum, d) => sum + d.size, 0) > MAX_ZIP_BYTES) {
    throw new BackupError('La bibliothèque dépasse 4 Go : fais une sauvegarde sans les PDF.')
  }

  const zip = new ZipWriter()
  const missingFiles: string[] = []
  for (const { id } of included) {
    const file = await readDocumentFile(id)
    if (file) zip.add(filePath(id), new Uint8Array(file))
    else missingFiles.push(id)
  }
  const manifest: Backup['manifest'] = {
    app: 'majorant',
    formatVersion: FORMAT_VERSION,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    includesDocuments: options.includeDocuments,
    missingFiles,
  }
  zip.add('data.json', strToU8(JSON.stringify(data)), { compress: true })
  zip.add('manifest.json', strToU8(JSON.stringify(manifest, null, 2)), { compress: true })
  return new File(zip.finish(), `majorant-${toISODate(now)}.zip`, { type: 'application/zip' })
}

export const markBackupDone = (now = new Date()) => updateSettings({ lastBackupAt: now.toISOString() })

export async function readBackup(file: Blob): Promise<Backup> {
  let entries: ZipEntries
  try {
    entries = await openZip(file)
  } catch (cause) {
    throw new BackupError('Ce fichier n’est pas une sauvegarde lisible.', { cause })
  }
  const parse = async <T>(name: string, schema: z.ZodType<T>): Promise<T> => {
    const read = entries.get(name)
    if (!read) throw new BackupError('Ce fichier n’est pas une sauvegarde Majorant.')
    try {
      return schema.parse(JSON.parse(strFromU8(await read())))
    } catch (cause) {
      throw new BackupError('La sauvegarde est endommagée : rien n’a été modifié.', { cause })
    }
  }

  const manifest = await parse('manifest.json', manifestSchema)
  if (manifest.formatVersion > FORMAT_VERSION || manifest.schemaVersion > SCHEMA_VERSION) {
    throw new BackupError('Cette sauvegarde vient d’une version plus récente de Majorant. Mets l’application à jour.')
  }
  const data = await parse(
    'data.json',
    z.record(z.string(), z.unknown()).transform((raw) => upgradeData(raw, manifest.schemaVersion)).pipe(dataSchema),
  )

  const files: Backup['files'] = new Map()
  for (const { id, name, size, sha256 } of data.documents) {
    const read = entries.get(filePath(id))
    if (!read) {
      if (manifest.missingFiles.includes(id)) continue
      throw new BackupError(`Document manquant dans la sauvegarde : « ${name} ».`)
    }
    // Chaque PDF est lu et contrôlé avant toute écriture, puis relâché.
    const bytes = await read().catch(() => null)
    const actual = bytes && sha256 ? await fingerprint(bytes.buffer) : null
    if (!bytes || bytes.length !== size || (actual !== null && actual !== sha256)) {
      throw new BackupError(`« ${name} » est abîmé dans la sauvegarde : rien n’a été modifié.`)
    }
    files.set(id, async () => (await read()).buffer)
  }
  return { manifest, data, files }
}

/**
 * « remplacer » : l'appareil devient identique à la sauvegarde.
 * « fusionner » : on ajoute ce qui manque et, en cas de doublon, on garde la version
 * modifiée le plus récemment. Un élément supprimé d'un seul côté réapparaît. Une matière ou
 * un chapitre de même nom, ou un PDF identique, n'est pas ajouté une seconde fois. Le tri d'un
 * chapitre et les exemples corrigés complètent les compétences déjà là sans rien y remplacer.
 *
 * Une sauvegarde sans documents ne touche jamais aux PDF déjà présents.
 */
export async function restoreBackup(backup: Backup, mode: RestoreMode): Promise<void> {
  const { includesDocuments } = backup.manifest
  const names = entityTables.filter((name) => name !== 'documents' || includesDocuments)
  const alias =
    mode === 'fusionner'
      ? sameContent(backup.data, { subjects: await db.subjects.toArray(), chapters: await db.chapters.toArray(), documents: await db.documents.toArray(), skills: await db.skills.toArray(), exercises: await db.exercises.toArray() })
      : new Map<string, string>()

  // Les nouveaux PDF sont déposés un par un avant le changement : tant qu'aucune fiche ne
  // les désigne, ils sont invisibles. En cas d'échec, ils sont retirés.
  const present = new Set(await db.documentFiles.toCollection().primaryKeys())
  const added: string[] = []
  const changed: DocumentFile[] = []
  try {
    for (const [savedId, read] of backup.files) {
      const id = alias.get(savedId) ?? savedId
      // Même empreinte : le PDF déjà présent est identique.
      if (alias.has(savedId) && present.has(id)) continue
      const data = await read()
      if (!present.has(id)) {
        await db.documentFiles.add({ id, data })
        added.push(id)
      } else if (!sameBytes((await readDocumentFile(id))!, data)) {
        changed.push({ id, data })
      }
    }
    await db.transaction('rw', [...linkedTables, db.documentFiles, db.documentPages, db.settings], async () => {
      for (const name of names) {
        const table = db.table<Entity, string>(name)
        const incoming: Entity[] = backup.data[name as EntityTableName]
        if (mode === 'remplacer') {
          await table.clear()
          await table.bulkAdd(incoming)
        } else {
          const records = incoming.filter((r) => !alias.has(r.id)).map((r) => redirect(r, alias))
          const local = await table.bulkGet(records.map((r) => r.id))
          await table.bulkPut(records.flatMap((r, i) => (local[i] ? mergeRecord(name, local[i], r) : r) ?? []))
          for (const r of incoming.filter((r) => alias.has(r.id))) {
            const twin = await table.get(alias.get(r.id)!)
            const completed = twin && completeTwin(name, twin, r)
            if (completed) await table.put(completed)
          }
        }
      }
      if (includesDocuments) {
        for (const document of backup.data.documents) {
          const twin = alias.has(document.id) ? await db.documents.get(alias.get(document.id)!) : undefined
          if (twin) await db.documents.put(completeDocument(twin, redirect(document, alias), new Date().toISOString()))
        }
      }
      if (includesDocuments && mode === 'remplacer') {
        const kept = backup.data.documents.map((d) => d.id)
        await db.documentFiles.where('id').noneOf(kept).delete()
        await db.documentPages.where('documentId').noneOf(kept).delete()
      }
      await db.documentFiles.bulkPut(changed)
      await db.documentPages.where('documentId').anyOf(changed.map((file) => file.id)).delete()
      if (mode === 'remplacer' && backup.data.settings) {
        const lastBackupAt = (await db.settings.get('app'))?.lastBackupAt ?? null
        await db.settings.put({ ...backup.data.settings, lastBackupAt: lastBackupAt ?? backup.manifest.exportedAt })
      }
      // Fusion : les réglages de l'appareil restent, mais Jarvis retrouve ce que l'étudiant lui avait raconté.
      const savedAbout = backup.data.settings?.about
      if (mode === 'fusionner' && savedAbout) {
        const local = (await db.settings.get('app')) ?? defaultSettings
        await db.settings.put({ ...local, about: mergeAbout(local.about, savedAbout) })
      }
      await repairReferences()
    })
  } catch (cause) {
    await db.documentFiles.bulkDelete(added)
    throw cause
  }
}

export async function deleteAllData(): Promise<void> {
  await db.transaction('rw', db.tables, () => Promise.all(db.tables.map((table) => table.clear())))
}
