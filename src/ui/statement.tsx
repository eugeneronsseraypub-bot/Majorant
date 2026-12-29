/** Énoncé affiché pendant le chrono : en entier dans la place qui reste, ou d'un appui sur tout l'écran. Et l'exemple corrigé, pour qui bloque. */
import { Maximize2, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { clockOf } from '../data/focus-store'
import type { Example, Exercise } from '../domain/schema'
import { MathText } from './components/MathText'
import { Figures } from './components/page-image'
import { Button } from './components/primitives'
import { SourceNote } from './practice-sheets'

export const hasStatement = ({ statement, figures }: Exercise) => Boolean(statement || figures?.length)

/** Taille du texte, et réduction des schémas, de la plus lisible à la plus petite acceptable. */
type Step = readonly [size: number, figures: number]
const FRAME_STEPS: readonly Step[] = [[17, 1], [16, 1], [15, 1], [14, 1]]
const PAGE_STEPS: readonly Step[] = [[17, 1], [16, 1], [15, 1], [14, 1], [14, 0.8], [13, 0.8], [13, 0.65], [12, 0.65], [12, 0.5], [11, 0.5]]
/** Trop long de toute façon : il défile, à une taille confortable. */
const SCROLL_STEP: Step = [16, 1]

/** Choisit la plus grande taille qui tient sans défiler. */
function useFit(steps: readonly Step[], id: string) {
  const frame = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const [scrolls, setScrolls] = useState(false)
  useLayoutEffect(() => {
    const apply = ([size, figures]: Step) => {
      content.current!.style.fontSize = `${size}px`
      content.current!.style.setProperty('--schemas', String(figures))
    }
    const fit = () => {
      if (!frame.current || !content.current) return
      const fits = steps.some((step) => {
        apply(step)
        return frame.current!.scrollHeight <= frame.current!.clientHeight
      })
      if (!fits) apply(SCROLL_STEP)
      setScrolls(!fits)
    }
    fit()
    if (typeof ResizeObserver === 'undefined') return
    // Les formules et les schémas arrivent après le texte et changent sa hauteur.
    const observer = new ResizeObserver(fit)
    observer.observe(frame.current!)
    observer.observe(content.current!)
    return () => observer.disconnect()
  }, [steps, id])
  return { frame, content, scrolls }
}

/** `dense` : sans lignes vides, pour gagner une taille de texte. */
function Content({ exercise, dense = false }: { exercise: Exercise; dense?: boolean }) {
  return (
    <>
      {exercise.statement && <MathText text={dense ? exercise.statement.replace(/\n\s*\n/g, '\n') : exercise.statement} className={dense ? '[&_.katex-display]:my-0' : ''} />}
      {exercise.figures && <div className="[zoom:var(--schemas,1)]"><Figures item={exercise} /></div>}
    </>
  )
}

/** `clock` : temps affiché, rappelé en plein écran. */
export function StatementFrame({ exercise, clock }: { exercise: Exercise; clock: string }) {
  const { frame, content, scrolls } = useFit(FRAME_STEPS, exercise.id)
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-3 flex min-h-0 flex-1 flex-col justify-center">
      <div
        ref={frame} role="region" aria-label="Énoncé" tabIndex={0}
        className={`min-h-0 overflow-y-auto overscroll-contain rounded-2xl bg-surface px-4 ${scrolls ? 'cursor-pointer [mask-image:linear-gradient(#000_calc(100%-3rem),transparent)]' : ''}`}
        onClick={(event) => {
          // Un schéma garde son propre bouton d'agrandissement.
          if (scrolls && !(event.target as Element).closest('button, a')) setOpen(true)
        }}
      >
        <div ref={content} className={`space-y-3 pt-3 leading-normal ${scrolls ? 'pb-10' : 'pb-3'}`}><Content exercise={exercise} /></div>
      </div>
      {scrolls && (
        <button type="button" className="flex min-h-11 shrink-0 items-center justify-center gap-2 text-[15px] font-semibold text-accent" onClick={() => setOpen(true)}>
          <Maximize2 size={17} aria-hidden />Voir l’énoncé en entier
        </button>
      )}
      <SourceNote item={exercise} className={`shrink-0 px-1 ${scrolls ? '' : 'mt-1.5'}`} />
      {open && <StatementPage exercise={exercise} clock={clock} onClose={() => setOpen(false)} />}
    </div>
  )
}

/** Chercher seul d'abord : avant, l'exemple n'apprendrait pas à trouver. */
const SEARCH_MS = 5 * 60_000

/** L'exemple corrigé s'ouvre après cinq minutes de recherche. Même hauteur avant et après : rien ne bouge. */
export function ExampleHelp({ example, cue, elapsed, seen, onSee }: { example: Example; cue: string | undefined; elapsed: number; seen: boolean; onSee: () => void }) {
  const [open, setOpen] = useState(false)
  const show = () => {
    onSee()
    setOpen(true)
  }
  return (
    <>
      {seen || elapsed >= SEARCH_MS
        ? <Button className="mt-2 min-h-11 w-full shrink-0" onClick={show}>{seen ? 'Revoir l’exemple corrigé' : 'Je bloque : voir un exemple corrigé'}</Button>
        : <p className="mt-2 flex min-h-11 shrink-0 items-center justify-center text-center text-[14px] text-muted">Cherche seul. Bloqué ? Un exemple dans {clockOf(Math.ceil((SEARCH_MS - elapsed) / 1000) * 1000)}.</p>}
      {open && <ExamplePage example={example} cue={cue} onClose={() => setOpen(false)} />}
    </>
  )
}

function ExamplePage({ example, cue, onClose }: { example: Example; cue: string | undefined; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [])
  return (
    <dialog ref={dialog} aria-label="Exemple corrigé" className="nuit m-0 h-dvh max-h-none w-full max-w-none p-0" onCancel={(event) => { event.preventDefault(); onClose() }}>
      <div className="mx-auto flex h-full w-full max-w-2xl flex-col px-4 pt-[calc(env(safe-area-inset-top)+0.25rem)] pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">
        <div className="flex shrink-0 items-center gap-3">
          <h2 className="min-w-0 flex-1 text-[17px] font-semibold">Exemple corrigé</h2>
          <button type="button" aria-label="Fermer l’exemple" className="-mr-2 grid size-11 shrink-0 place-items-center" onClick={onClose}><X size={24} aria-hidden /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pb-4" tabIndex={0} role="region" aria-label="Énoncé et solution de l’exemple">
          {cue && <MathText text={cue} className="border-l-2 border-accent pl-3 text-[16px] leading-snug" />}
          <p className="text-[14px] text-muted">Écrit par Claude, avec d’autres données que ton exercice.</p>
          <MathText text={example.statement} className="rounded-2xl bg-surface px-4 py-3 text-[16px]" />
          <MathText text={example.solution} className="text-[16px]" />
        </div>
        <Button variant="primary" className="min-h-12 w-full shrink-0" onClick={onClose}>Fermer et reprendre seul</Button>
      </div>
    </dialog>
  )
}

function StatementPage({ exercise, clock, onClose }: { exercise: Exercise; clock: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { frame, content } = useFit(PAGE_STEPS, exercise.id)
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [])
  return (
    <dialog ref={dialog} aria-label="Énoncé en entier" className="nuit m-0 h-dvh max-h-none w-full max-w-none p-0" onCancel={(event) => { event.preventDefault(); onClose() }}>
      <div className="mx-auto flex h-full w-full max-w-2xl flex-col px-4 pt-[calc(env(safe-area-inset-top)+0.25rem)] pb-[calc(env(safe-area-inset-bottom)+0.5rem)]">
        <div className="flex shrink-0 items-center gap-3">
          <p className="min-w-0 flex-1 truncate text-[15px] font-semibold">{exercise.title}</p>
          <span className="shrink-0 text-[17px] font-semibold tabular-nums">{clock}</span>
          <button type="button" aria-label="Fermer l’énoncé" className="-mr-2 grid size-11 shrink-0 place-items-center" onClick={onClose}><X size={24} aria-hidden /></button>
        </div>
        <div ref={frame} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div ref={content} className="space-y-2 leading-snug"><Content exercise={exercise} dense /></div>
        </div>
      </div>
    </dialog>
  )
}
