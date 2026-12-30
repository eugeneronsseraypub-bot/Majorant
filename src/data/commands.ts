/**
 * Opérations qui touchent plusieurs tables, toujours en transaction.
 *
 * Règle de suppression : un chapitre et son contenu pédagogique (compétences,
 * connaissances, exercices, essais) disparaissent avec leur parent ; tâches,
 * échéances, erreurs et documents sont conservés et détachés.
 */
import type { Table } from 'dexie'
import type { DocumentMeta, Exercise, Knowledge, NewEntity, Subject, Task } from '../domain/schema'
import { FORGOTTEN_TITLE } from '../pedagogy/work-time'
import { db } from './db'
import { createId } from './id'
import { exercises, subjects as subjectRepository, tasks, updateSettings } from './repositories'

const linkedTables = [
  db.subjects,
  db.chapters,
  db.tasks,
  db.deadlines,
  db.slots,
  db.skills,
  db.errors,
  db.documents,
  db.reviews,
  db.knowledge,
  db.exercises,
  db.attempts,
  db.signals,
  db.spans,
  db.city,
]

/** `spentMinutes` : durée du minuteur, si la tâche a été faite avec lui. */
export async function setTaskDone(task: Task, done: boolean, spentMinutes: number | null = null): Promise<void> {
  await tasks.update(task.id, {
    spentMinutes: done ? spentMinutes : null,
    status: done ? 'termine' : 'a_faire',
    completedAt: done ? new Date().toISOString() : null,
  })
}

/** Travail fait mais oublié : il compte pour le jour dit, sans rien prouver sur une compétence. */
export async function noteForgottenWork({ date, minutes, subjectId }: { date: string; minutes: number; subjectId: string | null }, now = new Date()): Promise<void> {
  // Une heure du soir, ou maintenant si la journée n'est pas finie.
  const evening = new Date(`${date}T21:00:00`)
  await tasks.create({
    title: FORGOTTEN_TITLE, kind: 'autre', status: 'termine', priority: 'normale', estimatedMinutes: minutes, spentMinutes: minutes, dueDate: null, plannedFor: date,
    completedAt: (evening < now ? evening : now).toISOString(), subjectId, chapterId: null, deadlineId: null, notes: '',
  })
}

/** Repousse des tâches à un autre jour, sans toucher à leur date limite. */
export async function planTasks(ids: string[], date: string): Promise<void> {
  await db.transaction('rw', db.tasks, async () => {
    for (const id of ids) await tasks.update(id, { plannedFor: date })
  })
}

/** Met un exercice dans la liste à faire. Il en sort une fois fait, ou retiré ; l'exercice lui-même ne change pas. */
export const pickExercise = ({ id, picked }: Exercise) =>
  exercises.update(id, { picked: { at: new Date().toISOString(), by: 'etudiant', ...(picked?.question && { question: picked.question }) } })
export const unpickExercise = async ({ id, picked }: Exercise) => {
  if (picked) await exercises.update(id, { picked: { ...picked, removed: true } })
}

/** Matière à faire passer en premier aujourd'hui ; null pour suivre l'ordre de l'application. */
export const chooseSubject = (subjectId: string | null, date: string) => updateSettings({ focus: subjectId === null ? null : { date, subjectId } })

export const deleteTask = (id: string) => db.tasks.delete(id)
export const deleteSlot = (id: string) => db.slots.delete(id)
export const deleteError = (id: string) => db.errors.delete(id)
/** Les essais déjà faits restent : ils prouvent ce qui a été réussi ou raté. */
export const deleteExercise = (id: string) => db.exercises.delete(id)

export async function deleteSkill(id: string): Promise<void> {
  await db.transaction('rw', linkedTables, async () => {
    await db.skills.delete(id)
    await repairReferences()
  })
}

export async function deleteKnowledge(id: string): Promise<void> {
  await db.transaction('rw', db.knowledge, db.attempts, db.skills, db.deadlines, async () => {
    await db.knowledge.delete(id)
    await db.attempts.where('targetId').equals(id).delete()
    const updatedAt = new Date().toISOString()
    await db.skills
      .filter((s) => s.knowledgeIds.includes(id))
      .modify((s) => {
        s.knowledgeIds = s.knowledgeIds.filter((other) => other !== id)
        s.updatedAt = updatedAt
      })
    await db.deadlines
      .filter((d) => d.knowledgeIds?.includes(id) ?? false)
      .modify((d) => {
        d.knowledgeIds = d.knowledgeIds?.filter((other) => other !== id)
        d.updatedAt = updatedAt
      })
  })
}

export async function deleteDeadline(id: string): Promise<void> {
  await db.transaction('rw', linkedTables, async () => {
    await db.deadlines.delete(id)
    await repairReferences()
  })
}

export async function deleteChapter(id: string): Promise<void> {
  await db.transaction('rw', linkedTables, async () => {
    await db.chapters.delete(id)
    await repairReferences()
  })
}

export async function deleteSubject(id: string): Promise<void> {
  await db.transaction('rw', linkedTables, async () => {
    await db.subjects.delete(id)
    await repairReferences()
  })
}

export async function deleteDocument(id: string): Promise<void> {
  await db.transaction('rw', db.documents, db.documentFiles, db.documentPages, db.knowledge, db.exercises, async () => {
    await db.documents.delete(id)
    await db.documentFiles.delete(id)
    await db.documentPages.where('documentId').equals(id).delete()
    // Seule une suppression voulue efface ces renvois : après une restauration sans PDF,
    // ils restent en place et redeviennent actifs quand le document revient.
    const detached = { documentId: null, page: null, updatedAt: new Date().toISOString() }
    await db.knowledge.where('documentId').equals(id).modify(detached)
    await db.exercises.where('documentId').equals(id).modify(detached)
  })
}

export type DocumentLinks = Pick<DocumentMeta, 'subjectId' | 'chapterIds' | 'origin'>

/** Ajoute des rattachements sans jamais remplacer un classement déjà choisi. */
export const mergeLinks = (current: DocumentLinks, added: DocumentLinks): DocumentLinks => ({
  subjectId: current.subjectId ?? added.subjectId,
  chapterIds: [...new Set([...current.chapterIds, ...added.chapterIds])],
  origin: current.origin ?? added.origin,
})

/**
 * Réunit deux documents au contenu identique : rattachements et renvois passent sur
 * `keepId`, puis la copie disparaît. Refusé si les empreintes ne prouvent pas l'identité.
 */
export async function mergeDuplicate(keepId: string, copyId: string): Promise<void> {
  await db.transaction('rw', db.documents, db.documentFiles, db.documentPages, db.knowledge, db.exercises, async () => {
    const [kept, copy] = await db.documents.bulkGet([keepId, copyId])
    if (!kept || !copy || keepId === copyId || !kept.sha256 || kept.sha256 !== copy.sha256) {
      throw new Error('Ces documents ne sont pas identiques : rien n’a été modifié.')
    }
    // Si le fichier gardé manque sur cet appareil, celui de la copie prend sa place.
    if ((await db.documentFiles.where('id').equals(keepId).count()) === 0) {
      const file = await db.documentFiles.get(copyId)
      if (file) await db.documentFiles.add({ id: keepId, data: file.data })
    }
    const updatedAt = new Date().toISOString()
    await db.documents.put({ ...kept, ...mergeLinks(kept, copy), updatedAt })
    await db.knowledge.where('documentId').equals(copyId).modify({ documentId: keepId, updatedAt })
    await db.exercises.where('documentId').equals(copyId).modify({ documentId: keepId, updatedAt })
    await db.documents.delete(copyId)
    await db.documentFiles.delete(copyId)
    await db.documentPages.where('documentId').equals(copyId).delete()
  })
}

interface SubjectLink {
  subjectId: string | null
  updatedAt: string
}
interface ChapterLink extends SubjectLink {
  chapterId: string | null
}

/**
 * Rétablit la cohérence des liens après une suppression ou une fusion :
 * supprime les enfants sans parent et détache les autres éléments.
 * À appeler dans une transaction couvrant `linkedTables`.
 */
export async function repairReferences(): Promise<void> {
  const subjectIds = new Set(await db.subjects.toCollection().primaryKeys())
  await db.chapters.filter((c) => !subjectIds.has(c.subjectId)).delete()
  const chapterIds = new Set(await db.chapters.toCollection().primaryKeys())
  for (const table of [db.skills, db.knowledge, db.exercises, db.attempts] as unknown as Table<{ chapterId: string }, string>[]) {
    await table.filter((r) => !chapterIds.has(r.chapterId)).delete()
  }
  const skillIds = new Set(await db.skills.toCollection().primaryKeys())
  const deadlineIds = new Set(await db.deadlines.toCollection().primaryKeys())

  const orphanSubject = (id: string | null) => id !== null && !subjectIds.has(id)
  const orphanChapter = (id: string | null) => id !== null && !chapterIds.has(id)
  // Le détachement compte comme une modification : sans cela, une fusion entre
  // deux appareils pourrait réintroduire l'ancien lien.
  const updatedAt = new Date().toISOString()

  for (const table of [db.tasks, db.errors] as unknown as Table<ChapterLink, string>[]) {
    await table
      .filter((r) => orphanSubject(r.subjectId) || orphanChapter(r.chapterId))
      .modify((r) => {
        if (orphanSubject(r.subjectId)) r.subjectId = null
        if (orphanChapter(r.chapterId)) r.chapterId = null
        r.updatedAt = updatedAt
      })
  }
  for (const table of [db.slots, db.reviews] as unknown as Table<SubjectLink, string>[]) {
    await table
      .filter((r) => orphanSubject(r.subjectId))
      .modify((r) => {
        r.subjectId = null
        r.updatedAt = updatedAt
      })
  }
  for (const table of [db.deadlines, db.documents] as unknown as Table<SubjectLink & { chapterIds: string[] }, string>[]) {
    await table
      .filter((r) => orphanSubject(r.subjectId) || r.chapterIds.some(orphanChapter))
      .modify((r) => {
        if (orphanSubject(r.subjectId)) r.subjectId = null
        r.chapterIds = r.chapterIds.filter((id) => chapterIds.has(id))
        r.updatedAt = updatedAt
      })
  }
  for (const table of [db.exercises, db.errors] as unknown as Table<{ skillIds: string[]; updatedAt: string }, string>[]) {
    await table
      .filter((r) => r.skillIds.some((id) => !skillIds.has(id)))
      .modify((r) => {
        r.skillIds = r.skillIds.filter((id) => skillIds.has(id))
        r.updatedAt = updatedAt
      })
  }
  const knowledgeIds = new Set(await db.knowledge.toCollection().primaryKeys())
  await db.skills
    .filter((s) => s.knowledgeIds.some((id) => !knowledgeIds.has(id)))
    .modify((s) => {
      s.knowledgeIds = s.knowledgeIds.filter((id) => knowledgeIds.has(id))
      s.updatedAt = updatedAt
    })
  await db.deadlines
    .filter((d) => d.knowledgeIds?.some((id) => !knowledgeIds.has(id)) ?? false)
    .modify((d) => {
      d.knowledgeIds = d.knowledgeIds?.filter((id) => knowledgeIds.has(id))
      d.updatedAt = updatedAt
    })
  await db.tasks
    .filter((t) => t.deadlineId !== null && !deadlineIds.has(t.deadlineId))
    .modify((t) => {
      t.deadlineId = null
      t.updatedAt = updatedAt
    })
}

/** Ajoute plusieurs connaissances d'un coup, dans l'ordre saisi. */
export async function addKnowledge(titles: string[], common: Omit<NewEntity<Knowledge>, 'title'>): Promise<void> {
  const start = Date.now()
  await db.knowledge.bulkAdd(
    titles.map((title, i) => {
      // Une milliseconde d'écart : l'affichage suit l'ordre de création.
      const at = new Date(start + i).toISOString()
      return { ...common, title, id: createId(), createdAt: at, updatedAt: at }
    }),
  )
}

/** Matières usuelles de PCSI au premier semestre, à ajuster ensuite librement. */
export const pcsiSubjects: NewEntity<Subject>[] = [
  { name: 'Mathématiques', color: 'bleu', weight: 5, order: 1 },
  { name: 'Physique', color: 'rouge', weight: 5, order: 2 },
  { name: 'Chimie', color: 'vert', weight: 4, order: 3 },
  { name: 'Sciences de l’ingénieur', color: 'ocre', weight: 3, order: 4 },
  { name: 'Informatique', color: 'turquoise', weight: 2, order: 5 },
  { name: 'Français-Philosophie', color: 'violet', weight: 3, order: 6 },
  { name: 'Anglais', color: 'rose', weight: 3, order: 7 },
]

export async function addPcsiSubjects(): Promise<void> {
  await db.transaction('rw', db.subjects, async () => {
    if ((await db.subjects.count()) > 0) return
    for (const subject of pcsiSubjects) await subjectRepository.create(subject)
  })
}

export { createId, linkedTables }
