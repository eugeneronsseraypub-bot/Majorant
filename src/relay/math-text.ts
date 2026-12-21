/** Texte contenant des formules LaTeX entre $…$ (dans la phrase) ou $$…$$ (sur leur propre ligne). */

export type TextPart = { kind: 'text'; value: string } | { kind: 'math'; value: string; display: boolean }

// Un $ suivi ou précédé d'une espace n'ouvre pas de formule : « 5 $ et 10 $ » reste du texte.
const FORMULA = /\s*\$\$([\s\S]+?)\$\$\s*|\s*\\\[([\s\S]+?)\\\]\s*|\\\(([\s\S]+?)\\\)|\$([^\s$](?:[^$\n]*[^\s$])?)\$/g

export function splitMath(text: string): TextPart[] {
  const parts: TextPart[] = []
  let end = 0
  const addText = (value: string) => {
    if (value) parts.push({ kind: 'text', value })
  }
  for (const match of text.matchAll(FORMULA)) {
    const block = match[1] ?? match[2]
    addText(text.slice(end, match.index))
    parts.push({ kind: 'math', value: (block ?? match[3] ?? match[4]!).trim(), display: block !== undefined })
    end = match.index + match[0].length
  }
  addText(text.slice(end))
  return parts
}

const words: Record<string, string> = {
  le: 'inférieur ou égal à', leq: 'inférieur ou égal à', leqslant: 'inférieur ou égal à', ge: 'supérieur ou égal à', geq: 'supérieur ou égal à', geqslant: 'supérieur ou égal à',
  lt: 'inférieur à', gt: 'supérieur à', ne: 'différent de', neq: 'différent de', approx: 'environ égal à', sim: 'équivalent à', equiv: 'congru à',
  in: 'appartient à', notin: 'n’appartient pas à', subset: 'inclus dans', subseteq: 'inclus dans', cup: 'union', cap: 'inter', setminus: 'privé de', emptyset: 'ensemble vide', varnothing: 'ensemble vide',
  forall: 'pour tout', exists: 'il existe', to: 'tend vers', rightarrow: 'tend vers', longrightarrow: 'tend vers', xrightarrow: 'tend vers', mapsto: 'donne', implies: 'implique', Rightarrow: 'implique', iff: 'équivaut à', Leftrightarrow: 'équivaut à',
  infty: 'l’infini', sum: 'somme', prod: 'produit', int: 'intégrale', lim: 'limite', times: 'fois', cdot: 'fois', div: 'divisé par', pm: 'plus ou moins', circ: 'rond', partial: 'd rond', ldots: 'et ainsi de suite', dots: 'et ainsi de suite', cdots: 'et ainsi de suite',
  varepsilon: 'epsilon', varphi: 'phi', sin: 'sinus', cos: 'cosinus', tan: 'tangente', ln: 'logarithme de', exp: 'exponentielle de',
}
/** Commandes de mise en forme, sans rien à lire. */
const silent = new Set(['left', 'right', 'big', 'Big', 'bigl', 'bigr', 'Bigl', 'Bigr', 'mathbb', 'mathrm', 'mathcal', 'mathbf', 'operatorname', 'text', 'textbf', 'displaystyle', 'limits', 'quad', 'qquad', 'boxed', 'overline', 'aligned', 'cases', 'middle'])
const signs: Record<string, string> = { '=': 'égale', '+': 'plus', '-': 'moins', '−': 'moins', '<': 'inférieur à', '>': 'supérieur à', '/': 'sur', '|': 'barre', '&': '', '~': '', '{': '', '}': '' }

/** Contenu du groupe {…} qui commence en `start`, ou le seul élément qui s'y trouve. */
function group(tex: string, start: number): { value: string; end: number } {
  while (tex[start] === ' ') start++
  if (tex[start] === '\\') {
    const command = /^\\(?:[A-Za-z]+|.)/.exec(tex.slice(start))
    const end = start + (command?.[0].length ?? 1)
    return { value: tex.slice(start, end), end }
  }
  if (tex[start] !== '{') return { value: tex[start] ?? '', end: start + 1 }
  let depth = 0
  for (let i = start; i < tex.length; i++) {
    if (tex[i] === '{') depth++
    else if (tex[i] === '}' && --depth === 0) return { value: tex.slice(start + 1, i), end: i + 1 }
  }
  return { value: tex.slice(start + 1), end: tex.length }
}

function speakFormula(tex: string): string {
  const spoken: string[] = []
  let i = 0
  while (i < tex.length) {
    const command = /^\\([A-Za-z]+|.)/.exec(tex.slice(i))
    if (command) {
      const name = command[1]!
      i += command[0].length
      if (/^[dt]?frac$/.test(name)) {
        const top = group(tex, i)
        const bottom = group(tex, top.end)
        spoken.push(speakFormula(top.value), 'sur', speakFormula(bottom.value))
        i = bottom.end
      } else if (name === 'sqrt') {
        const order = /^\s*\[([^\]]*)\]/.exec(tex.slice(i))
        const inside = group(tex, i + (order?.[0].length ?? 0))
        spoken.push(order ? `racine d’ordre ${speakFormula(order[1]!)} de` : 'racine de', speakFormula(inside.value))
        i = inside.end
      } else if (name === 'begin' || name === 'end') i = group(tex, i).end
      else if (name === '\\') spoken.push(',')
      else if (/^[A-Za-z]/.test(name) && !silent.has(name)) spoken.push(words[name] ?? name)
      continue
    }
    const char = tex[i]!
    if (char === '^') {
      const power = group(tex, i + 1)
      const value = speakFormula(power.value)
      spoken.push(value === '2' ? 'au carré' : value === '3' ? 'au cube' : value === '*' ? 'étoile' : `puissance ${value}`)
      i = power.end
    } else if (char === '_') {
      const index = group(tex, i + 1)
      spoken.push(speakFormula(index.value))
      i = index.end
    } else {
      const number = /^\d+(?:[.,]\d+)?/.exec(tex.slice(i))
      spoken.push(number?.[0] ?? signs[char] ?? char)
      i += number?.[0].length ?? 1
    }
  }
  return spoken.join(' ').replace(/\s+/g, ' ').trim()
}

/** Version à lire à voix haute : les formules deviennent des mots. */
export const speakable = (text: string): string =>
  splitMath(text)
    .map((part) => (part.kind === 'text' ? part.value : part.display ? `. ${speakFormula(part.value)}. ` : speakFormula(part.value)))
    .join('')

const symbols: Record<string, string> = {
  le: '≤', leq: '≤', leqslant: '≤', ge: '≥', geq: '≥', geqslant: '≥', ne: '≠', neq: '≠', approx: '≈', sim: '~', in: '∈', notin: '∉', subset: '⊂', cup: '∪', cap: '∩', forall: '∀', exists: '∃',
  to: '→', rightarrow: '→', mapsto: '↦', implies: '⇒', Rightarrow: '⇒', iff: '⇔', Leftrightarrow: '⇔', infty: '∞', sum: '∑', prod: '∏', int: '∫', times: '×', cdot: '·', pm: '±', circ: '∘', partial: '∂',
  ldots: '…', dots: '…', cdots: '…', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ', varepsilon: 'ε', epsilon: 'ε', theta: 'θ', lambda: 'λ', mu: 'μ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', varphi: 'φ', phi: 'φ', omega: 'ω', Omega: 'Ω', ell: 'ℓ',
}
const subscripts: Record<string, string> = { ...Object.fromEntries([...'0123456789'].map((c, i) => [c, '₀₁₂₃₄₅₆₇₈₉'[i]!])), '+': '₊', '-': '₋', n: 'ₙ', k: 'ₖ', i: 'ᵢ', j: 'ⱼ', p: 'ₚ', m: 'ₘ', x: 'ₓ' }
const superscripts: Record<string, string> = { ...Object.fromEntries([...'0123456789'].map((c, i) => [c, '⁰¹²³⁴⁵⁶⁷⁸⁹'[i]!])), '+': '⁺', '-': '⁻', n: 'ⁿ', "'": '′' }

function plainFormula(tex: string): string {
  let result = ''
  let i = 0
  const raised = (table: Record<string, string>, sign: string) => {
    const { value, end } = group(tex, i + 1)
    i = end
    const chars = [...plainFormula(value).replace(/\s/g, '')]
    return chars.every((c) => table[c]) ? chars.map((c) => table[c]).join('') : sign + (chars.length > 1 ? `(${chars.join('')})` : chars.join(''))
  }
  while (i < tex.length) {
    const name = /^\\([A-Za-z]+|.)/.exec(tex.slice(i))?.[1]
    if (name) {
      i += name.length + 1
      if (/^[dt]?frac$/.test(name)) {
        const top = group(tex, i)
        const bottom = group(tex, top.end)
        i = bottom.end
        const side = (value: string) => (/^\w+$/.test(value) ? value : `(${value})`)
        result += `${side(plainFormula(top.value))}/${side(plainFormula(bottom.value))}`
      } else if (name === 'sqrt') {
        const inside = group(tex, i)
        i = inside.end
        const value = plainFormula(inside.value)
        result += value.length > 1 ? `√(${value})` : `√${value}`
      } else if (name === 'mathbb') {
        const { value, end } = group(tex, i)
        i = end
        result += { R: 'ℝ', C: 'ℂ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', K: '𝕂' }[value] ?? value
      } else if (/^[A-Za-z]/.test(name)) result += symbols[name] ?? (silent.has(name) ? '' : name)
      else result += /[{}|]/.test(name) ? name : ' '
    } else if (tex[i] === '_') result += raised(subscripts, '_')
    else if (tex[i] === '^') result += raised(superscripts, '^')
    else result += /[{}]/.test(tex[i]!) ? (i++, '') : tex[i++]
  }
  return result.replace(/\s+/g, ' ').trim()
}

/** Titre sans LaTeX, pour les listes et les notifications : « u_{n+1} » devient « uₙ₊₁ ». */
export const plainTitle = (text: string): string =>
  splitMath(text).map((part) => (part.kind === 'text' ? part.value : plainFormula(part.value))).join('').replace(/\s+/g, ' ').trim()
