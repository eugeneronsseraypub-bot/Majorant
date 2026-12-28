import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ConfirmButton, Notice } from './primitives'

/**
 * Panneau modal : ancré en bas sur téléphone, centré sur ordinateur.
 * <dialog> natif : focus piégé, arrière-plan inerte et touche Échap inclus.
 */
export function Sheet({ title, onClose, header, closeLabel = header ? 'Annuler' : 'Fermer', clear = false, children }: {
  title: string
  onClose: () => void
  header?: ReactNode
  closeLabel?: string
  /** Plus bas et sans voile : ce qui est derrière reste visible. */
  clear?: boolean
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = overflow
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={clear ? 'sheet sheet-clear' : 'sheet'}
      onCancel={(event) => {
        // Un choix de fichier abandonné, ou un panneau ouvert par-dessus, envoie le même évènement.
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        onClose()
      }}
    >
      <div className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b border-line px-2">
        <button type="button" onClick={onClose} className="min-h-12 justify-self-start px-2 text-[15px] text-accent">
          {closeLabel}
        </button>
        <h2 id={titleId} className="text-[17px] font-semibold">
          {title}
        </h2>
        <div className="justify-self-end">{header}</div>
      </div>
      <div className="overflow-y-auto overscroll-contain px-4 pt-4 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]">{children}</div>
    </dialog>
  )
}

export function FormSheet({
  title,
  onClose,
  onSubmit,
  onDelete,
  deleteWarning = 'Confirmer la suppression',
  submitLabel = 'Enregistrer',
  closeLabel,
  onDismiss = onClose,
  children,
}: {
  title: string
  onClose: () => void
  /** Renvoyer false garde le panneau ouvert, par exemple pour afficher un compte rendu. */
  onSubmit: () => Promise<unknown>
  onDelete?: () => Promise<unknown>
  deleteWarning?: string
  /** Null : rien à enregistrer pour l'instant, le bouton disparaît. */
  submitLabel?: string | null
  /** « Fermer » quand rien n'a encore été saisi. */
  closeLabel?: string
  /** Fermeture sans enregistrer, si elle doit garder quelque chose. */
  onDismiss?: () => void
  children: ReactNode
}) {
  const formId = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const notice = useRef<HTMLDivElement>(null)
  // Le message est en haut du formulaire : sans cela, il passe inaperçu après un défilement.
  useEffect(() => {
    if (error) notice.current?.scrollIntoView?.({ block: 'center' })
  }, [error])

  const run = async (action: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      if ((await action()) === false) setBusy(false)
      else onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Enregistrement impossible.')
      setBusy(false)
    }
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void run(onSubmit)
  }

  return (
    <Sheet
      title={title}
      onClose={onDismiss}
      closeLabel={closeLabel}
      header={submitLabel !== null &&
        <button type="submit" form={formId} disabled={busy} className="min-h-12 px-2 text-[15px] font-semibold text-accent disabled:opacity-40">
          {submitLabel}
        </button>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-4">
        {error && <div ref={notice}><Notice tone="danger">{error}</Notice></div>}
        {children}
        {onDelete && (
          <ConfirmButton className="w-full" label="Supprimer" confirmLabel={deleteWarning} onConfirm={() => void run(onDelete)} />
        )}
      </form>
    </Sheet>
  )
}
