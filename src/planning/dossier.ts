/**
 * Dossier de l'étudiant pour Jarvis : ce que Claude lit avant de répondre ou d'écrire un message.
 * Aucun PDF, aucun contenu de cours : des faits notés dans Majorant, et rien d'autre.
 */
import { addDays, type ISODate } from '../domain/dates'
import { chapterStatusLabels, deadlineKindLabels, errorCategoryLabels, skillLevelLabels, skillRankLabels, slotKindLabels, taskKindLabels } from '../domain/labels'
import type { Workspace } from '../domain/schema'
import { errorState } from '../pedagogy/error-cycle'
import { earnedBadges, longestRun, notedDays, streak, weeklyChallenge, weekRecap, type ChallengeId, type MascotMemory, type MascotPrefs } from '../pedagogy/mascot'
import { chapterMastery, MAX_LEVEL, skillMastery } from '../pedagogy/mastery'
import { WANTED_LEVEL } from '../pedagogy/method'
import { chapterFocus } from '../pedagogy/priority'
import { balanceAdvice, balanceOf } from './balance'
import { homeCards, subjectChoices } from './day-list'
import { effortOn, type Demand } from './drive'
import { buildDayPlan, focusOf, type WorkItem } from './engine'
import { habitsOf, messageEffects, reasonLabels, triedLines } from './habits'
import { aboutOf, formLabels, formOn, onHoliday, questions, type FactId } from '../pedagogy/acquaintance'
import { pathwayOf } from './pathway'
import { slotsOn } from './timetable'
import type { Voice } from './voice'
import { overallProgress, widgetDays } from './widget-days'

const RECENT_ATTEMPTS = 15
const WAITING_ITEMS = 10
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

export function buildDossier(ws: Workspace, now: Date, today: ISODate, tone?: ReturnType<typeof jarvisTone>, challenge: ChallengeId | null = null, voice: Voice | null = null, demand: Demand = 2, learn = true) {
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
  const listed = (item: WorkItem) => ({
    quoi: item.title, ...(item.detail && { competence: item.detail }), ...(item.source === 'practice' && { chapitre: chapterTitle(item.refId) }),
    minutes: item.minutes, pourquoi: item.reason, matiere: subjectName(item.subjectId),
  })
  return {
    note: 'Faits notés dans Majorant. Une séance ou un exercice non noté n’y figure pas : l’absence de données ne prouve pas l’absence de travail. Les niveaux viennent des essais notés, jamais d’une auto-évaluation.',
    aujourdhui: today,
    /** Raconté par l'étudiant lui-même, dans l'application. */
    a_propos_de_lui: {
      prenom: about.name || null,
      forme_du_jour: form && formLabels[form],
      en_vacances_jusqu_au: onHoliday(about, today) ? about.holidayUntil : null,
      ce_qu_il_a_raconte: about.facts.map((f) => ({ sujet: questions[f.id as FactId]?.label ?? f.question ?? f.id, texte: f.text, le: f.date })),
    },
    ce_que_montrent_ses_actes: learn ? learned(ws, now, today) : null,
    portrait: portraitOf(ws),
    ton_voulu: tone ?? null,
    niveau_voulu: WANTED_LEVEL,
    semaine: { ...weekRecap(ws, today), jours_d_affilee: streak(ws, today), defi: weeklyChallenge(ws, today, challenge) },
    recompenses: earnedBadges(ws).map((b) => b.title),
    regularite: {
      jours_notes: [...notedDays(ws)].filter((d) => d > addDays(today, -REGULARITY_DAYS) && d <= today).sort(),
      serie: streak(ws, today),
      record: longestRun(notedDays(ws)),
    },
    /** Ce que l'étudiant voit à l'accueil : une chose par matière, la première en haut. */
    accueil: homeCards(ws, now).flatMap(({ items: [item] }) => (item ? [listed(item)] : [])),
    /** Sa liste entière, dans la page « Toute ma liste », dans cet ordre et avec ces titres. */
    programme_du_jour: {
      matiere_choisie: subjectName(focusOf(ws, today)),
      /** Ce que l'étudiant verra en premier s'il choisit cette matière. */
      premier_si_matiere_choisie: subjectChoices(ws, plan, today).flatMap(({ id, name }) => {
        const [first] = buildDayPlan({ ...ws, settings: { ...ws.settings, focus: { date: today, subjectId: id } } }, now).today
        return first?.subjectId === id ? [{ ...listed(first), matiere: name }] : []
      }),
      a_faire: plan.today.map(listed),
      peut_attendre: plan.later.slice(0, WAITING_ITEMS).map(listed),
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
    /** Point de départ dit par l'étudiant, matière par matière : il est en cours d'année, pas au début. */
    parcours: {
      note: 'Chapitres « connus » : il dit bien les connaître. Ne propose pas de les réapprendre, et ne dis pas non plus qu’il les maîtrise : ce n’est pas prouvé. Un exercice difficile y revient de temps en temps. Le travail suit « au_programme », puis « ensuite », dans l’ordre.',
      matieres: ws.subjects.map((s) => pathwayOf(ws, s, today)).filter((p) => p.known.length + p.open.length + p.waiting.length + p.ahead.length > 0).map((p) => ({
        matiere: p.subject.name,
        connus: p.known.map((c) => c.title),
        au_programme: p.open.map((c) => c.title),
        ensuite: p.waiting.map((c) => c.title),
        pas_encore_commences: p.ahead.map((c) => c.title),
      })),
    },
    chapitres: ws.chapters
      .filter((c) => c.status !== 'a_venir' || ws.skills.some((s) => s.chapterId === c.id))
      .map((c) => {
        const mastery = chapterMastery(c, ws.skills, ws.attempts)
        const focus = chapterFocus(ws, c.id)
        return {
          matiere: subjectName(c.subjectId),
          titre: c.title,
          statut: chapterStatusLabels[c.status],
          maitrise: mastery === null ? null : `${Math.round(mastery * 100)} %`,
          maitrise_pct: mastery === null ? null : Math.round(mastery * 100),
          competences_maitrisees: ws.skills.filter((s) => s.chapterId === c.id && skillMastery(s.id, ws.attempts).level === MAX_LEVEL).length,
          /** Chapitre trié d'après ses DS et ses TD : l'utile et le bonus attendent que l'essentiel soit solide. */
          ...(focus && { tri: { essentiels: focus.essentials.length, essentiels_solides: focus.solid, epreuve_finale: focus.final && { cachee: 'cachée jusqu’à ce que l’essentiel soit solide', ouverte: 'à faire maintenant, seul et au chrono', faite: 'faite' }[focus.final.state] } }),
          // Chapitre connu : seulement ce qui a été testé, sinon la liste ferait croire que tout reste à faire.
          competences: ws.skills
            .filter((s) => s.chapterId === c.id && (c.status !== 'connu' || skillMastery(s.id, ws.attempts).level > 0))
            .map((s) => {
              const m = skillMastery(s.id, ws.attempts)
              return { quoi: s.label, ...(s.rank && { rang: skillRankLabels[s.rank].toLowerCase() }), ...(s.serves && { sert_a: s.serves }), niveau: skillLevelLabels[m.level], essais: m.attempts.length, reste_a_prouver: m.missing }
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

const KNOWN_LINES = 8
/** Ce que Jarvis a observé dans l'application : habitudes assez répétées, et effet de ses phrases. */
function learned(ws: Workspace, now: Date, today: ISODate) {
  const said = triedLines(ws, now.getTime()).filter((t) => t.text !== '')
  const lines = (worked: boolean) => [...new Set(said.filter((t) => t.worked === worked).map((t) => t.text).reverse())].slice(0, KNOWN_LINES)
  const working = lines(true)
  return {
    note: 'Observé dans Majorant seulement. « Sans effet » veut dire : rien de noté dans la demi-heure, ou il a arrêté quand même. Il a pu travailler sans le noter.',
    habitudes: habitsOf(ws, today).map((h) => ({ constat: h.text, sur_quoi: h.basis })),
    messages: messageEffects(ws).map((e) => ({ moment: e.slot, recus: e.sent, suivis_d_un_depart: e.followed })),
    phrases_qui_l_ont_remis_au_travail: working,
    phrases_sans_effet: lines(false).filter((text) => !working.includes(text)),
    raisons_d_arret: ws.signals.filter((s) => s.kind === 'raison' && s.reason !== null).slice(-10).map((s) => ({ le: s.date, raison: reasonLabels[s.reason!] })),
  }
}

/** Dernier portrait écrit par Claude, avec l'avis de l'étudiant. */
function portraitOf(ws: Workspace) {
  const { portrait, refused, path } = aboutOf(ws)
  if (!portrait && !refused?.length) return null
  return {
    ecrit_le: portrait?.date ?? null,
    traits: (portrait?.traits ?? []).map((t) => ({ theme: t.theme, texte: t.text, preuve: t.proof, confiance: t.trust, confirme_par_lui: t.confirmed })),
    comment_lui_parler: portrait?.talk ?? null,
    refuses_par_lui: (refused ?? []).map((r) => ({ faux: r.text, vrai: r.truth || null })),
    evolution: path ?? [],
  }
}

export type Dossier = ReturnType<typeof buildDossier>
