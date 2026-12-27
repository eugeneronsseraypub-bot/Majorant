/** Texte avec formules mathématiques. KaTeX est fourni avec l'application et chargé à la première formule. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { splitMath } from '../../relay/math-text'

type Render = typeof import('./katex').renderFormula
let ready: Render | null = null

/** Une formule trop large rétrécit jusqu'à cette taille pour tenir sans glisser le doigt ; au-delà, elle défile. */
const MIN_SCALE = 0.6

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
  useLayoutEffect(() => {
    const box = element.current!
    if (!display || !render || typeof ResizeObserver === 'undefined') return
    const fit = () => {
      box.style.fontSize = ''
      const ratio = box.clientWidth / box.scrollWidth
      if (ratio < 1) box.style.fontSize = `${Math.max(MIN_SCALE, ratio * 0.99) * 100}%`
    }
    fit()
    // La place change avec l'écran et la taille du texte ; la largeur, quand les polices arrivent.
    const observer = new ResizeObserver(fit)
    observer.observe(box)
    void document.fonts.ready.then(fit)
    return () => observer.disconnect()
  }, [tex, display, render])
  return <span ref={element} className={display ? 'my-2 block overflow-x-auto overflow-y-hidden py-1 whitespace-normal' : 'whitespace-normal'} />
}
