/** Photos jointes à un message : choix, réduction, aperçu. Partagé par le chat et l'envoi d'une réponse. */
import { ImagePlus, X } from 'lucide-react'
import { useState } from 'react'
import { canUseCamera, openCamera, type Camera } from '../camera/camera'
import { MAX_PHOTOS } from '../domain/relay'
import { preparePhoto } from '../relay/photo'
import { CameraSheet } from './camera-sheet'
import { PhotoFiles } from './photo-files'

export function usePhotos(initial: string[] = []) {
  const [photos, setPhotos] = useState<string[]>(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const add = async (files: File[]) => {
    setBusy(true)
    setError('')
    try {
      const added: string[] = []
      for (const file of files.slice(0, MAX_PHOTOS - photos.length)) added.push(await preparePhoto(file))
      setPhotos((current) => [...current, ...added])
      if (files.length > MAX_PHOTOS - photos.length) setError(`${MAX_PHOTOS} photos au maximum par question.`)
    } catch {
      setError('Cette photo n’a pas pu être lue. Réessaie avec une autre.')
    } finally {
      setBusy(false)
    }
  }
  const clear = () => {
    setPhotos([])
    setError('')
  }
  return { photos, busy, error, add, clear, remove: (index: number) => setPhotos((current) => current.filter((_, i) => i !== index)), full: photos.length >= MAX_PHOTOS }
}

/** Sur téléphone, ouvre la caméra dans une petite fenêtre ; ailleurs, le choix de fichiers. */
export function PhotoButton({ busy, onFiles, label, busyLabel = 'Préparation…', name = 'Ajouter une photo' }: {
  busy: boolean
  onFiles: (files: File[]) => void
  /** Écrit à côté de l'icône ; sinon l'icône seule. */
  label?: string
  busyLabel?: string
  name?: string
}) {
  const [opening, setOpening] = useState<Promise<Camera> | null>(null)
  const className = `grid min-h-11 shrink-0 place-items-center ${label ? 'flex-1 grid-flow-col justify-center gap-2 rounded-full bg-sunken px-4 text-[15px] font-semibold' : 'size-11 rounded-full text-muted'}`
  const content = (
    <>
      <ImagePlus size={label ? 20 : 22} aria-hidden className={busy ? 'opacity-40' : ''} />
      {label && <span aria-hidden>{busy ? busyLabel : label}</span>}
    </>
  )
  if (!canUseCamera()) return <PhotoFiles label={name} className={className} disabled={busy} onFiles={onFiles}>{content}</PhotoFiles>
  return (
    <>
      <button type="button" aria-label={name} disabled={busy} className={className} onClick={() => setOpening(openCamera())}>{content}</button>
      {opening && <CameraSheet first={opening} busy={busy} onFiles={onFiles} onClose={() => setOpening(null)} />}
    </>
  )
}

export function PhotoThumbs({ photos, onRemove }: { photos: string[]; onRemove: (index: number) => void }) {
  if (photos.length === 0) return null
  return (
    <ul className="flex flex-wrap gap-2">
      {photos.map((photo, i) => (
        <li key={i} className="relative">
          <img src={`data:image/jpeg;base64,${photo}`} alt={`Photo ${i + 1} à envoyer`} className="h-24 rounded-lg object-cover" />
          <button type="button" aria-label={`Retirer la photo ${i + 1}`} className="absolute top-0 right-0 grid size-11 place-items-start justify-items-end p-1" onClick={() => onRemove(i)}>
            <span className="grid size-6 place-items-center rounded-full bg-ink text-bg"><X size={14} aria-hidden /></span>
          </button>
        </li>
      ))}
    </ul>
  )
}
