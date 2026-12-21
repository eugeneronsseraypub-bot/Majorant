/** Bibliothèque : conservation des originaux, chapitres multiples, doublons, sauvegarde. */
import { strToU8, unzipSync, zipSync } from 'fflate'
import { beforeEach, describe, expect, it } from 'vitest'
import { createBackup, deleteAllData, documentsWithoutFile, readBackup, restoreBackup } from '../src/backup/backup-service'
import { deleteChapter, deleteDocument, mergeDuplicate } from '../src/data/commands'
import { db } from '../src/data/db'
import { documents, loadWorkspace } from '../src/data/repositories'
import { findDuplicates, importDocument, importDocuments, readDocumentFile, rememberPage } from '../src/documents/document-service'
import { chapter, document, exercise, knowledge, subject } from './factories'

beforeEach(deleteAllData)

/** Contient les 256 valeurs d'octet : toute conversion en texte abîmerait le fichier. */
const bytes = (seed = 0, length = 200_000) => {
  const data = new Uint8Array(length)
  for (let i = 0; i < length; i++) data[i] = (i * 31 + seed + (i >> 8)) % 256
  data.set(strToU8('%PDF-1.7\n'))
  return data
}
const file = (data: Uint8Array<ArrayBuffer>, name = 'cours.pdf') => new File([data], name, { type: 'application/pdf' })
const send = (data: Uint8Array<ArrayBuffer>, chapterId: string | null = null, name?: string) =>
  importDocument(file(data, name), { kind: 'cours', subjectId: chapterId && 's', chapterIds: chapterId ? [chapterId] : [], origin: null }, async () => 4)
const add = async (...args: Parameters<typeof send>) => (await send(...args)).document
const read = async (id: string) => new Uint8Array((await readDocumentFile(id))!)

async function twoChapters() {
  await db.subjects.add(subject({ id: 's' }))
  await db.chapters.bulkAdd([chapter({ id: 'c1', subjectId: 's' }), chapter({ id: 'c2', subjectId: 's' })])
}

describe('conservation des originaux', () => {
  it('garde chaque octet, même après lecture, renommage et reclassement', async () => {
    await twoChapters()
    const original = bytes()
    const meta = await add(original)
    await rememberPage(meta.id, 3)
    await documents.update(meta.id, { name: 'Autre nom', kind: 'td', subjectId: 's', chapterIds: ['c1'] })
    expect(await read(meta.id)).toEqual(original)
    expect(await db.documents.get(meta.id)).toMatchObject({ name: 'Autre nom', lastPage: 3, size: original.length })
  })
  it('garde chaque octet dans la sauvegarde et après restauration', async () => {
    const originals = [bytes(1), bytes(2)]
    const metas = [await add(originals[0]!), await add(originals[1]!)]
    const backup = await createBackup({ includeDocuments: true })
    // Le ZIP contient les PDF tels quels : ils restent récupérables sans Majorant.
    const entries = unzipSync(new Uint8Array(await backup.arrayBuffer()))
    expect(entries[`files/${metas[0]!.id}.pdf`]).toEqual(originals[0])
    await deleteAllData()
    await restoreBackup(await readBackup(backup), 'remplacer')
    expect(await read(metas[0]!.id)).toEqual(originals[0])
    expect(await read(metas[1]!.id)).toEqual(originals[1])
  })
  it('fusionne deux bibliothèques sans perdre un PDF', async () => {
    const distant = await add(bytes(1))
    const backup = await createBackup({ includeDocuments: true })
    await deleteAllData()
    const local = await add(bytes(2))
    await restoreBackup(await readBackup(backup), 'fusionner')
    expect(await read(distant.id)).toEqual(bytes(1))
    expect(await read(local.id)).toEqual(bytes(2))
  })
  it('réunit matière, chapitre et PDF identiques au lieu de les doubler', async () => {
    // Sauvegarde préparée ailleurs : autres identifiants, classement complet.
    await db.subjects.add(subject({ id: 's-zip', name: 'Mathématiques' }))
    await db.chapters.bulkAdd([chapter({ id: 'c-zip', subjectId: 's-zip', title: 'Suites numériques' }), chapter({ id: 'n-zip', subjectId: 's-zip', title: 'Dérivabilité' })])
    await db.knowledge.add(knowledge({ id: 'k-zip', chapterId: 'c-zip' }))
    const known = await add(bytes(1), null)
    const fresh = await add(bytes(2), null)
    await documents.update(known.id, { subjectId: 's-zip', chapterIds: ['c-zip', 'n-zip'], origin: 'professeur', kind: 'td' })
    await documents.update(fresh.id, { subjectId: 's-zip', chapterIds: ['c-zip'] })
    const backup = await createBackup({ includeDocuments: true })
    await deleteAllData()

    // Sur l'appareil : même matière et même PDF, ajoutés à la main.
    await db.subjects.bulkAdd([subject({ id: 'demo', name: 'Mathématiques', demo: true }), subject({ id: 's', name: 'mathematiques' })])
    await db.chapters.add(chapter({ id: 'c1', subjectId: 's', title: 'Suites  numériques', notes: 'À moi' }))
    const mine = await add(bytes(1), null, 'Mon nom.pdf')
    for (let i = 0; i < 2; i++) {
      await restoreBackup(await readBackup(backup), 'fusionner')
      const ws = await loadWorkspace()
      expect(ws.subjects.map((s) => s.id).sort()).toEqual(['demo', 's'])
      expect(ws.chapters.map((c) => [c.id, c.subjectId]).sort()).toEqual([['c1', 's'], ['n-zip', 's']])
      expect(ws.chapters.find((c) => c.id === 'c1')!.notes).toBe('À moi')
      expect(ws.knowledge.map((k) => k.chapterId)).toEqual(['c1'])
      expect(ws.documents).toHaveLength(2)
      expect(ws.documents.find((d) => d.id === mine.id)).toMatchObject({ name: 'Mon nom', kind: 'cours', subjectId: 's', chapterIds: ['c1', 'n-zip'], origin: 'professeur' })
      expect(ws.documents.find((d) => d.id === fresh.id)).toMatchObject({ subjectId: 's', chapterIds: ['c1'] })
    }
    expect((await db.documentFiles.toCollection().primaryKeys()).sort()).toEqual([mine.id, fresh.id].sort())
    expect(await read(mine.id)).toEqual(bytes(1))
    expect(findDuplicates((await loadWorkspace()).documents)).toEqual([])
  })
  it('rend son PDF à une fiche qui l’avait perdu', async () => {
    await add(bytes(1))
    const backup = await createBackup({ includeDocuments: true })
    await deleteAllData()
    const mine = await add(bytes(1))
    await db.documentFiles.clear()
    await restoreBackup(await readBackup(backup), 'fusionner')
    expect(await documentsWithoutFile()).toEqual([])
    expect(await read(mine.id)).toEqual(bytes(1))
    expect(await db.documents.count()).toBe(1)
  })
  it('refuse une sauvegarde à laquelle il manque un PDF, sans toucher à l’existant', async () => {
    const meta = await add(bytes())
    const entries = unzipSync(new Uint8Array(await (await createBackup({ includeDocuments: true })).arrayBuffer()))
    delete entries[`files/${meta.id}.pdf`]
    await expect(readBackup(new Blob([zipSync(entries) as Uint8Array<ArrayBuffer>]))).rejects.toThrow('Document manquant')
    expect(await read(meta.id)).toEqual(bytes())
  })
})

describe('rattachement aux chapitres', () => {
  it('accepte plusieurs documents pour un même chapitre', async () => {
    await twoChapters()
    for (const [i, name] of ['Cours.pdf', 'TD.pdf', 'Corrigé.pdf'].entries()) await add(bytes(i, 100), 'c1', name)
    const { documents: all } = await loadWorkspace()
    expect(all.filter((d) => d.chapterIds.includes('c1')).map((d) => d.name)).toEqual(['Corrigé', 'Cours', 'TD'])
  })
  it('partage un seul fichier entre plusieurs chapitres', async () => {
    await twoChapters()
    const meta = await add(bytes(), 'c1')
    await documents.update(meta.id, { chapterIds: ['c1', 'c2'] })
    const inChapter = (id: string) => db.documents.where('chapterIds').equals(id).primaryKeys()
    expect([await inChapter('c1'), await inChapter('c2')]).toEqual([[meta.id], [meta.id]])
    expect(await db.documentFiles.count()).toBe(1)
    await deleteChapter('c1')
    expect((await db.documents.get(meta.id))!.chapterIds).toEqual(['c2'])
  })
  it('garde le document et son fichier quand le chapitre est supprimé', async () => {
    await twoChapters()
    const meta = await add(bytes(), 'c1')
    await deleteChapter('c1')
    expect(await db.documents.get(meta.id)).toMatchObject({ subjectId: 's', chapterIds: [] })
    expect(await read(meta.id)).toEqual(bytes())
  })
})

describe('doublons', () => {
  it('rattache le document existant au lieu de créer une copie', async () => {
    await twoChapters()
    const first = await send(bytes(), 'c1', 'Poly.pdf')
    const second = await importDocument(file(bytes(), 'Autre nom.pdf'), { kind: 'td', subjectId: 's', chapterIds: ['c2'], origin: 'professeur' }, async () => 4)
    expect([first.reused, second.reused]).toEqual([false, true])
    expect(second.document).toMatchObject({ id: first.document.id, name: 'Poly', kind: 'cours', chapterIds: ['c1', 'c2'], origin: 'professeur' })
    expect([await db.documents.count(), await db.documentFiles.count()]).toEqual([1, 1])
  })
  it('ne remplace pas un classement déjà choisi', async () => {
    const { document: d } = await importDocument(file(bytes()), { kind: 'cours', subjectId: 's', chapterIds: [], origin: 'personnel' }, async () => 4)
    await importDocument(file(bytes()), { kind: 'cours', subjectId: 'autre', chapterIds: [], origin: 'professeur' }, async () => 4)
    expect(await db.documents.get(d.id)).toEqual(d)
  })
  it('annonce les fichiers déjà présents', async () => {
    await add(bytes(), null, 'A.pdf')
    const pending = ['B.pdf', 'C.pdf'].map((name) => ({ file: file(bytes(), name), kind: 'cours' as const }))
    expect(await importDocuments(pending, { subjectId: null, chapterIds: [], origin: null }, () => undefined)).toEqual({
      failures: [],
      reused: [{ fileName: 'B.pdf', name: 'A' }, { fileName: 'C.pdf', name: 'A' }],
    })
    expect(await db.documentFiles.count()).toBe(1)
  })
  it('distingue deux fichiers de même taille', async () => {
    await add(bytes(1))
    expect((await send(bytes(2))).reused).toBe(false)
  })
  it('reconnaît un document importé avant les empreintes', async () => {
    const meta = await add(bytes())
    await db.documents.update(meta.id, { sha256: null })
    expect(await send(bytes())).toMatchObject({ reused: true, document: { id: meta.id } })
  })
  it('remet en place un fichier absent de l’appareil', async () => {
    const meta = await add(bytes())
    await db.documentFiles.delete(meta.id)
    expect(await send(bytes())).toMatchObject({ reused: true, document: { id: meta.id } })
    expect(await read(meta.id)).toEqual(bytes())
  })
  it('réunit deux copies en gardant tous les chapitres et renvois', async () => {
    await twoChapters()
    const kept = await add(bytes(), 'c1')
    const copy = document({ ...kept, id: 'copie', name: 'Copie', chapterIds: ['c2'], origin: 'professeur' })
    await db.documents.add(copy)
    await db.documentFiles.add({ id: 'copie', data: bytes().buffer })
    await db.knowledge.add(knowledge({ chapterId: 'c2', documentId: 'copie', page: 2 }))
    await db.exercises.add(exercise({ chapterId: 'c2', documentId: 'copie', page: 3 }))
    expect(findDuplicates(await db.documents.toArray()).map((group) => group.length)).toEqual([2])
    await mergeDuplicate(kept.id, 'copie')
    const ws = await loadWorkspace()
    expect(ws.documents).toMatchObject([{ id: kept.id, name: 'cours', chapterIds: ['c1', 'c2'], origin: 'professeur' }])
    expect([ws.knowledge[0], ws.exercises[0]]).toMatchObject([{ documentId: kept.id, page: 2 }, { documentId: kept.id, page: 3 }])
    expect(await read(kept.id)).toEqual(bytes())
    expect(await db.documentFiles.count()).toBe(1)
  })
  it('refuse de réunir des documents différents', async () => {
    const [a, b] = [await add(bytes(1)), await add(bytes(2))]
    await expect(mergeDuplicate(a.id, b.id)).rejects.toThrow('pas identiques')
    expect(await db.documentFiles.count()).toBe(2)
  })
})

describe('sauvegarde de la bibliothèque', () => {
  it('garde les chapitres multiples et l’origine, et laisse le texte extrait à recalculer', async () => {
    await twoChapters()
    const meta = await add(bytes(), 'c1')
    await documents.update(meta.id, { chapterIds: ['c1', 'c2'], origin: 'professeur' })
    await db.documentPages.add({ documentId: meta.id, page: 1, status: 'texte', text: 'x', version: 1 })
    const saved = await db.documents.get(meta.id)
    const backup = await createBackup({ includeDocuments: true })
    await deleteAllData()
    await restoreBackup(await readBackup(backup), 'remplacer')
    expect(await db.documents.get(meta.id)).toEqual(saved)
    expect(await db.documentPages.count()).toBe(0)
  })
  it('lit et écrit les PDF un par un', async () => {
    for (let i = 0; i < 5; i++) await add(bytes(i, 1000 + i))
    const requested: number[] = []
    const many = db.documentFiles.toArray
    const watch = (file: { data: ArrayBuffer }) => (requested.push(file.data.byteLength), file)
    db.documentFiles.toArray = (() => { throw new Error('toute la bibliothèque a été chargée') }) as typeof many
    db.documentFiles.hook('reading', watch as never)
    try {
      const backup = await readBackup(await createBackup({ includeDocuments: true }))
      expect(requested).toHaveLength(5)
      // Les contenus sont lus à la demande, pas gardés dans l'objet.
      expect([...backup.files.values()].every((load) => typeof load === 'function')).toBe(true)
    } finally {
      db.documentFiles.hook('reading').unsubscribe(watch as never)
      db.documentFiles.toArray = many
    }
  })
  it('nomme les PDF absents et reste restaurable', async () => {
    const [present, absent] = [await add(bytes(1), null, 'Présent.pdf'), await add(bytes(2), null, 'Absent.pdf')]
    await db.documentFiles.delete(absent.id)
    expect(await documentsWithoutFile()).toEqual([{ id: absent.id, name: 'Absent' }])
    const backup = await readBackup(await createBackup({ includeDocuments: true }))
    await deleteAllData()
    await restoreBackup(backup, 'remplacer')
    expect(await db.documents.count()).toBe(2)
    expect(await read(present.id)).toEqual(bytes(1))
  })
  it('refuse un PDF abîmé dans la sauvegarde sans toucher à l’existant', async () => {
    const meta = await add(bytes())
    const entries = unzipSync(new Uint8Array(await (await createBackup({ includeDocuments: true })).arrayBuffer()))
    entries[`files/${meta.id}.pdf`]![5000]! ^= 1
    await expect(readBackup(new Blob([zipSync(entries) as Uint8Array<ArrayBuffer>]))).rejects.toThrow('abîmé')
    expect(await read(meta.id)).toEqual(bytes())
  })
  it('retire les PDF déposés si la restauration échoue', async () => {
    const meta = await add(bytes(1))
    const backup = await readBackup(await createBackup({ includeDocuments: true }))
    await deleteAllData()
    const local = await add(bytes(2))
    backup.data.subjects = [subject({ id: 'x' }), subject({ id: 'x' })]
    await expect(restoreBackup(backup, 'remplacer')).rejects.toThrow()
    expect(await db.documents.toArray()).toEqual([local])
    expect(await db.documentFiles.toCollection().primaryKeys()).toEqual([local.id])
    expect(meta.id).not.toBe(local.id)
  })
})

describe('renvois saisis à la main', () => {
  it('gardent le document et la page, y compris après une restauration sans PDF', async () => {
    await twoChapters()
    const meta = await add(bytes(), 'c1')
    await db.knowledge.add(knowledge({ chapterId: 'c1', documentId: meta.id, page: 3 }))
    const light = await createBackup({ includeDocuments: false })
    await deleteAllData()
    await restoreBackup(await readBackup(light), 'remplacer')
    expect((await loadWorkspace()).knowledge[0]).toMatchObject({ documentId: meta.id, page: 3 })
  })
  it('sont vidés si l’étudiant supprime le document, la connaissance restant en place', async () => {
    await twoChapters()
    const meta = await add(bytes(), 'c1')
    await db.knowledge.add(knowledge({ chapterId: 'c1', title: 'Gardée', documentId: meta.id, page: 3 }))
    await deleteDocument(meta.id)
    expect((await loadWorkspace()).knowledge[0]).toMatchObject({ title: 'Gardée', documentId: null, page: null })
    expect(await readDocumentFile(meta.id)).toBeNull()
  })
})
