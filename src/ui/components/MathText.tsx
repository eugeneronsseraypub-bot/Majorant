/** Texte avec formules mathématiques. KaTeX est fourni avec l'application et chargé à la première formule. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { splitMath } from '../../relay/math-text'

type Render = typeof import('./katex').renderFormula
let ready: Render | null = null

export function MathText({ text, className = '' }: { text: string; className?: string }) {
  const parts = useMemo(() => splitMath(text), [text])
  return (
    <div className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${className}`}>
      {parts.map((part, i) => (part.kind === 'text' ? <span key={i}>{part.value}</span> : <Formula key={i} tex={part.value} display={part.display} />))}
    </div>
  )
}

function Formula({ tex, display }: { tex: string; display: boolean }) {
  const element = useRef<HTMLSpanElement>(null)
  const [render, setRender] = useState<Render | null>(() => ready)
  useEffect(() => {
    if (render) return
    let active = true
    import('./katex').then(
      (module) => {
        ready = module.renderFormula
        if (active) setRender(() => module.renderFormula)
      },
      () => undefined, // La formule reste lisible en LaTeX.
    )
    return () => {
      active = false
    }
  }, [render])
  useLayoutEffect(() => {
    // En attendant KaTeX, ou si la formule est mal écrite, le LaTeX s'affiche tel quel.
    if (!render?.(tex, element.current!, display)) element.current!.textContent = tex
  }, [tex, display, render])
  // Une formule trop large défile dans son cadre, sans élargir la page.
  return <span ref={element} className={display ? 'my-2 block overflow-x-auto overflow-y-hidden py-1 whitespace-normal' : 'whitespace-normal'} />
}
