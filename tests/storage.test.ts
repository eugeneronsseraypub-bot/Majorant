import Dexie from 'dexie'
import { strToU8, zipSync } from 'fflate'
import { beforeEach, describe, expect, it } from 'vitest'
import { createBackup, deleteAllData, readBackup, restoreBackup } from '../src/backup/backup-service'
import { daysWithoutBackup } from '../src/backup/reminder'
import { addKnowledge, addPcsiSubjects, deleteChapter, deleteDeadline, deleteDocument, deleteExercise, deleteKnowledge, deleteSkill, deleteSubject, pickExercise, setTaskDone } from '../src/data/commands'
import { db, entityTables, MajorantDatabase } from '../src/data/db'
import { clearDemo, loadDemo } from '../src/data/demo'
import { exercises, loadWorkspace, skills, subjects, tasks, updateSettings } from '../src/data/repositories'
import { defaultSettings } from '../src/domain/schema'
import { guessDocumentKind, importDocument, importDocuments } from '../src/documents/document-service'
import { recordExercise, recordRecall, type ExerciseReport } from '../src/pedagogy/practice-service'
import { reviewError, setChapterStatus } from '../src/pedagogy/review-service'
import { attempt, chapter, deadline, errorEntry, exercise, knowledge, skill, slot, subject, task, workspace } from './factories'

const today = '2026-01-05'
const pdf = (name = 'cours.pdf', body = '%PDF-1.7 contenu') => new File([body], name, { type: 'application/pdf' })
const details = { kind: 'cours' as const, subjectId: null, chapterIds: [], origin: null }
const onePage = async () => 1
const importPdf = async (...args: Parameters<typeof importDocument>) => (await importDocument(...args)).document

beforeEach(deleteAllData)

describe('dépôts', () => {
  it('crée, modifie et horodate', async () => {
    const created = await subjects.create({ name: 'Maths', color: 'bleu', weight: 5, order: 1 })
    await subjects.update(created.id, { name: 'Mathématiques' })
    const stored = await db.subjects.get(created.id)
    expect(stored).toMatchObject({ name: 'Mathématiques', weight: 5, createdAt: created.createdAt })
    await expect(subjects.update('inconnu', {})).rejects.toThrow('n’existe plus')
  })
  it('persiste après fermeture et réouverture de la base', async () => {
    await addPcsiSubjects()
    db.close()
    await db.open()
    expect((await loadWorkspace()).subjects).toHaveLength(7)
  })
  it('n’ajoute les matières de PCSI qu’à un espace vide', async () => {
    await addPcsiSubjects()
    await addPcsiSubjects()
    expect(await db.subjects.count()).toBe(7)
  })
  it('termine puis rouvre une tâche', async () => {
    const t = task()
    await db.tasks.add(t)
    await setTaskDone(t, true)
    expect((await db.tasks.get(t.id))?.completedAt).not.toBeNull()
    await setTaskDone(t, false)
    expect(await db.tasks.get(t.id)).toMatchObject({ status: 'a_faire', completedAt: null })
  })
})

describe('suppressions', () => {
  it('supprime chapitres et compétences, détache tout le reste', async () => {
    const s = subject()
    const other = subject()
    const c = chapter({ subjectId: s.id })
    const kept = chapter({ subjectId: other.id })
    await db.subjects.bulkAdd([s, other])
    await db.chapters.bulkAdd([c, kept])
    await db.skills.bulkAdd([skill({ chapterId: c.id }), skill({ chapterId: kept.id })])
    await db.tasks.add(task({ subjectId: s.id, chapterId: c.id }))
    await db.errors.add(errorEntry({ subjectId: s.id, chapterId: c.id }))
    await db.slots.add(slot({ subjectId: s.id }))
    await db.deadlines.add(deadline({ subjectId: s.id, chapterIds: [c.id, kept.id] }))

    await deleteSubject(s.id)

    const ws = await loadWorkspace()
    expect(ws.chapters.map((x) => x.id)).toEqual([kept.id])
    expect(ws.skills.map((x) => x.chapterId)).toEqual([kept.id])
    expect(ws.tasks[0]).toMatchObject({ subjectId: null, chapterId: null })
    expect(ws.errors[0]).toMatchObject({ subjectId: null, chapterId: null })
    expect(ws.slots[0]).toMatchObject({ subjectId: null })
    expect(ws.deadlines[0]).toMatchObject({ subjectId: null, chapterIds: [kept.id] })
  })
  it('garde la matière d’une tâche quand son chapitre disparaît', async () => {
    const s = subject()
    const c = chapter({ subjectId: s.id })
    await db.subjects.add(s)
    await db.chapters.add(c)
    await db.tasks.add(task({ subjectId: s.id, chapterId: c.id }))
    await deleteChapter(c.id)
    expect((await loadWorkspace()).tasks[0]).toMatchObject({ subjectId: s.id, chapterId: null })
  })
  it('emporte connaissances, exercices et essais avec leur chapitre', async () => {
    const s = subject()
    const gone = chapter({ subjectId: s.id })
    const kept = chapter({ subjectId: s.id })
    const lost = skill({ chapterId: gone.id })
    const alive = skill({ chapterId: kept.id })
    await db.subjects.add(s)
    await db.chapters.bulkAdd([gone, kept])
    await db.skills.bulkAdd([lost, alive])
    await db.knowledge.bulkAdd([knowledge({ chapterId: gone.id }), knowledge({ chapterId: kept.id })])
    await db.exercises.bulkAdd([exercise({ chapterId: gone.id }), exercise({ chapterId: kept.id, skillIds: [lost.id, alive.id] })])
    await db.attempts.bulkAdd([attempt({ chapterId: gone.id }), attempt({ chapterId: kept.id })])
    await deleteChapter(gone.id)
    const ws = await loadWorkspace()
    expect([ws.knowledge, ws.exercises, ws.attempts].map((list) => list.map((r) => r.chapterId))).toEqual([[kept.id], [kept.id], [kept.id]])
    expect(ws.exercises[0]!.skillIds).toEqual([alive.id])
  })
  it('garde les résultats d’un exercice supprimé, pas ceux d’une connaissance', async () => {
    await db.exercises.add(exercise({ id: 'e' }))
    await db.knowledge.add(knowledge({ id: 'd' }))
    await db.attempts.bulkAdd([attempt({ targetId: 'e' }), attempt({ targetId: 'd', targetType: 'connaissance' })])
    await deleteExercise('e')
    await deleteKnowledge('d')
    expect((await db.attempts.toArray()).map((a) => a.targetId)).toEqual(['e'])
  })
  it('retire un point de cours supprimé des compétences, et une compétence supprimée des erreurs', async () => {
    await db.subjects.add(subject({ id: 's' }))
    await db.chapters.add(chapter({ id: 'c', subjectId: 's' }))
    await db.knowledge.bulkAdd([knowledge({ id: 'd' }), knowledge({ id: 'd2' })])
    await db.skills.bulkAdd([skill({ id: 'k', knowledgeIds: ['d', 'd2'] }), skill({ id: 'k2' })])
    await db.errors.add(errorEntry({ id: 'e', chapterId: 'c', skillIds: ['k', 'k2'] }))
    await deleteKnowledge('d')
    expect((await db.skills.get('k'))!.knowledgeIds).toEqual(['d2'])
    await deleteSkill('k')
    expect(await db.errors.get('e')).toMatchObject({ chapterId: 'c', skillIds: ['k2'] })
  })
  it('retire une compétence supprimée des exercices et un PDF supprimé des renvois', async () => {
    const c = chapter({ subjectId: 's' })
    await db.subjects.add(subject({ id: 's' }))
    await db.chapters.add(c)
    await db.skills.add(skill({ id: 'k', chapterId: c.id }))
    const meta = await importPdf(pdf(), details, onePage)
    await db.exercises.add(exercise({ chapterId: c.id, documentId: meta.id, page: 3 }))
    await deleteSkill('k')
    await deleteDocument(meta.id)
    expect((await loadWorkspace()).exercises[0]).toMatchObject({ skillIds: [], documentId: null, page: null })
  })
  it('détache les tâches d’une échéance supprimée', async () => {
    const d = deadline()
    await db.deadlines.add(d)
    await db.tasks.add(task({ deadlineId: d.id }))
    await deleteDeadline(d.id)
    expect((await loadWorkspace()).tasks[0]!.deadlineId).toBeNull()
  })
})

describe('données de démonstration', () => {
  it('sont toutes marquées et s’effacent entièrement', async () => {
    await loadDemo(today)
    for (const name of entityTables) expect((await db.table(name).toArray()).every((r) => r.demo === true)).toBe(true)
    await clearDemo()
    for (const name of entityTables) expect(await db.table(name).count()).toBe(0)
  })
  it('préservent le travail réel ajouté par-dessus', async () => {
    await loadDemo(today)
    const ws = await loadWorkspace()
    const parent = ws.chapters[0]!
    await skills.create({ chapterId: parent.id, label: 'Réelle', level: 1, assessedAt: null, knowledgeIds: [] })
    await tasks.create({ ...task({ title: 'Réelle', subjectId: ws.subjects[6]!.id }) })
    await clearDemo()
    const after = await loadWorkspace()
    expect(after.skills.map((s) => s.label)).toEqual(['Réelle'])
    expect(after.chapters.map((c) => c.id)).toEqual([parent.id])
    expect(after.subjects.map((s) => s.id)).toEqual([parent.subjectId])
    expect(after.tasks.map((t) => [t.title, t.subjectId])).toEqual([['Réelle', null]])
  })
  it('gardent aussi le chapitre d’un exercice réel', async () => {
    await loadDemo(today)
    const parent = (await loadWorkspace()).chapters[1]!
    await exercises.create({ ...exercise({ title: 'Réel', chapterId: parent.id, skillIds: [] }) })
    await clearDemo()
    const after = await loadWorkspace()
    expect(after.chapters.map((c) => c.id)).toEqual([parent.id])
    expect(after.exercises.map((e) => e.title)).toEqual(['Réel'])
    expect(after.attempts).toEqual([])
  })
})

describe('révisions', () => {
  it('démarrent quand un chapitre est terminé, sans écraser une date existante', async () => {
    const c = chapter({ status: 'en_cours' })
    await db.chapters.add(c)
    await setChapterStatus(c, 'termine', today)
    expect(await db.chapters.get(c.id)).toMatchObject({ status: 'termine', nextReviewOn: '2026-01-06' })
    const again = { ...(await db.chapters.get(c.id))!, nextReviewOn: '2026-02-01' }
    await setChapterStatus(again, 'termine', today)
    expect((await db.chapters.get(c.id))!.nextReviewOn).toBe('2026-01-06')
  })
  it('clôturent une erreur au dernier palier et gardent l’historique', async () => {
    const e = errorEntry({ reviewStage: 2, nextReviewOn: today })
    await db.errors.add(e)
    await reviewError(e, 'acquis', today)
    expect((await db.errors.get(e.id))!.nextReviewOn).toBeNull()
    expect(await db.reviews.toArray()).toMatchObject([{ targetId: e.id, outcome: 'acquis', date: today }])
  })
})

describe('essais', () => {
  const report: ExerciseReport = { result: 'reussi', autonomy: 'seul', writing: null, minutes: 12, cause: null, mistake: '', correction: '' }
  const c = chapter({ id: 'c', subjectId: 's' })
  const e = exercise({ id: 'e', targetMinutes: 15 })

  it('recopient ce qu’il faut pour rester valables sans l’exercice', async () => {
    await recordExercise(e, c, report, today)
    expect(await db.attempts.toArray()).toMatchObject([{ targetId: 'e', label: 'Exercice', skillIds: ['k'], stage: 'application', targetMinutes: 15, minutes: 12, date: today }])
    expect(await db.errors.count()).toBe(0)
  })
  it('exigent une cause et une description après une erreur, puis alimentent le carnet', async () => {
    const failed = { ...report, result: 'echec' as const }
    await expect(recordExercise(e, c, { ...report, result: null }, today)).rejects.toThrow('résultat')
    await expect(recordExercise(e, c, failed, today)).rejects.toThrow('cause')
    await expect(recordExercise(e, c, { ...failed, cause: 'calcul' }, today)).rejects.toThrow('Décris')
    await expect(recordExercise(e, c, { ...report, writing: 'insuffisante' }, today)).rejects.toThrow('cause')
    expect(await db.attempts.count()).toBe(0)
    const saved = await recordExercise(e, c, { ...failed, cause: 'calcul', mistake: 'Signe perdu' }, today)
    expect(await db.errors.toArray()).toMatchObject([{ id: saved.errorId, category: 'calcul', description: 'Signe perdu', chapterId: 'c', subjectId: 's', source: 'Exercice', nextReviewOn: '2026-01-06' }])
  })
  it('enregistrent une restitution', async () => {
    await recordRecall(knowledge({ id: 'd' }), 'partiel', today)
    expect(await db.attempts.toArray()).toMatchObject([{ targetType: 'connaissance', targetId: 'd', stage: 'theorie', result: 'partiel' }])
  })
  it('gardent l’ordre de saisie de plusieurs connaissances', async () => {
    const titles = Array.from({ length: 12 }, (_, i) => `Définition ${i}`)
    const { title: _title, id: _id, createdAt: _c, updatedAt: _u, ...common } = knowledge()
    await addKnowledge(titles, common)
    expect((await loadWorkspace()).knowledge.map((k) => k.title)).toEqual(titles)
  })
})

describe('passage à la version 2', () => {
  it('ouvre une base de la version 1 sans rien perdre', async () => {
    const name = 'majorant-v1'
    const old = new Dexie(name)
    old.version(1).stores({
      subjects: 'id', chapters: 'id, subjectId', tasks: 'id, subjectId, chapterId, deadlineId, dueDate', deadlines: 'id, subjectId, date, *chapterIds',
      slots: 'id, subjectId, weekday', skills: 'id, chapterId', errors: 'id, subjectId, chapterId, nextReviewOn', documents: 'id, subjectId, chapterId',
      documentFiles: 'id', reviews: 'id, targetId, date', settings: 'id',
    })
    const s = skill({ level: 3 })
    await old.table('skills').add(s)
    await old.table('documentFiles').add({ id: 'pdf', data: new Uint8Array([1, 2, 3]).buffer })
    old.close()

    const upgraded = new MajorantDatabase(name)
    expect(await upgraded.skills.toArray()).toEqual([s])
    expect((await upgraded.documentFiles.get('pdf'))!.data.byteLength).toBe(3)
    expect(await upgraded.attempts.count()).toBe(0)
    await upgraded.knowledge.add(knowledge())
    upgraded.close()
    await Dexie.delete(name)
  })
})

describe('passage à la version 3', () => {
  const at = '2026-01-01T00:00:00.000Z'
  const before = (v: object) => ({ id: 'd', createdAt: at, updatedAt: at, name: 'Poly', kind: 'corrige', subjectId: 's', chapterId: 'c', size: 3, pageCount: 12, lastPage: 5, ...v })
  const after = (v: object) => {
    const { chapterId: _, ...rest } = before({})
    return { ...rest, chapterIds: ['c'], origin: null, sha256: null, ...v }
  }

  it('garde documents, fichiers et classement, et permet plusieurs chapitres', async () => {
    const name = 'majorant-v2'
    const old = new Dexie(name)
    old.version(2).stores({
      subjects: 'id', chapters: 'id, subjectId', tasks: 'id, subjectId, chapterId, deadlineId, dueDate', deadlines: 'id, subjectId, date, *chapterIds',
      slots: 'id, subjectId, weekday', skills: 'id, chapterId', errors: 'id, subjectId, chapterId, nextReviewOn', documents: 'id, subjectId, chapterId',
      documentFiles: 'id', reviews: 'id, targetId, date', settings: 'id',
      knowledge: 'id, chapterId, documentId', exercises: 'id, chapterId, documentId, *skillIds', attempts: 'id, chapterId, targetId, date',
    })
    const [s, c, k, a] = [subject({ id: 's' }), chapter({ id: 'c' }), knowledge({ documentId: 'd', page: 4 }), attempt()]
    await old.table('subjects').add(s)
    await old.table('chapters').add(c)
    await old.table('knowledge').add(k)
    await old.table('attempts').add(a)
    await old.table('documents').bulkAdd([before({}), before({ id: 'e', chapterId: null, demo: true })])
    await old.table('documentFiles').add({ id: 'd', data: new Uint8Array([37, 0, 255]).buffer })
    old.close()

    const upgraded = new MajorantDatabase(name)
    expect(await upgraded.documents.toArray()).toEqual([after({}), after({ id: 'e', chapterIds: [], demo: true })])
    expect(new Uint8Array((await upgraded.documentFiles.get('d'))!.data)).toEqual(new Uint8Array([37, 0, 255]))
    expect([await upgraded.subjects.toArray(), await upgraded.chapters.toArray(), await upgraded.knowledge.toArray(), await upgraded.attempts.toArray()]).toEqual([[s], [c], [k], [a]])
    expect(await upgraded.documents.where('chapterIds').equals('c').primaryKeys()).toEqual(['d'])
    expect(await upgraded.documentPages.count()).toBe(0)
    upgraded.close()
    await Dexie.delete(name)
  })
  it('restaure une sauvegarde de la version 2, PDF compris', async () => {
    const data = {
      subjects: [subject({ id: 's' })], chapters: [chapter({ id: 'c' })], tasks: [], deadlines: [], slots: [], skills: [], errors: [], documents: [before({})],
      reviews: [], knowledge: [], exercises: [], attempts: [], settings: null,
    }
    const manifest = { app: 'majorant', formatVersion: 1, schemaVersion: 2, exportedAt: at, includesDocuments: true }
    // Écrite par l'ancienne version : ZIP en un bloc, entrées dans un autre ordre.
    const file = new Blob([zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), 'data.json': strToU8(JSON.stringify(data)), 'files/d.pdf': [new Uint8Array([37, 0, 255]), { level: 0 }] }) as Uint8Array<ArrayBuffer>])
    await restoreBackup(await readBackup(file), 'remplacer')
    expect(await db.documents.toArray()).toEqual([after({})])
    expect(new Uint8Array((await db.documentFiles.get('d'))!.data)).toEqual(new Uint8Array([37, 0, 255]))
  })
})

describe('passage à la version 4', () => {
  const strip = ({ knowledgeIds: _, ...s }: ReturnType<typeof skill>) => s
  const stripError = ({ skillIds: _, stage: __, ...e }: ReturnType<typeof errorEntry>) => e
  const s = skill({ id: 'k', chapterId: 'c', level: 2 })
  const linked = errorEntry({ id: 'e1', chapterId: 'c', nextReviewOn: today })
  const manual = errorEntry({ id: 'e2', correction: 'Notée à la main' })
  const failed = attempt({ result: 'echec', cause: 'calcul', errorId: 'e1', stage: 'intermediaire', skillIds: ['k', 'disparue'] })
  const expected = [{ ...linked, skillIds: ['k'], stage: 'intermediaire' }, manual]

  it('relie les erreurs à la compétence de l’essai qui les a créées, sans rien inventer', async () => {
    const name = 'majorant-v3'
    const old = new Dexie(name)
    old.version(3).stores({
      subjects: 'id', chapters: 'id, subjectId', tasks: 'id, subjectId, chapterId, deadlineId, dueDate', deadlines: 'id, subjectId, date, *chapterIds',
      slots: 'id, subjectId, weekday', skills: 'id, chapterId', errors: 'id, subjectId, chapterId, nextReviewOn', documents: 'id, subjectId, *chapterIds',
      documentFiles: 'id', documentPages: '[documentId+page], documentId, [documentId+status], version', reviews: 'id, targetId, date', settings: 'id',
      knowledge: 'id, chapterId, documentId', exercises: 'id, chapterId, documentId, *skillIds', attempts: 'id, chapterId, targetId, date',
    })
    const meta = { ...subject({ id: 'd' }), name: 'Poly' }
    await old.table('skills').add(strip(s))
    await old.table('errors').bulkAdd([stripError(linked), stripError(manual)])
    await old.table('attempts').add(failed)
    await old.table('documents').add(meta)
    await old.table('documentFiles').add({ id: 'd', data: new Uint8Array([37, 0, 255]).buffer })
    await old.table('documentPages').add({ documentId: 'd', page: 1, status: 'texte', text: 'Suites', version: 1 })
    old.close()

    const upgraded = new MajorantDatabase(name)
    expect(await upgraded.skills.toArray()).toEqual([s])
    expect(await upgraded.errors.toArray()).toEqual(expected)
    expect([await upgraded.attempts.toArray(), await upgraded.documents.toArray()]).toEqual([[failed], [meta]])
    expect(new Uint8Array((await upgraded.documentFiles.get('d'))!.data)).toEqual(new Uint8Array([37, 0, 255]))
    expect(await upgraded.documentPages.count()).toBe(1)
    upgraded.close()
    await Dexie.delete(name)
  })
  it('restaure une sauvegarde de la version 3', async () => {
    const data = {
      subjects: [subject({ id: 's' })], chapters: [chapter({ id: 'c' })], tasks: [], deadlines: [], slots: [], skills: [strip(s)], errors: [stripError(linked), stripError(manual)],
      documents: [], reviews: [], knowledge: [], exercises: [], attempts: [failed], settings: null,
    }
    const manifest = { app: 'majorant', formatVersion: 1, schemaVersion: 3, exportedAt: '2026-01-01T00:00:00.000Z', includesDocuments: true }
    const file = new Blob([zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), 'data.json': strToU8(JSON.stringify(data)) }) as Uint8Array<ArrayBuffer>])
    await restoreBackup(await readBackup(file), 'remplacer')
    expect(await db.skills.toArray()).toEqual([s])
    expect(await db.errors.toArray()).toEqual(expected)
  })
})

describe('passage à la version 5', () => {
  const records = [
    knowledge({ id: 'releve', origin: 'genere', documentId: 'd', page: 2 }),
    knowledge({ id: 'ecrit', origin: 'genere' }),
    knowledge({ id: 'perso', origin: 'personnel', documentId: 'd', page: 1 }),
  ]
  const expected = [records[1], records[2], { ...records[0], transcribed: true }]
  it('sépare ce qui vient d’une page de ce que Claude a écrit', async () => {
    const name = 'majorant-v4'
    const old = new Dexie(name)
    old.version(4).stores({
      subjects: 'id', chapters: 'id, subjectId', tasks: 'id, subjectId, chapterId, deadlineId, dueDate', deadlines: 'id, subjectId, date, *chapterIds',
      slots: 'id, subjectId, weekday', skills: 'id, chapterId', errors: 'id, subjectId, chapterId, nextReviewOn', documents: 'id, subjectId, *chapterIds',
      documentFiles: 'id', documentPages: '[documentId+page], documentId, [documentId+status], version', reviews: 'id, targetId, date', settings: 'id',
      knowledge: 'id, chapterId, documentId', exercises: 'id, chapterId, documentId, *skillIds', attempts: 'id, chapterId, targetId, date',
    })
    const done = attempt()
    await old.table('knowledge').bulkAdd(records)
    await old.table('attempts').add(done)
    old.close()
    const upgraded = new MajorantDatabase(name)
    expect(await upgraded.knowledge.toArray()).toEqual(expected)
    expect(await upgraded.attempts.toArray()).toEqual([done])
    upgraded.close()
    await Dexie.delete(name)
  })
  it('restaure une sauvegarde de la version 4', async () => {
    const empty = { subjects: [], tasks: [], deadlines: [], slots: [], skills: [], errors: [], documents: [], reviews: [], exercises: [], attempts: [], settings: null }
    const manifest = { app: 'majorant', formatVersion: 1, schemaVersion: 4, exportedAt: '2026-01-01T00:00:00.000Z', includesDocuments: false }
    const data = { ...empty, chapters: [chapter({ id: 'c' })], knowledge: records.map((k) => ({ ...k, documentId: k.documentId })) }
    const file = new Blob([zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), 'data.json': strToU8(JSON.stringify(data)) }) as Uint8Array<ArrayBuffer>])
    expect((await readBackup(file)).data.knowledge.map((k) => [k.id, k.transcribed])).toEqual([['releve', true], ['ecrit', undefined], ['perso', undefined]])
  })
})

describe('rappel de sauvegarde', () => {
  const on = (day: string) => `${day}T10:00:00.000Z`
  const saved = (lastBackupAt: string | null) => ({ ...defaultSettings, lastBackupAt })
  it('attend une semaine de travail sans copie', () => {
    const attempts = [attempt({ createdAt: on('2026-01-10') })]
    expect(daysWithoutBackup(workspace({ attempts }), '2026-01-16')).toBeNull()
    expect(daysWithoutBackup(workspace({ attempts }), '2026-01-17')).toBe(7)
    expect(daysWithoutBackup(workspace({ attempts, settings: saved(on('2026-01-11')) }), '2026-02-20')).toBeNull()
    expect(daysWithoutBackup(workspace({ attempts: [...attempts, attempt({ createdAt: on('2026-01-12') })], settings: saved(on('2026-01-11')) }), '2026-01-20')).toBe(8)
  })
  it('ignore un espace vide et la démonstration', () => {
    expect(daysWithoutBackup(workspace(), '2026-01-30')).toBeNull()
    expect(daysWithoutBackup(workspace({ attempts: [attempt({ demo: true })] }), '2026-01-30')).toBeNull()
  })
})

describe('documents', () => {
  it('devine le type d’après le nom', () => {
    const names = ['Cours ch3 suites.pdf', 'TD4.pdf', 'TD 4 corrigé.pdf', 'DS_2.pdf', 'Khôlle 5.pdf', 'Fiche.pdf', 'Chapitre 2.pdf']
    expect(['01_DM1.pdf', 'Correction DM 2.pdf', 'corrigé colle.pdf', 'Corrigé.pdf', '03_ondes_cours.pdf', '07_prg_colle.pdf'].map(guessDocumentKind)).toEqual(['dm', 'corrige_dm', 'corrige_colle', 'corrige', 'cours', 'colle'])
    expect(names.map(guessDocumentKind)).toEqual(['cours', 'td', 'corrige_td', 'ds', 'colle', 'autre', 'cours'])
  })
  it('en importe plusieurs et signale ceux qui échouent sans bloquer les autres', async () => {
    const remaining: number[] = []
    const { failures } = await importDocuments(
      [{ file: pdf('faux.pdf', 'bonjour'), kind: 'td' }, { file: pdf('autre.pdf', 'non'), kind: 'cours' }],
      { subjectId: null, chapterIds: ['c'], origin: null },
      (left) => remaining.push(left.length),
    )
    expect(failures).toHaveLength(2)
    expect(remaining).toEqual([1, 0])
  })
  it('sépare les métadonnées du contenu', async () => {
    const meta = await importPdf(pdf('Chapitre 1.PDF'), details, async () => 12)
    expect(meta).toMatchObject({ name: 'Chapitre 1', pageCount: 12, lastPage: 1 })
    expect((await db.documentFiles.get(meta.id))!.data.byteLength).toBe(meta.size)
  })
  it('refuse un faux PDF ou un PDF illisible sans rien enregistrer', async () => {
    await expect(importDocument(pdf('faux.pdf', 'bonjour'), details, onePage)).rejects.toThrow('n’est pas un PDF')
    await expect(importDocument(pdf(), details, () => Promise.reject(new Error('x')))).rejects.toThrow('illisible')
    expect(await db.documents.count()).toBe(0)
    expect(await db.documentFiles.count()).toBe(0)
  })
})

describe('sauvegarde', () => {
  const snapshot = async () => Object.fromEntries(await Promise.all(entityTables.map(async (n) => [n, await db.table(n).toArray()])))

  it('restaure à l’identique, PDF et réglages compris', async () => {
    await loadDemo(today)
    const [listed] = await db.exercises.toArray()
    await pickExercise(listed!)
    await updateSettings({ weekdayMinutes: 240, focus: { date: today, subjectId: (await db.subjects.toArray())[0]!.id } })
    const meta = await importPdf(pdf(), details, onePage)
    const before = await snapshot()
    const file = await createBackup({ includeDocuments: true })
    await deleteAllData()

    await restoreBackup(await readBackup(file), 'remplacer')

    expect(await snapshot()).toEqual(before)
    expect(new TextDecoder().decode((await db.documentFiles.get(meta.id))!.data)).toBe('%PDF-1.7 contenu')
    expect((await loadWorkspace()).settings).toMatchObject({ weekdayMinutes: 240, focus: { date: today } })
    expect((await db.exercises.get(listed!.id))!.picked).toMatchObject({ by: 'etudiant' })
  })
  it('sans documents, ne touche pas aux PDF présents', async () => {
    const meta = await importPdf(pdf(), details, onePage)
    const file = await createBackup({ includeDocuments: false })
    const backup = await readBackup(file)
    expect(backup.data.documents).toEqual([])
    await restoreBackup(backup, 'remplacer')
    expect(await db.documents.get(meta.id)).toBeDefined()
    expect(await db.documentFiles.get(meta.id)).toBeDefined()
  })
  it('restaure une sauvegarde de la version 1', async () => {
    const s = subject()
    const c = chapter({ subjectId: s.id })
    const data = { subjects: [s], chapters: [c], tasks: [], deadlines: [], slots: [], skills: [skill({ chapterId: c.id, level: 3 })], errors: [], documents: [], reviews: [], settings: null }
    const manifest = { app: 'majorant', formatVersion: 1, schemaVersion: 1, exportedAt: '2026-01-01T00:00:00.000Z', includesDocuments: true }
    const file = new Blob([zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), 'data.json': strToU8(JSON.stringify(data)) }) as Uint8Array<ArrayBuffer>])
    await restoreBackup(await readBackup(file), 'remplacer')
    const ws = await loadWorkspace()
    expect(ws.skills[0]).toMatchObject({ level: 3 })
    expect([ws.subjects.length, ws.chapters.length, ws.attempts.length]).toEqual([1, 1, 0])
  })
  it('fusionne en gardant la version la plus récente', async () => {
    const old = '2026-01-01T00:00:00.000Z'
    const recent = '2026-01-02T00:00:00.000Z'
    await db.tasks.bulkAdd([task({ id: 'a', title: 'distante', updatedAt: recent }), task({ id: 'b', title: 'distante', updatedAt: old }), task({ id: 'c' })])
    const file = await createBackup({ includeDocuments: true })
    await db.tasks.clear()
    await db.tasks.bulkAdd([task({ id: 'a', title: 'locale', updatedAt: old }), task({ id: 'b', title: 'locale', updatedAt: recent }), task({ id: 'd' })])

    await restoreBackup(await readBackup(file), 'fusionner')

    const merged = new Map((await db.tasks.toArray()).map((t) => [t.id, t.title]))
    expect([...merged.keys()].sort()).toEqual(['a', 'b', 'c', 'd'])
    expect([merged.get('a'), merged.get('b')]).toEqual(['distante', 'locale'])
  })
  it('trie aussi un chapitre analysé sur l’appareil, dont les compétences ont d’autres identifiants', async () => {
    const at = (day: string) => `2026-01-${day}T00:00:00.000Z`
    const example = { statement: 'Énoncé', solution: 'Corrigé' }
    // Fichier préparé ailleurs, plus récent : mêmes intitulés, tri, réflexe, et un exercice neuf.
    await db.subjects.add(subject({ id: 's-zip', name: 'Mathématiques' }))
    await db.chapters.add(chapter({ id: 'c-zip', subjectId: 's-zip', title: 'Continuité' }))
    await db.skills.bulkAdd([
      skill({ id: 'k-zip', chapterId: 'c-zip', label: 'Prolonger une fonction', rank: 'essentiel', serves: 'Tombe en DS', cue: 'Calcule la limite', example, updatedAt: at('09') }),
      skill({ id: 'l-zip', chapterId: 'c-zip', label: 'Lever une forme indéterminée', rank: 'utile', cue: 'Factorise', updatedAt: at('09') }),
    ])
    await db.exercises.bulkAdd([
      exercise({ id: 'neuf', chapterId: 'c-zip', title: 'Neuf', skillIds: ['k-zip', 'l-zip'] }),
      exercise({ id: 'td-zip', chapterId: 'c-zip', title: 'TD, exercice 3', transcribed: true, serves: 'Fin du TD', statement: 'Autre recopie', skillIds: ['k-zip'] }),
    ])
    const file = await createBackup({ includeDocuments: false })
    await deleteAllData()

    const mine = skill({ id: 'k', chapterId: 'c', label: 'Prolonger  une fonction', level: 2, assessedAt: at('02'), updatedAt: at('02') })
    const chosen = skill({ id: 'l', chapterId: 'c', label: 'Lever une forme indéterminée', rank: 'bonus', updatedAt: at('02') })
    const td = exercise({ id: 'td', chapterId: 'c', title: 'TD, exercice 3', transcribed: true, statement: 'Ma recopie', skillIds: ['k'] })
    await db.subjects.add(subject({ id: 's', name: 'Mathématiques' }))
    await db.chapters.add(chapter({ id: 'c', subjectId: 's', title: 'Continuité' }))
    await db.skills.bulkAdd([mine, chosen])
    await db.exercises.add(td)
    for (let i = 0; i < 2; i++) {
      await restoreBackup(await readBackup(file), 'fusionner')
      const ws = await loadWorkspace()
      expect(ws.skills).toHaveLength(2)
      // Le nom, le niveau et la date de l'appareil restent ; un rang déjà choisi aussi.
      expect(ws.skills.find((x) => x.id === 'k')).toEqual({ ...mine, rank: 'essentiel', serves: 'Tombe en DS', cue: 'Calcule la limite', example })
      expect(ws.skills.find((x) => x.id === 'l')).toEqual({ ...chosen, cue: 'Factorise' })
      expect(ws.exercises.find((x) => x.id === 'td')).toEqual({ ...td, serves: 'Fin du TD' })
      expect(ws.exercises.find((x) => x.id === 'neuf')).toMatchObject({ chapterId: 'c', skillIds: ['k', 'l'] })
      expect(ws.exercises).toHaveLength(2)
    }
  })
  it('refuse un fichier étranger, abîmé ou trop récent sans rien modifier', async () => {
    await addPcsiSubjects()
    const manifest = { app: 'majorant', formatVersion: 1, schemaVersion: 1, exportedAt: 'x', includesDocuments: false }
    const archive = (m: object, data: string) => new Blob([zipSync({ 'manifest.json': strToU8(JSON.stringify(m)), 'data.json': strToU8(data) }) as Uint8Array<ArrayBuffer>])
    await expect(readBackup(new Blob(['bonjour']))).rejects.toThrow('pas une sauvegarde lisible')
    await expect(readBackup(new Blob([zipSync({ 'a.txt': strToU8('a') }) as Uint8Array<ArrayBuffer>]))).rejects.toThrow('pas une sauvegarde Majorant')
    await expect(readBackup(archive(manifest, '{"tasks":[{}]}'))).rejects.toThrow('endommagée')
    await expect(readBackup(archive({ ...manifest, schemaVersion: 99 }, '{}'))).rejects.toThrow('plus récente')
    expect(await db.subjects.count()).toBe(7)
  })
})
