/** Photos jointes à un message : choix, réduction, aperçu. Partagé par le chat et l'envoi d'une réponse. */
import { ImagePlus, X } from 'lucide-react'
import { useState } from 'react'
import { MAX_PHOTOS } from '../domain/relay'
import { preparePhoto } from '../relay/photo'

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

export function PhotoButton({ busy, onFiles, label }: { busy: boolean; onFiles: (files: File[]) => void; /** Écrit à côté de l'icône ; sinon l'icône seule. */ label?: string }) {
  return (
    <label className={`relative grid min-h-11 shrink-0 place-items-center focus-within:outline-2 focus-within:outline-accent ${label ? 'flex-1 grid-flow-col justify-center gap-2 rounded-full bg-sunken px-4 text-[15px] font-semibold' : 'size-11 rounded-full text-muted'}`}>
      <input
        type="file"
        // Sans HEIC : l'iPhone convertit alors lui-même ses photos en JPEG.
        accept="image/jpeg,image/png"
        multiple
        aria-label="Ajouter une photo"
        className="absolute inset-0 size-full cursor-pointer opacity-0"
        disabled={busy}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])]
          event.target.value = ''
          if (files.length > 0) onFiles(files)
        }}
      />
      <ImagePlus size={label ? 20 : 22} aria-hidden className={busy ? 'opacity-40' : ''} />
      {label && <span aria-hidden>{busy ? 'Préparation…' : label}</span>}
    </label>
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
