/** Ajouter un cours sur papier : des photos dans l'ordre, réunies en un document de la bibliothèque. */
import { ArrowUp, RotateCw, X } from 'lucide-react'
import { useState } from 'react'
import type { DocumentLinks } from '../data/commands'
import { importDocument } from '../documents/document-service'
import { MAX_PHOTO_PAGES, photosToPdf, pickPhoto, type PickedPhoto, type Turn } from '../documents/photo-pages'
import { formatShortDate } from '../domain/dates'
import { documentKindLabels } from '../domain/labels'
import type { DocumentMeta } from '../domain/schema'
import { DocumentLinkFields, SelectField, TextField, useDraft } from './components/fields'
import { Notice } from './components/primitives'
import { FormSheet } from './components/Sheet'
import { PhotoButton } from './photo-input'
import { useWorkspace } from './workspace'

export function PhotoCourseSheet({ links, onSaved, onClose }: {
  /** Matière et chapitre déjà connus : les champs ne sont alors pas affichés. */
  links?: DocumentLinks
  onSaved: (document: DocumentMeta) => void
  onClose: () => void
}) {
  const { today } = useWorkspace()
  const [photos, setPhotos] = useState<PickedPhoto[]>([])
  const [name, setName] = useState(`Cours manuscrit du ${formatShortDate(today)}`)
  const [kind, setKind] = useState<DocumentMeta['kind']>('cours')
  const { draft, patch } = useDraft<DocumentLinks>(links ?? { subjectId: null, chapterIds: [], origin: null })
  const [progress, setProgress] = useState('')
  const [problem, setProblem] = useState('')

  const add = async (files: File[]) => {
    setProblem('')
    const room = MAX_PHOTO_PAGES - photos.length
    for (const [i, file] of files.slice(0, room).entries()) {
      setProgress(`Photo ${i + 1} sur ${Math.min(files.length, room)}…`)
      try {
        const picked = await pickPhoto(file)
        setPhotos((current) => [...current, picked])
      } catch {
        setProblem('Une photo n’a pas pu être lue. Réessaie avec une autre.')
      }
    }
    if (files.length > room) setProblem(`${MAX_PHOTO_PAGES} pages au maximum par document. Enregistre celles-ci, puis ajoute la suite.`)
    setProgress('')
  }
  const raise = (i: number) => setPhotos((list) => list.map((photo, j) => (j === i - 1 ? list[i]! : j === i ? list[i - 1]! : photo)))
  const turn = (id: string) => setPhotos((list) => list.map((photo) => (photo.id === id ? { ...photo, turn: ((photo.turn + 1) % 4) as Turn } : photo)))

  const save = async () => {
    if (progress) return false
    if (photos.length === 0) throw new Error('Ajoute au moins une photo.')
    try {
      const file = await photosToPdf(photos, name.trim(), (done) => setProgress(`Page ${done} sur ${photos.length}…`))
      const { document } = await importDocument(file, { ...draft, kind })
      onSaved(document)
    } finally {
      setProgress('')
    }
  }

  const tool = 'grid size-11 place-items-center rounded-full bg-sunken disabled:opacity-30'
  return (
    <FormSheet title="Cours en photos" submitLabel="Enregistrer" onClose={onClose} onSubmit={save}>
      <p className="text-[15px] text-muted">Une photo par page, de face, feuille à plat et bien éclairée. Elles restent consultables hors ligne, même sans IA.</p>
      {problem && <Notice tone="danger">{problem}</Notice>}
      {photos.length > 0 && (
        <ol className="space-y-2" aria-label="Pages">
          {photos.map((photo, i) => (
            <li key={photo.id} className="flex items-center gap-3 rounded-2xl bg-bg p-2">
              <span className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-lg">
                <img src={photo.thumb} alt={`Page ${i + 1}`} className="max-h-20 max-w-20" style={{ transform: `rotate(${photo.turn * 90}deg)` }} />
              </span>
              <span className="min-w-0 flex-1 text-[15px] font-medium">
                Page {i + 1}
                {photo.small && <span className="block text-sm font-normal text-danger">Photo réduite : reprends-la, la lecture sera moins sûre.</span>}
              </span>
              <button type="button" aria-label={`Monter la page ${i + 1}`} disabled={i === 0} onClick={() => raise(i)} className={tool}><ArrowUp size={18} aria-hidden /></button>
              <button type="button" aria-label={`Tourner la page ${i + 1}`} onClick={() => turn(photo.id)} className={tool}><RotateCw size={18} aria-hidden /></button>
              <button type="button" aria-label={`Retirer la page ${i + 1}`} onClick={() => setPhotos(photos.filter((p) => p.id !== photo.id))} className={tool}><X size={18} aria-hidden /></button>
            </li>
          ))}
        </ol>
      )}
      {photos.length < MAX_PHOTO_PAGES ? (
        <div className="flex">
          <PhotoButton busy={progress !== ''} busyLabel={progress} label={photos.length > 0 ? 'Ajouter des pages' : 'Prendre ou choisir des photos'} name="Ajouter des photos" onFiles={(files) => void add(files)} />
        </div>
      ) : <p className="text-[15px]">C’est le maximum par document. Enregistre ces pages, puis ajoute la suite.</p>}
      <p role="status" className="sr-only">{progress}</p>
      <TextField label="Nom" value={name} onChange={setName} required />
      <SelectField label="Type" value={kind} labels={documentKindLabels} onChange={setKind} />
      {!links && <DocumentLinkFields value={draft} onChange={patch} />}
      <p className="text-sm text-muted">Encore plus net : le scanner de l’iPhone (application Fichiers, bouton ⋯, « Scanner des documents ») crée un PDF que tu importes ensuite ici comme les autres.</p>
    </FormSheet>
  )
}
