/**
 * Un exercice corrigé en plusieurs envois. Chaque question garde son dernier verdict : ce qui était juste le reste
 * tant que l'étudiant ne l'a pas renvoyé, il n'a donc jamais à recopier tout l'exercice. Fonctions pures.
 */
import type { RelayReport, ReportPart } from '../domain/relay'

/** « Question 3) a. » et « 3a » désignent la même question. */
const keyOf = (name: string) => name.toLowerCase().replace(/^\s*(questions?|q)(?![a-z])\s*/, '').replace(/[^a-z0-9]/g, '')
/** « 3 » contient « 3a », mais « 1 » ne contient pas « 12 ». */
const contains = (whole: string, part: string) => whole === part || (part.startsWith(whole) && /[a-z]/.test(part[whole.length]!) && /\d$/.test(whole))

/** Les fiches d'avant cette version n'ont pas de verdict par question. */
export const partsOf = (report: Pick<RelayReport, 'parts'> | undefined): ReportPart[] => report?.parts ?? []
export const rightParts = (report: Pick<RelayReport, 'parts'>) => partsOf(report).filter((p) => p.state === 'juste')
export const missingParts = (report: Pick<RelayReport, 'parts'>) => partsOf(report).filter((p) => p.state !== 'juste')

const inOrder = (parts: ReportPart[]) => [...parts].sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }))

export interface Continued {
  report: RelayReport
  /** Questions justes reprises d'un envoi précédent. */
  kept: string[]
  /** L'exercice s'est terminé après une correction : ce n'est plus un travail fait seul. */
  helped: boolean
  /** L'erreur affichée est celle de la fiche précédente : ne pas la noter une seconde fois. */
  sameMistake: boolean
}

/** Complète la fiche précédente avec la nouvelle. `before` : dernière fiche du même exercice, pas encore réussi. */
export function continueReport(report: RelayReport, before?: RelayReport): Continued {
  const old = partsOf(before)
  const received = partsOf(report)
  if (!before || old.length === 0) return { report: { ...report, parts: inOrder(received) }, kept: [], helped: false, sameMistake: false }
  const judged = received.filter((p) => p.state !== 'absente')
  const kept: string[] = []
  const parts = old.flatMap((p): ReportPart[] => {
    const key = keyOf(p.name)
    const whole = judged.find((n) => contains(keyOf(n.name), key))
    if (whole) return [{ name: p.name, state: whole.state }]
    // Une question reprise morceau par morceau laisse la place à ses morceaux.
    if (judged.some((n) => contains(key, keyOf(n.name)))) return []
    // Sans détail, « réussi » vaut pour tout l'exercice.
    if (received.length === 0 && report.result === 'reussi') return [{ ...p, state: 'juste' }]
    if (p.state === 'juste') kept.push(p.name)
    return [p]
  })
  for (const n of received) if (!old.some((p) => contains(keyOf(n.name), keyOf(p.name)))) parts.push(n)

  const right = parts.filter((p) => p.state === 'juste').length
  const result = right === parts.length ? 'reussi' : right > 0 ? 'partiel' : report.result === 'reussi' ? 'partiel' : report.result
  const wrong = result !== 'reussi' || report.writing === 'insuffisante'
  // Rien de faux dans ce nouvel envoi : ce qui reste à reprendre est ce que disait la fiche d'avant.
  const sameMistake = wrong && report.writing !== 'insuffisante' && before.cause !== null && (received.length > 0 ? !received.some((p) => p.state === 'a_reprendre') : report.cause === null)
  const { cause, mistake, correction } = !wrong ? { cause: null, mistake: '', correction: '' } : sameMistake ? before : report
  return {
    report: { ...report, result, cause, mistake, correction, parts: inOrder(parts) },
    kept, sameMistake,
    helped: kept.length > 0 && old.some((p) => p.state === 'a_reprendre'),
  }
}

const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} et ${names.at(-1)}` : names.join(''))
/** « la question 3 », « les questions 1 et 2 ». */
export const nameParts = (parts: ReportPart[]) => {
  const names = inOrder(parts).map((p) => p.name.replace(/^\s*(questions?|q)(?![a-z])\s*/i, ''))
  return `${names.length > 1 ? 'les questions' : 'la question'} ${list(names)}`
}

/** Ce que Claude doit savoir quand l'étudiant ne renvoie que la suite. */
export function continuationNote(before: RelayReport): string {
  const [right, missing] = [rightParts(before), missingParts(before)]
  return [
    'Suite d’un envoi déjà corrigé : il peut n’envoyer que ce qui restait à reprendre.',
    right.length > 0 ? `Déjà juste, à compter comme acquis : ${nameParts(right)}.` : 'Ce que tu as jugé juste dans les échanges précédents reste acquis.',
    ...(missing.length > 0 ? [`Restait à reprendre : ${nameParts(missing)}.`] : []),
    ...(before.mistake ? [`Erreur notée alors : ${before.mistake}`] : []),
  ].join(' ')
}
