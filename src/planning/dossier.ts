/**
 * Dossier de l'étudiant pour Jarvis : ce que Claude lit avant de répondre ou d'écrire un message.
 * Aucun PDF, aucun contenu de cours : des faits notés dans Majorant, et rien d'autre.
 */
import { addDays, type ISODate } from '../domain/dates'
import { chapterStatusLabels, deadlineKindLabels, errorCategoryLabels, skillLevelLabels, slotKindLabels, taskKindLabels } from '../domain/labels'
import type { Workspace } from '../domain/schema'
import { errorState } from '../pedagogy/error-cycle'
import { earnedBadges, longestRun, notedDays, streak, weeklyChallenge, weekRecap, type ChallengeId, type MascotMemory, type MascotPrefs } from '../pedagogy/mascot'
import { chapterMastery, MAX_LEVEL, skillMastery } from '../pedagogy/mastery'
import { balanceAdvice, balanceOf } from './balance'
import { effortOn, type Demand } from './drive'
import { buildDayPlan } from './engine'
import { aboutOf, formLabels, formOn, onHoliday, questions, type FactId } from '../pedagogy/acquaintance'
import { slotsOn } from './timetable'
import type { Voice } from './voice'
import { overallProgress, widgetDays } from './widget-days'

const RECENT_ATTEMPTS = 15
const DEADLINE_DAYS = 30
/** Treize semaines de jours notés : de quoi dessiner la régularité, pour le widget comme pour Jarvis. */
const REGULARITY_DAYS = 91

const humorLabels = ['aucun', 'léger', 'taquin'] as const
const demandLabels = ['', 'douce', 'normale', 'haute'] as const

/** Ton voulu par l'étudiant pour Jarvis : réglages et retours « Ça m'aide » / « Pas pour moi ». */
export const jarvisTone = (prefs: MascotPrefs, memory: MascotMemory) => ({
  humour: humorLabels[prefs.humor],
  exigence: demandLabels[prefs.demand],
  personnalite: ['', 'sobre', 'normale', 'expansive'][prefs.intensity],
  retours: memory.feedback,
})

export function buildDossier(ws: Workspace, now: Date, today: ISODate, tone?: ReturnType<typeof jarvisTone>, challenge: ChallengeId | null = null, voice: Voice | null = null, demand: Demand = 2) {
  const subjectName = (id: string | null) => ws.subjects.find((s) => s.id === id)?.name ?? null
  const chapterTitle = (id: string | null) => ws.chapters.find((c) => c.id === id)?.title ?? null
  const plan = buildDayPlan(ws, now)
  const day = (date: ISODate) =>
    slotsOn(date, ws.slots, ws.settings.weekAReference).map((s) => ({ debut: s.start, fin: s.end, quoi: s.title || slotKindLabels[s.kind], type: slotKindLabels[s.kind], matiere: subjectName(s.subjectId) }))
  const tomorrow = addDays(today, 1)
  const balance = balanceOf(ws, today)
  const about = aboutOf(ws)
  const form = formOn(about, today)
  const effort = effortOn(ws, today, demand)
  return {
    note: 'Faits notés dans Majorant. Une séance ou un exercice non noté n’y figure pas : l’absence de données ne prouve pas l’absence de travail. Les niveaux viennent des essais notés, jamais d’une auto-évaluation.',
    aujourdhui: today,
    /** Raconté par l'étudiant lui-même, dans l'application. */
    a_propos_de_lui: {
      prenom: about.name || null,
      forme_du_jour: form && formLabels[form],
      en_vacances_jusqu_au: onHoliday(about, today) ? about.holidayUntil : null,
      ce_qu_il_a_raconte: about.facts.map((f) => ({ sujet: questions[f.id as FactId]?.label ?? f.id, texte: f.text, le: f.date })),
    },
    ton_voulu: tone ?? null,
    semaine: { ...weekRecap(ws, today), jours_d_affilee: streak(ws, today), defi: weeklyChallenge(ws, today, challenge) },
    recompenses: earnedBadges(ws).map((b) => b.title),
    regularite: {
      jours_notes: [...notedDays(ws)].filter((d) => d > addDays(today, -REGULARITY_DAYS) && d <= today).sort(),
      serie: streak(ws, today),
      record: longestRun(notedDays(ws)),
    },
    programme_du_jour: {
      a_faire: plan.today.map((item) => ({ quoi: item.title, minutes: item.minutes, pourquoi: item.reason, matiere: subjectName(item.subjectId) })),
      minutes_prevues: plan.plannedMinutes,
      minutes_faites: plan.doneMinutes,
      minutes_disponibles: plan.capacityMinutes,
    },
    /** Null : rien n'est exigé aujourd'hui (jour difficile, épreuve, exigence douce, jour libre). */
    objectif_du_jour: effort.goal === 0 ? null : { minutes_visees: effort.goal, minutes_notees: effort.done, atteint: effort.held },
    widgets: { jours: widgetDays(ws, now, voice), progression: overallProgress(ws, today) },
    emploi_du_temps: { [today]: day(today), [tomorrow]: day(tomorrow) },
    echeances: ws.deadlines
      .filter((d) => d.date >= today && d.date <= addDays(today, DEADLINE_DAYS))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => ({ date: d.date, heure: d.time, quoi: d.title, type: deadlineKindLabels[d.kind], matiere: subjectName(d.subjectId), chapitres: d.chapterIds.map(chapterTitle).filter(Boolean), ...(d.knowledgeIds?.length ? { questions_de_cours: ws.knowledge.filter((k) => d.knowledgeIds!.includes(k.id)).map((k) => k.title) } : {}) })),
    equilibre_sur_7_jours: balance.share === null ? null : { cours: `${Math.round(balance.share * 100)} %`, vise: `${Math.round(balance.target * 100)} %`, avis: balanceAdvice[balance.state] },
    taches_ouvertes: ws.tasks
      .filter((t) => t.completedAt === null)
      .map((t) => ({ quoi: t.title, type: taskKindLabels[t.kind], pour_le: t.dueDate, prevue_le: t.plannedFor, minutes: t.estimatedMinutes, matiere: subjectName(t.subjectId) })),
    chapitres: ws.chapters
      .filter((c) => c.status !== 'a_venir' || ws.skills.some((s) => s.chapterId === c.id))
      .map((c) => {
        const mastery = chapterMastery(c.id, ws.skills, ws.attempts)
        return {
          matiere: subjectName(c.subjectId),
          titre: c.title,
          statut: chapterStatusLabels[c.status],
          maitrise: mastery === null ? null : `${Math.round(mastery * 100)} %`,
          maitrise_pct: mastery === null ? null : Math.round(mastery * 100),
          competences_maitrisees: ws.skills.filter((s) => s.chapterId === c.id && skillMastery(s.id, ws.attempts).level === MAX_LEVEL).length,
          competences: ws.skills
            .filter((s) => s.chapterId === c.id)
            .map((s) => {
              const m = skillMastery(s.id, ws.attempts)
              return { quoi: s.label, niveau: skillLevelLabels[m.level], essais: m.attempts.length, reste_a_prouver: m.missing }
            }),
        }
      }),
    essais_recents: [...ws.attempts]
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
      .slice(0, RECENT_ATTEMPTS)
      .map((a) => ({ date: a.date, chapitre: chapterTitle(a.chapterId), quoi: a.label, etape: a.stage, resultat: a.result, autonomie: a.autonomy, minutes: a.minutes, minutes_visees: a.targetMinutes })),
    erreurs_en_cours: ws.errors
      .map((e) => ({ e, phase: errorState(e, ws).phase }))
      .filter(({ phase }) => phase !== 'corrigee')
      .map(({ e, phase }) => ({ notee_le: e.createdAt, chapitre: chapterTitle(e.chapterId), type: errorCategoryLabels[e.category], quoi: e.description, etape: phase })),
  }
}

export type Dossier = ReturnType<typeof buildDossier>
