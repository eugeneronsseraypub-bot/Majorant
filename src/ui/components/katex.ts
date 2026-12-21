import katex from 'katex'
import 'katex/dist/katex.min.css'

/** Renvoie false si la formule est mal écrite. `trust: false` : aucun lien ni code ne peut venir d'une formule. */
export function renderFormula(tex: string, element: HTMLElement, displayMode: boolean): boolean {
  try {
    katex.render(tex, element, { displayMode, throwOnError: true, strict: false, trust: false, maxExpand: 200, maxSize: 20 })
    return true
  } catch {
    return false
  }
}
