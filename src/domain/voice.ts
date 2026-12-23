/**
 * Garde-fou des mots de Jarvis : il tient compte de ce que l'étudiant lui confie, il ne le lui récite pas.
 * Le relais refuse un texte qui recopie une confidence, l'application l'écarte à nouveau. Fonctions pures.
 */
const wordsOf = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9]+/g) ?? []
/** Mots courants de la prépa et du temps : les partager ne veut pas dire recopier. */
const COMMON = new Set(['avec', 'dans', 'pour', 'mais', 'plus', 'pas', 'que', 'qui', 'est', 'une', 'des', 'les', 'mon', 'mes', 'ton', 'tes', 'prepa', 'travail', 'travailler', 'cours', 'quand', 'comme', 'tout', 'faire', 'heure', 'heures', 'minutes', 'matin', 'midi', 'soir', 'jour', 'jours', 'semaine'])
const isWeighty = (word: string) => word.length >= 4 && !COMMON.has(word)

/** Une réponse d'un à trois mots nomme souvent un sujet (« la physique ») dont le portrait doit pouvoir parler. */
export const isLong = (confidence: string) => wordsOf(confidence).length > 3

/** Vrai si le texte reprend mot pour mot un morceau de ce qui a été confié. */
export function repeats(text: string, told: string[]): boolean {
  const said = ` ${wordsOf(text).join(' ')} `
  return told.some((confidence) => {
    const words = wordsOf(confidence)
    const shares = (part: string[]) => said.includes(` ${part.join(' ')} `)
    // Une réponse très courte (« mon téléphone ») se reconnaît à ses seuls mots pleins.
    if (words.length <= 3) return words.some(isWeighty) && shares(words.filter(isWeighty))
    return words.some((_, i) => {
      const three = words.slice(i, i + 3)
      const four = words.slice(i, i + 4)
      return (three.length === 3 && three.filter(isWeighty).length >= 2 && shares(three)) || (four.length === 4 && four.some(isWeighty) && shares(four))
    })
  })
}
