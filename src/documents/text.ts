/** Nettoyage du texte extrait et mise en forme commune pour la recherche. Fonctions pures. */

const accents: Record<string, string> = { '´': '\u0301', '`': '\u0300', 'ˆ': '\u0302', '¨': '\u0308' }

/** Caractères sans signification hors de leur police : morceaux de grandes parenthèses, puces… */
const unreadable = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\ue000-\uf8ff\ufffd]/g

/** Part de caractères illisibles dans le texte brut, entre 0 et 1. */
export function unreadableShare(raw: string): number {
  const visible = raw.replace(/\s/g, '').length
  return visible === 0 ? 0 : (raw.match(unreadable)?.length ?? 0) / visible
}

/**
 * Rend le texte d'un PDF lisible sans en changer les mots. LaTeX sépare certains accents
 * (« connaˆıtre ») et coupe les mots en fin de ligne (« sui-\nvantes ») : sans correction,
 * la recherche les manquerait.
 */
export function cleanText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00ad\u200b\u2060]/g, '')
    .replace(unreadable, ' ')
    .replace(/[\ufb00-\ufb06]/g, (ligature) => ligature.normalize('NFKC'))
    .replace(/([´`ˆ¨])([aeiouyıAEIOUY])/g, (_, accent: string, letter: string) => `${letter === 'ı' ? 'i' : letter}${accents[accent]}`)
    .normalize('NFC')
    .replace(/(\p{Ll})-\n(?=\p{Ll})/gu, '$1')
    // Points de conduite des tables des matières.
    .replace(/(?:\s?\.){4,}/g, ' … ')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ ?\n[\n ]*/g, '\n')
    .trim()
}

/** Minuscules, sans accents ni ligatures. À appliquer au texte comme à la demande. */
export function fold(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/[’‘ʼ]/g, "'")
}

const stopWords = new Set(
  'a au aux avec ce ces cette d dans de des du elle en est et il je l la le les leur lui mais ne on ou par pas pour qu que qui quel quelle s sa se ses si son sont sur un une y'.split(' '),
)

/** Mots à chercher : mots-outils et marques du pluriel retirés, sans doublon. */
export function searchTerms(query: string): string[] {
  const words = fold(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const useful = words.filter((word) => !stopWords.has(word))
  return [...new Set((useful.length > 0 ? useful : words).map((word) => (word.length > 3 ? word.replace(/[sx]$/, '') : word)))]
}

export interface Match {
  start: number
  end: number
  term: number
}

const wordCharacter = /[\p{L}\p{N}]/u

/** Débuts de mots correspondant aux termes, dans l'ordre du texte. `folded` vient de `fold`. */
export function findMatches(folded: string, terms: string[], limit = 200): Match[] {
  const matches: Match[] = []
  terms.forEach((term, index) => {
    let found = 0
    for (let at = folded.indexOf(term); at !== -1 && found < limit; at = folded.indexOf(term, at + term.length)) {
      if (at > 0 && wordCharacter.test(folded[at - 1]!)) continue
      matches.push({ start: at, end: at + term.length, term: index })
      found += 1
    }
  })
  return matches.sort((a, b) => a.start - b.start || b.end - a.end)
}

/** Plus court passage contenant le plus de termes différents. */
export function bestSpan(matches: Match[]): { start: number; end: number; terms: number } | null {
  let best: { start: number; end: number; terms: number } | null = null
  const inside = new Map<number, number>()
  let left = 0
  for (const match of matches) {
    inside.set(match.term, (inside.get(match.term) ?? 0) + 1)
    while (inside.get(matches[left]!.term)! > 1) {
      inside.set(matches[left]!.term, inside.get(matches[left]!.term)! - 1)
      left += 1
    }
    const candidate = { start: matches[left]!.start, end: match.end, terms: inside.size }
    if (!best || candidate.terms > best.terms || (candidate.terms === best.terms && candidate.end - candidate.start < best.end - best.start)) best = candidate
  }
  return best
}

/** Variante de `fold` qui garde, pour chaque caractère obtenu, sa position d'origine. */
function foldWithPositions(text: string): { folded: string; positions: number[] } {
  let folded = ''
  const positions: number[] = []
  let at = 0
  for (const character of text) {
    const piece = fold(character)
    folded += piece
    for (let i = 0; i < piece.length; i++) positions.push(at)
    at += character.length
  }
  positions.push(at)
  return { folded, positions }
}

export interface Excerpt {
  text: string
  /** Portions de `text` à mettre en évidence : [début, fin[. */
  marks: [number, number][]
}

/** Extrait du texte d'origine autour du meilleur passage, coupé entre deux mots. */
export function excerptAround(source: string, terms: string[], length: number): Excerpt {
  const text = source.replace(/\n/g, ' ')
  const { folded, positions } = foldWithPositions(text)
  const matches = findMatches(folded, terms).map((m) => {
    // Le mot entier est mis en évidence, pas seulement la partie cherchée.
    let end = m.end
    while (end < folded.length && wordCharacter.test(folded[end]!)) end += 1
    return { ...m, start: positions[m.start]!, end: positions[end]! }
  })
  const span = bestSpan(matches) ?? { start: 0, end: 0 }
  const spare = Math.max(0, length - (span.end - span.start))
  let from = Math.max(0, span.start - Math.floor(spare / 3))
  let to = Math.min(text.length, Math.max(from + length, span.start + 1))
  from = Math.max(0, Math.min(from, to - length))
  if (from > 0) from = Math.min(text.indexOf(' ', from) + 1 || from, span.start)
  if (to < text.length) {
    const space = text.lastIndexOf(' ', to)
    if (space > span.start) to = space
  }
  const before = from > 0 ? '… ' : ''
  const marks: [number, number][] = []
  for (const { start, end } of matches) {
    if (start < from || end > to) continue
    const last = marks.at(-1)
    const mark: [number, number] = [start - from + before.length, end - from + before.length]
    if (last && mark[0] < last[1]) last[1] = Math.max(last[1], mark[1])
    else marks.push(mark)
  }
  return { text: `${before}${text.slice(from, to)}${to < text.length ? ' …' : ''}`, marks }
}
