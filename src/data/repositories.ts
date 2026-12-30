/**
 * Seul point d'écriture simple vers la base. L'interface n'importe jamais Dexie :
 * changer de stockage ou ajouter une synchronisation se fera ici.
 */
import type { Table } from 'dexie'
import { type About, defaultSettings, type Entity, type NewEntity, type Settings, type Workspace } from '../domain/schema'
import { aboutOf } from '../pedagogy/acquaintance'
import { db } from './db'
import { createId } from './id'

export interface Repository<T extends Entity> {
  /** `id` : identifiant déjà connu, pour ce qui peut arriver deux fois. */
  create(input: NewEntity<T>, id?: string): Promise<T>
  update(id: string, patch: Partial<NewEntity<T>>): Promise<void>
}

function createRepository<T extends Entity>(table: Table<T, string>): Repository<T> {
  return {
    async create(input, id = createId()) {
      const now = new Date().toISOString()
      const record = { ...input, id, createdAt: now, updatedAt: now } as unknown as T
      await table.add(record)
      return record
    },
    async update(id, patch) {
      await db.transaction('rw', table, async () => {
        const current = await table.get(id)
        if (!current) throw new Error('Cet élément n’existe plus.')
        await table.put({ ...current, ...patch, updatedAt: new Date().toISOString() })
      })
    },
  }
}

export const subjects = createRepository(db.subjects)
export const chapters = createRepository(db.chapters)
export const tasks = createRepository(db.tasks)
export const deadlines = createRepository(db.deadlines)
export const slots = createRepository(db.slots)
export const skills = createRepository(db.skills)
export const errors = createRepository(db.errors)
export const documents = createRepository(db.documents)
export const reviews = createRepository(db.reviews)
export const knowledge = createRepository(db.knowledge)
export const exercises = createRepository(db.exercises)
export const attempts = createRepository(db.attempts)

export async function updateSettings(patch: Partial<Omit<Settings, 'id'>>): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const current = (await db.settings.get('app')) ?? defaultSettings
    await db.settings.put({ ...current, ...patch })
  })
}

/** Ce que l'étudiant raconte à Jarvis : relu puis récrit d'un bloc, deux réponses rapides ne s'effacent pas. */
export async function tellJarvis(change: (about: About) => About): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const current = (await db.settings.get('app')) ?? defaultSettings
    await db.settings.put({ ...current, about: change(aboutOf({ settings: current })) })
  })
}

/** Lit tout l'espace de travail (sans les fichiers PDF) dans un état cohérent. */
export async function loadWorkspace(): Promise<Workspace> {
  const [subjects, chapters, tasks, deadlines, slots, skills, errors, documents, reviews, knowledge, exercises, attempts, signals, spans, city, settings] = await Promise.all([
    db.subjects.toArray(),
    db.chapters.toArray(),
    db.tasks.toArray(),
    db.deadlines.toArray(),
    db.slots.toArray(),
    db.skills.toArray(),
    db.errors.toArray(),
    db.documents.toArray(),
    db.reviews.toArray(),
    db.knowledge.toArray(),
    db.exercises.toArray(),
    db.attempts.toArray(),
    db.signals.toArray(),
    db.spans.toArray(),
    db.city.toArray(),
    db.settings.get('app'),
  ])
  return {
    subjects: subjects.sort((a, b) => a.order - b.order),
    chapters: chapters.sort((a, b) => a.order - b.order),
    tasks,
    deadlines: deadlines.sort((a, b) => `${a.date}${a.time ?? '99'}`.localeCompare(`${b.date}${b.time ?? '99'}`)),
    slots: slots.sort((a, b) => a.start.localeCompare(b.start)),
    skills: skills.sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    errors: errors.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    documents: documents.sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true })),
    reviews,
    knowledge: knowledge.sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    exercises: exercises.sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    attempts: attempts.sort((a, b) => `${a.date}${a.createdAt}`.localeCompare(`${b.date}${b.createdAt}`)),
    signals: signals.sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    spans,
    city: city.sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    settings: settings ?? defaultSettings,
  }
}
