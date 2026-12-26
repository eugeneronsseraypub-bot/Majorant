/** Choix de photos par l'appareil : photothèque, appareil photo de l'iPhone ou fichiers. */
import { useEffect, useRef, type ReactNode } from 'react'

export function PhotoFiles({ label, className, disabled, onFiles, onOpen, onCancel, children }: {
  label: string
  className: string
  disabled: boolean
  onFiles: (files: File[]) => void
  onOpen?: () => void
  /** Refermé sans rien choisir. */
  onCancel?: () => void
  children: ReactNode
}) {
  const input = useRef<HTMLInputElement>(null)
  const cancelled = useRef(onCancel)
  useEffect(() => {
    cancelled.current = onCancel
  })
  useEffect(() => {
    const target = input.current
    // Cet évènement remonte : sans cela, le panneau qui contient le champ se croirait refermé.
    const cancel = (event: Event) => {
      event.stopPropagation()
      cancelled.current?.()
    }
    target?.addEventListener('cancel', cancel)
    return () => target?.removeEventListener('cancel', cancel)
  }, [])
  return (
    <label className={`relative focus-within:outline-2 focus-within:outline-accent ${disabled ? 'opacity-60' : ''} ${className}`}>
      <input
        ref={input}
        type="file"
        // Sans HEIC : l'iPhone convertit alors lui-même ses photos en JPEG.
        accept="image/jpeg,image/png"
        multiple
        aria-label={label}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
        disabled={disabled}
        onClick={onOpen}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])]
          event.target.value = ''
          if (files.length > 0) onFiles(files)
        }}
      />
      {children}
    </label>
  )
}
