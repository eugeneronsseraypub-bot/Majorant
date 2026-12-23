/**
 * Bonne humeur des notifications : un emoji, un titre qui change d'un jour à l'autre, une phrase de fin.
 * Les faits (programme, échéances, ce qui est noté) ne changent jamais : seul l'habillage varie.
 * L'humour suit le réglage de l'étudiant ; il s'efface la veille et le jour d'une épreuve, et quand
 * les exercices résistent. L'exigence est ailleurs, dans `drive.ts` : ici, ni reproche ni comparaison. Fonctions pures.
 */
import { addDays, daysBetween, weekdayOf, type ISODate } from '../domain/dates'
import type { Workspace } from '../domain/schema'
import { difficultPeriod } from '../pedagogy/mascot'

export type Humor = 0 | 1 | 2
/** `examen` : le jour d'un DS ou d'un concours ; `veille` : la veille ; `dur` : les exercices résistent. */
export type Mood = 'normal' | 'veille' | 'examen' | 'dur'
export type Kind = 'matin' | 'relance' | 'bilan' | 'soir'

/** Réplique : `humor` est le niveau d'humour qu'il faut pour la dire ; 0 : sobre, dite seulement sans humour. */
interface Line {
  text: string
  humor: Humor
}

const closings: Record<Kind, Line[]> = {
  matin: [
    { text: 'Bonne journée ! 🙂', humor: 0 },
    { text: 'Je suis là si tu as besoin. 🙂', humor: 0 },
    { text: 'Belle journée à toi. 🌟', humor: 0 },
    { text: 'On vise le majorant, pas le minorant. 😉', humor: 1 },
    { text: 'Aujourd’hui, on dérive les problèmes et on intègre les solutions. 🧮', humor: 1 },
    { text: 'Une journée bien commencée converge plus vite. 📈', humor: 1 },
    { text: 'Pense à boire de l’eau : H₂O, c’est aussi au programme. 💧', humor: 1 },
    { text: 'Le café est autorisé. Le raisonnement par l’absurde aussi. ☕', humor: 1 },
    { text: 'Les khôlleurs n’ont qu’à bien se tenir. 😎', humor: 2 },
    { text: 'Je parie une intégrale de Gauss que tu tiens l’objectif du soir. 😏', humor: 2 },
  ],
  relance: [
    { text: 'Un exercice à la fois. 🙂', humor: 0 },
    { text: 'Courage, c’est parti ! 🙂', humor: 0 },
    { text: 'Le plus dur, c’est la première ligne. Après, c’est presque une récurrence. 😄', humor: 1 },
    { text: 'Promis, l’exercice ne mord pas. 🐣', humor: 1 },
    { text: 'Même Newton a commencé par une pomme. 🍎', humor: 1 },
    { text: 'Un stylo, une feuille, et la magie opère. ✨', humor: 1 },
    { text: 'Le canapé n’a pas de DS, lui. 🛋️', humor: 2 },
    { text: 'Je compte jusqu’à trois… Bon, jusqu’à π. 😏', humor: 2 },
  ],
  bilan: [
    { text: 'Bonne nuit ! 🌙', humor: 0 },
    { text: 'Repose-toi bien. 🌙', humor: 0 },
    { text: 'Dernier exercice du jour : dormir. 😴', humor: 1 },
    { text: 'Le sommeil range ce que tu as appris : laisse-le travailler. 🌙', humor: 1 },
    { text: 'Même les intégrales ont besoin de repos. 😴', humor: 1 },
    { text: 'Pose ce téléphone : c’est un ordre bienveillant. 😏', humor: 2 },
  ],
  soir: [
    { text: 'Bon courage ! 🙂', humor: 0 },
    { text: 'Une ligne à la fois. ✏️', humor: 1 },
    { text: 'Allez, on transforme cette liste en ✅.', humor: 1 },
    { text: 'Petit à petit, la courbe monte. 📈', humor: 1 },
    { text: 'Le programme est servi, à table ! 🍽️', humor: 2 },
  ],
}

/** Sans blague, mais chaleureux : la veille et le jour d'une épreuve, ou quand ça résiste. */
const serious: Record<Exclude<Mood, 'normal'>, Record<Kind, string>> = {
  examen: {
    matin: 'Respire, lis tout le sujet, puis une question à la fois. 💪',
    relance: 'Grosse journée aujourd’hui : ce soir, à ton rythme. 🌿',
    soir: 'Grosse journée aujourd’hui : ce soir, à ton rythme. 🌿',
    bilan: 'Fin d’une grosse journée. Repose-toi bien. 🌙',
  },
  veille: {
    matin: 'Dernière ligne droite : aujourd’hui, on consolide. 💪',
    relance: 'Chaque exercice ce soir, c’est de la confiance pour demain. 💪',
    soir: 'Dernière ligne droite avant demain. 💪',
    bilan: 'Grand jour demain : dormir fait aussi partie de la révision. 🌙',
  },
  dur: {
    matin: 'Ça résiste en ce moment, et c’est normal en prépa. On avance quand même. 🌱',
    relance: 'Ça résiste, alors on insiste : un exercice, jusqu’au bout. 🌱',
    soir: 'Ça résiste en ce moment : un exercice à la fois. 🌱',
    bilan: 'Chaque essai compte, même ceux qui ratent. Bonne nuit. 🌙',
  },
}

const REFERENCE = '2026-01-05'
const offsets: Record<Kind, number> = { matin: 0, relance: 3, bilan: 5, soir: 7 }

/** Tourne d'un jour à l'autre : deux jours de suite n'ont jamais la même phrase, et le calcul est stable. */
export function rotate<T>(items: readonly T[], date: ISODate, kind: Kind): T {
  const n = items.length
  return items[(((daysBetween(REFERENCE, date) + offsets[kind]) % n) + n) % n]!
}

/** Les répliques permises : sobres sans humour, drôles jusqu'au niveau voulu sinon. */
export function closingLines(kind: Kind, humor: Humor): string[] {
  return closings[kind].filter((l) => (humor === 0 ? l.humor === 0 : l.humor > 0 && l.humor <= humor)).map((l) => l.text)
}

/** Ton du jour, d'après les épreuves notées et les derniers essais. */
export function moodOf(ws: Workspace, date: ISODate): Mood {
  const exams = ws.deadlines.filter((d) => d.kind === 'ds' || d.kind === 'concours')
  if (exams.some((d) => d.date === date)) return 'examen'
  if (exams.some((d) => d.date === addDays(date, 1))) return 'veille'
  return difficultPeriod(ws, date) ? 'dur' : 'normal'
}

/** Phrase de fin d'une notification. */
export function closing(kind: Kind, date: ISODate, humor: Humor, mood: Mood): string {
  return mood === 'normal' ? rotate(closingLines(kind, humor), date, kind) : serious[mood][kind]
}

// « {nom} » : le prénom choisi par l'étudiant, précédé d'une espace, ou rien.
const mornings = ['☀️ Bonjour{nom} !', '🌤️ Bien dormi{nom} ?', '☀️ Voici ta journée{nom}', '☕ Un café{nom}, puis on y va', '☀️ Nouvelle journée{nom}']
const nudges = ['🚀 On s’y met{nom} ?', '⏱️ Cinq minutes{nom}, juste cinq', '✏️ Première ligne{nom} ?', '🎯 C’est l’heure{nom}', '🔔 Petit coup de pouce{nom}']

/** Un prénom isolé par une virgule sonne juste partout, sauf après « Bonjour ». */
export const named = (title: string, name: string) => title.replace('{nom}', name ? (title.includes('Bonjour') ? ` ${name}` : `, ${name}`) : '')

export function morningTitle(date: ISODate, mood: Mood, name = ''): string {
  if (mood === 'examen') return named('💪 C’est le jour J{nom}', name)
  if (mood === 'veille') return named('🎯 Dernière ligne droite{nom}', name)
  const day = weekdayOf(date)
  if (day === 1) return named('☀️ Bonne semaine{nom} !', name)
  if (day === 5) return named('🎉 Vendredi{nom} !', name)
  if (day >= 6) return named('☕ Bon week-end{nom}', name)
  return named(rotate(mornings, date, 'matin'), name)
}

const visits = ['👋 Je viens aux nouvelles{nom}', '☕ Cinq minutes ensemble{nom} ?', '🌤️ Comment ça va{nom} ?']
/** Passage dans la journée. `rank` : premier ou second du jour. */
export const visitTitle = (date: ISODate, rank: number, started: boolean, name = '') => named(started ? '👏 Je vois que ça avance{nom}' : visits[(Math.abs(daysBetween(REFERENCE, date)) + rank) % visits.length]!, name)

/** `rank` : première, deuxième ou dernière relance du soir. */
export const nudgeTitle = (date: ISODate, rank = 0, name = '') => named(rank === 0 ? rotate(nudges, date, 'relance') : rank === 1 ? '✋ On pose tout{nom}, cinq minutes' : '🔥 Dernière relance ce soir{nom}', name)

/** Il s'est arrêté avant l'objectif. */
export const returnTitle = (rank: number, name = '') => named(rank === 0 ? '😐 Déjà fini{nom} ?' : '🔥 Reviens{nom}, ce n’est pas assez', name)

/** `done` et `alone` ne valent que pour la journée en cours : un jour à venir, rien n'est encore connu. */
export function reviewTitle(done: boolean, alone: boolean, name = '', short = false): string {
  if (short) return named('🌙 Pas encore assez{nom}', name)
  if (alone) return named('⭐ Belle journée{nom} !', name)
  return named(done ? '🌙 Bien joué aujourd’hui{nom}' : '🌙 Fin de journée{nom}', name)
}
