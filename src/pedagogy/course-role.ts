/**
 * Tout savoir par cœur est impossible : chaque point de cours reçoit un rôle, qui dit s'il se récite.
 *
 * - « kholle » : au programme d'une khôlle proche. Par cœur, et avant le reste ;
 * - « connaitre » : définition ou théorème. L'énoncé se vérifie quand un exercice en a besoin,
 *   puis un exercice réussi seul dispense de le réciter encore ;
 * - « comprendre » : méthode, démonstration, notion. S'apprend en s'exerçant, cours ouvert.
 *
 * Fonctions pures. Le rôle change avec les khôlles notées, jamais les essais déjà enregistrés.
 */
import { daysBetween, type ISODate } from '../domain/dates'
import type { Attempt, Deadline, Knowledge, Skill, Workspace } from '../domain/schema'
import { attemptsForSkill, attemptsOn, isProof, isRecallable, knowledgeState, STAGE_RANK } from './mastery'

export type CourseRole = 'kholle' | 'connaitre' | 'comprendre'
export const courseRoleLabels: Record<CourseRole, string> = { kholle: 'Khôlle : par cœur', connaitre: 'À connaître', comprendre: 'À comprendre' }

const KHOLLE_DAYS = 14
/** Questions cochées : le programme est connu, autant étaler l'apprentissage. */
const CHOSEN_DAYS = 30
/** Sans questions choisies, ce qu'un khôlleur peut demander sur un chapitre. */
const ASKED: Knowledge['kind'][] = ['definition', 'theoreme', 'demonstration']
const STATEMENTS: Knowledge['kind'][] = ['definition', 'theoreme']

const isAsked = (deadline: Deadline, k: Knowledge) =>
  deadline.knowledgeIds?.length ? deadline.knowledgeIds.includes(k.id) : deadline.chapterIds.includes(k.chapterId) && ASKED.includes(k.kind)

/** Prochaine khôlle qui peut porter sur ce point. */
export const kholleOf = (k: Knowledge, ws: Pick<Workspace, 'deadlines'>, today: ISODate): Deadline | undefined =>
  ws.deadlines.find((d) => d.kind === 'colle' && d.date >= today && daysBetween(today, d.date) <= (d.knowledgeIds?.length ? CHOSEN_DAYS : KHOLLE_DAYS) && isAsked(d, k))

export function courseRole(k: Knowledge, ws: Pick<Workspace, 'deadlines'>, today: ISODate): CourseRole {
  if (kholleOf(k, ws, today)) return 'kholle'
  return STATEMENTS.includes(k.kind) ? 'connaitre' : 'comprendre'
}

/** Se récite sans support. Les autres points restent consultables et peuvent être récités par choix. */
export const isToLearn = (k: Knowledge, ws: Pick<Workspace, 'deadlines'>, today: ISODate) => isRecallable(k) && courseRole(k, ws, today) !== 'comprendre'

/** Un exercice réussi seul, depuis la dernière récitation ratée, montre que l'énoncé est utilisable. */
export function isUsedWell(k: Knowledge, skills: Pick<Skill, 'id' | 'knowledgeIds'>[], attempts: Attempt[]): boolean {
  const last = attemptsOn(k.id, attempts).at(-1)
  const failedAt = last && !isProof(last) ? last.createdAt : ''
  return skills.some((s) => s.knowledgeIds.includes(k.id) && attemptsForSkill(s.id, attempts).some((a) => isProof(a) && STAGE_RANK[a.stage] >= STAGE_RANK.application && a.createdAt > failedAt))
}

/** Questions de cours d'une khôlle, et combien sont sues. */
export function kholleProgress(ws: Pick<Workspace, 'knowledge' | 'attempts'>, deadline: Deadline): { total: number; known: number; chosen: boolean } {
  const points = ws.knowledge.filter((k) => isRecallable(k) && isAsked(deadline, k))
  return { total: points.length, known: points.filter((k) => knowledgeState(k.id, ws.attempts) === 'sue').length, chosen: Boolean(deadline.knowledgeIds?.length) }
}
