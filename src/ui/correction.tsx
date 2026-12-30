/** Le corrigé de l'exercice en cours, pour qui a cherché et bloque. Puis le même exercice avec d'autres valeurs, à refaire seul. */
import { useLiveQuery } from 'dexie-react-hooks'
import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { clockOf, startFocus } from '../data/focus-store'
import { useRelayLink } from '../data/relay-db'
import type { Exercise } from '../domain/schema'
import { VARIANT_METHOD } from '../pedagogy/method'
import { readyVariant } from '../pedagogy/variants'
import { askVariant, isPreparing, variantRequest } from '../relay/variant-service'
import { FoldedStatement } from './answer-sheet'
import { MathText } from './components/MathText'
import { Button } from './components/primitives'
import { SourceNote } from './practice-sheets'
import { useWorkspace } from './workspace'

/** Chercher seul d'abord : avant, le corrigé n'apprendrait pas à trouver. */
export const SEARCH_MS = 5 * 60_000

/** Où en est la variante. « echec » : la demande n'est pas partie, ou Claude n'a rien écrit. */
function useVariant(exercise: Exercise) {
  const { ws, now } = useWorkspace()
  const connected = Boolean(useRelayLink())
  const request = useLiveQuery(() => variantRequest(exercise.id), [exercise.id])
  const ready = readyVariant(exercise, ws)
  const asked = request?.asked
  const written = asked !== undefined && ws.exercises.some((e) => e.variantOf && e.picked?.question === asked.id)
  const state = ready ? 'prete' : !connected ? 'impossible' : !asked || written ? 'libre' : isPreparing(asked, now) ? 'attente' : 'echec'
  return { state, ready, explanation: request?.explanation ?? null, error: asked?.error ?? '', ask: () => void askVariant(ws, exercise) } as const
}

export const startVariant = (variant: Exercise, back: string) =>
  startFocus({ key: `exercise:${variant.id}`, title: variant.title, method: VARIANT_METHOD, minutes: variant.targetMinutes, back })

/** Le corrigé s'ouvre après cinq minutes de recherche. Même hauteur avant et après : rien ne bouge. */
export function CorrectionHelp({ exercise, cue, elapsed, seen, onSee, onVariant }: { exercise: Exercise; cue: string | undefined; elapsed: number; seen: boolean; onSee: () => void; onVariant: (variant: Exercise) => void }) {
  const [open, setOpen] = useState(false)
  const { state, ready, explanation, error, ask } = useVariant(exercise)
  const show = () => {
    onSee()
    setOpen(true)
    // Prête quand il aura fini de lire.
    if (state === 'libre') ask()
  }
  const close = () => setOpen(false)
  return (
    <>
      {seen || elapsed >= SEARCH_MS
        ? <Button className="mt-2 min-h-11 w-full shrink-0" onClick={show}>{seen ? 'Revoir le corrigé' : 'Je bloque : voir le corrigé'}</Button>
        : <p className="mt-2 flex min-h-11 shrink-0 items-center justify-center text-center text-[14px] text-muted">Cherche seul. Bloqué ? Le corrigé dans {clockOf(Math.ceil((SEARCH_MS - elapsed) / 1000) * 1000)}.</p>}
      {open && (
        <Page title="Corrigé" onClose={close} actions={
          state === 'prete' ? <Button variant="primary" className="min-h-12 w-full" onClick={() => onVariant(ready!)}>Refaire avec d’autres valeurs</Button>
          : state === 'attente' ? <Button variant="primary" className="min-h-12 w-full" disabled>Claude change les valeurs…</Button>
          : (
            <>
              {state === 'echec' && <p role="alert" className="mb-2 text-center text-[14px]">{error || 'Claude n’a pas changé les valeurs.'} <button type="button" className="min-h-11 px-1 font-semibold text-accent" onClick={ask}>Réessayer</button></p>}
              <Button variant="primary" className="min-h-12 w-full" onClick={close}>Refaire sans le corrigé</Button>
            </>
          )
        }>
          <h3 className="text-[17px] leading-snug font-semibold break-words">{exercise.title}</h3>
          <FoldedStatement exercise={exercise} />
          {cue && <MathText text={cue} className="border-l-2 border-accent pl-3 text-[16px] leading-snug" />}
          <MathText text={exercise.solution} className="rounded-2xl bg-surface px-4 py-3 text-[16px]" />
          <SourceNote item={exercise} />
          {explanation ? (
            <section aria-label="Étape par étape">
              <h4 className="mb-1.5 text-sm font-semibold text-accent">Étape par étape, par Claude</h4>
              <MathText text={explanation} className="text-[16px] leading-relaxed" />
            </section>
          ) : state === 'attente' && <p role="status" className="text-[15px] text-muted">Claude détaille chaque étape…</p>}
        </Page>
      )}
    </>
  )
}

/** Plein écran pendant le chrono, qui continue. */
export function Page({ title, onClose, actions, children }: { title: string; onClose: () => void; actions: React.ReactNode; children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [])
  return (
    <dialog ref={dialog} aria-label={title} className="nuit m-0 h-dvh max-h-none w-full max-w-none p-0" onCancel={(event) => { event.preventDefault(); onClose() }}>
      <div className="mx-auto flex h-full w-full max-w-2xl flex-col px-4 pt-[calc(env(safe-area-inset-top)+0.25rem)] pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">
        <div className="flex shrink-0 items-center gap-3">
          <h2 className="min-w-0 flex-1 text-[17px] font-semibold">{title}</h2>
          <button type="button" aria-label={`Fermer : ${title.toLowerCase()}`} className="-mr-2 grid size-11 shrink-0 place-items-center" onClick={onClose}><X size={24} aria-hidden /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pb-4" tabIndex={0} role="region" aria-label={`Contenu : ${title.toLowerCase()}`}>{children}</div>
        <div className="shrink-0">{actions}</div>
      </div>
    </dialog>
  )
}

/** Hors du chrono, sous un corrigé déjà ouvert : préparer la variante, puis la commencer. */
export function VariantButton({ exercise, back, className = '', onStart }: { exercise: Exercise; back: string; className?: string; onStart?: () => void }) {
  const navigate = useNavigate()
  const { state, ready, error, ask } = useVariant(exercise)
  if (exercise.final || state === 'impossible') return null
  const start = () => {
    startVariant(ready!, back)
    onStart?.()
    navigate('/focus')
  }
  return (
    <>
      {state === 'echec' && <p role="alert" className="mt-2 text-sm text-danger">{error || 'Claude n’a pas changé les valeurs.'}</p>}
      <Button className={`w-full ${className}`} disabled={state === 'attente'} onClick={ready ? start : ask}>
        {state === 'prete' ? 'Faire la variante' : state === 'attente' ? 'Claude change les valeurs…' : 'Refaire avec d’autres valeurs'}
      </Button>
    </>
  )
}
