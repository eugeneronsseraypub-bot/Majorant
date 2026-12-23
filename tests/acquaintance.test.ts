/** Jarvis connaît l'étudiant par ce qu'il raconte, et parle de sa journée avec des faits. */
import { beforeEach, describe, expect, it } from 'vitest'
import { createBackup, deleteAllData, readBackup, restoreBackup } from '../src/backup/backup-service'
import { loadWorkspace, tellJarvis } from '../src/data/repositories'
import { relayReminderSchema } from '../src/domain/relay'
import { defaultSettings, type About, type Workspace } from '../src/domain/schema'
import { aboutOf, answered, classesOn, emptyAbout, forgotten, isDayOff, mergeAbout, nextQuestion } from '../src/pedagogy/acquaintance'
import { coachMessages, visitTimes } from '../src/planning/coach'
import { buildDossier } from '../src/planning/dossier'
import { buildDayPlan } from '../src/planning/engine'
import { eveningMessages } from '../src/planning/evening'
import { dailyWord, jokeFor, recapSentence } from '../src/planning/welcome'
import { cheerFor, spoken } from '../src/planning/word'
import { attempt, chapter, deadline, exercise, skill, slot, subject, task, workspace } from './factories'

// Mardi 22 décembre 2026.
const today = '2026-12-22'
const noon = new Date(`${today}T12:00:00`)
const about = (v: Partial<About> = {}): About => ({ ...emptyAbout, ...v })
const known = (v: Partial<About> = {}, ws: Partial<Workspace> = {}) => workspace({ ...ws, settings: { ...defaultSettings, about: about(v) } })
const course = () => ({
  subjects: [subject({ id: 's' })],
  chapters: [chapter({ id: 'c', title: 'Limites', status: 'en_cours' })],
  skills: ['k', 'l'].map((id) => skill({ id, label: `Compétence ${id}` })),
  exercises: ['k', 'l'].map((id) => exercise({ skillIds: [id] })),
})
const confided: Partial<About> = {
  name: 'Camille',
  facts: [{ id: 'but', text: 'une école d’aéronautique', date: '2026-12-01' }, { id: 'obstacle', text: 'mon téléphone', date: '2026-12-02' }, { id: 'pourquoi', text: 'comprendre le vol', date: '2026-12-03' }, { id: 'fierte', text: 'mon premier 18', date: '2026-12-04' }],
}

describe('faire connaissance', () => {
  it('demande le prénom, puis le but, puis la forme du jour, puis deux questions par jour, davantage s’il en redemande', () => {
    const ask = (a: About, day = today, more = 0) => nextQuestion(workspace({ slots: [slot({ weekday: 2 }), slot({ weekday: 3 })], settings: { ...defaultSettings, about: a } }), day, more)?.id ?? null
    let a = emptyAbout
    const order: (string | null)[] = []
    for (const text of ['Camille', 'une école', 'ca_va', 'comprendre', 'la fatigue']) {
      const id = ask(a)
      order.push(id)
      a = answered(a, id!, text, today)
    }
    expect(order).toEqual(['prenom', 'but', 'forme', 'pourquoi', 'obstacle'])
    expect([ask(a), ask(a, today, 1)]).toEqual([null, 'excuse'])
    // Le lendemain : la forme d'abord, puis la question suivante.
    expect(ask(a, '2026-12-23')).toBe('forme')
    expect(ask(answered(a, 'forme', 'stress', '2026-12-23'), '2026-12-23')).toBe('excuse')
  })

  it('n’insiste pas : une question passée ne revient pas avant deux semaines', () => {
    const passed = answered(emptyAbout, 'prenom', '', today)
    expect(nextQuestion(known(passed), today)?.id).toBe('but')
    expect(nextQuestion(known({ ...passed, facts: confided.facts }), '2027-01-05')?.id).toBe('prenom')
  })

  it('oublie une réponse, et l’étudiant peut la redonner', () => {
    const a = about(confided)
    expect(forgotten(a, 'but', today).facts.map((f) => f.id)).not.toContain('but')
    expect(forgotten(a, 'prenom', today).name).toBe('')
    expect(answered(a, 'but', 'médecine', today).facts.filter((f) => f.id === 'but')).toEqual([{ id: 'but', text: 'médecine', date: today }])
  })

  it('demande les vacances un jour sans cours, puis ignore l’emploi du temps jusqu’à leur fin', () => {
    const slots = [slot({ weekday: 1 }), slot({ weekday: 3, end: '17:00' })]
    const ws = known({ ...confided, days: [{ date: today, form: 'ca_va' }] }, { slots })
    expect(nextQuestion(ws, today)?.id).toBe('vacances')
    const holiday = known({ holidayUntil: '2027-01-03' }, { slots })
    expect(classesOn(holiday, '2026-12-23')).toEqual([])
    expect(classesOn(holiday, '2027-01-04')).toHaveLength(1)
    expect([isDayOff(holiday, '2026-12-23'), isDayOff(ws, '2026-12-23'), isDayOff(ws, today)]).toEqual([true, false, true])
    // Sans emploi du temps, un mardi est inconnu : Majorant ne prétend pas qu'il est libre.
    expect(isDayOff(workspace(), today)).toBe(false)
  })

  it('réunit deux appareils sans rien perdre', () => {
    const merged = mergeAbout(about({ facts: [{ id: 'but', text: 'nouveau', date: '2026-12-20' }] }), about({ ...confided, holidayUntil: '2027-01-03' }))
    expect(merged.name).toBe('Camille')
    expect(merged.holidayUntil).toBe('2027-01-03')
    expect(merged.facts.find((f) => f.id === 'but')?.text).toBe('nouveau')
    expect(merged.facts).toHaveLength(4)
  })
})

describe('sauvegarde', () => {
  beforeEach(deleteAllData)
  it('garde ce qui a été raconté, même en fusionnant dans une application neuve', async () => {
    await tellJarvis((a) => answered(a, 'prenom', 'Camille', today))
    await tellJarvis((a) => answered(a, 'but', 'une école', today))
    const file = await createBackup({ includeDocuments: false })
    await deleteAllData()
    await restoreBackup(await readBackup(file), 'fusionner')
    expect(aboutOf(await loadWorkspace())).toMatchObject({ name: 'Camille', facts: [{ id: 'but', text: 'une école' }] })
  })
})

describe('le mot du jour', () => {
  it('dit ce qui est fait, pour quand et dans quel but', () => {
    const ws = known(confided, {
      ...course(),
      deadlines: [deadline({ title: 'Khôlle de maths', kind: 'colle', date: '2027-01-10', chapterIds: ['c'] })],
      attempts: [attempt({ date: today, label: 'Exercice 4', minutes: 25 }), attempt({ date: today, stage: 'theorie', targetType: 'connaissance', label: 'Définition' })],
    })
    const word = dailyWord(ws, new Date(`${today}T19:00:00`), buildDayPlan({ ...ws, attempts: [] }, noon).today[0], false)
    expect(word.greeting).toBe('Bonsoir Camille !')
    expect(word.recap).toBe('Aujourd’hui, déjà : 1 exercice réussi sans aide (« Exercice 4 »), 1 point de cours récité (« Définition »), 25 min de travail.')
    expect(word.when).toBe('Pour « Khôlle de maths », dimanche 10 janvier, dans 19 jours.')
    expect(word.why).toMatch(/« Limites »\.$/)
  })

  it('ne prend pas l’absence de note pour une absence de travail', () => {
    const ws = known({}, { attempts: [attempt({ date: '2026-12-21', label: 'Signe local', stage: 'theorie' })] })
    expect(recapSentence(ws, today)).toBe('Hier : 1 point de cours récité (« Signe local »).')
    expect(dailyWord(workspace(), noon, undefined, false)).toMatchObject({ greeting: 'Bonjour !', when: null, why: null })
  })

  it('tient compte de la forme du jour et change de phrase au fil de la journée', () => {
    expect(cheerFor(known({ days: [{ date: today, form: 'a_plat' }] }), today)).toContain('Une seule chose')
    expect(cheerFor(known({ days: [{ date: '2026-12-21', form: 'a_plat' }] }), today)).not.toContain('à plat')
    expect(new Set([0, 1, 2].map((m) => cheerFor(known(confided), today, m))).size).toBe(3)
  })

  it('rappelle où on en était, sans deviner le reste', () => {
    const last = (date: string, more = {}) => known({}, { attempts: [attempt({ date, label: 'Signe local', stage: 'theorie', ...more })] })
    expect(recapSentence(workspace(), today)).toContain('premier souvenir')
    expect(recapSentence(last('2026-12-21', { result: 'partiel' }), today)).toBe('Hier : 1 point de cours récité (« Signe local »). Pas encore complet : on y retourne ?')
    expect(recapSentence(last('2026-12-18'), today)).toBe('Vendredi : 1 point de cours récité (« Signe local »). Si tu as travaillé depuis, raconte-moi.')
    expect(recapSentence(last('2026-12-01'), today)).toMatch(/^La dernière fois, le /)
    expect(recapSentence(last(today), today)).toContain('Aujourd’hui, déjà')
  })

  it('plaisante sur le chapitre en cours, varie, et se tait quand il faut', () => {
    const ws = known({}, course())
    const week = Array.from({ length: 7 }, (_, i) => [0, 1, 2].map((m) => jokeFor(ws, `2026-12-${String(6 + i).padStart(2, '0')}`, m, 1))).flat()
    expect(new Set(week).size).toBeGreaterThan(10)
    expect(week.some((j) => j?.includes('epsilon'))).toBe(true)
    expect(jokeFor(ws, today, 0, 0)).toBeNull()
    expect(jokeFor(known({ days: [{ date: today, form: 'stress' }] }, course()), today, 0, 2)).toBeNull()
    expect(jokeFor(ws, '2026-12-25', 0, 1)).toContain('Noël')
  })

  it('ne répète pas la même phrase d’un jour à l’autre, même en sachant peu de chose', () => {
    const ws = known({ name: 'Camille' }, { attempts: [attempt({ date: '2026-12-21', result: 'partiel', stage: 'theorie', label: 'Signe local' })] })
    const said = ['2026-12-22', '2026-12-23', '2026-12-24'].map((d) => [0, 1, 2].map((m) => cheerFor(ws, d, m)))
    for (const day of said) expect(new Set(day).size).toBe(3)
    expect(said[0]![0]).not.toBe(said[1]![0])
    expect(said[1]![0]).not.toBe(said[2]![0])
  })

  it('cite un titre de mission au milieu d’une phrase', () => {
    expect(spoken('Réciter : Signe local')).toBe('réciter « Signe local »')
    expect(spoken('DM de physique')).toBe('« DM de physique »')
  })
})

describe('des nouvelles dans la journée', () => {
  const coach = { morning: '07:00', nudge: true, review: '22:30' }
  const days = { slots: [slot({ weekday: 3, start: '08:00', end: '16:50' })] }

  it('passe deux fois les jours sans cours, une fois après les cours sinon', () => {
    const ws = known(confided, { ...course(), ...days })
    expect(visitTimes(ws, today, '20:00')).toEqual(['10:30', '15:00'])
    expect(visitTimes(ws, '2026-12-23', '20:00')).toEqual(['17:20'])
    expect(visitTimes(ws, '2026-12-23', '17:30')).toEqual([])
    const times = (c = {}) => coachMessages(ws, noon, '20:00', { ...coach, ...c }).filter((m) => m.date === today).map((m) => m.time)
    expect(times()).toEqual(['15:00', '20:10', '20:25', '20:45', '22:30'])
    expect(times({ visits: false })).toEqual(['20:10', '20:25', '20:45', '22:30'])
  })

  it('félicite au lieu de relancer quand du travail est noté', () => {
    const ws = known(confided, { ...course(), ...days, attempts: [attempt({ date: today, label: 'Exercice 4' })] })
    const [visit, review] = coachMessages(ws, noon, '20:00', coach, 1, { demand: 1 }).filter((m) => m.date === today)
    expect(visit).toMatchObject({ time: '15:00', title: '👏 Je vois que ça avance, Camille' })
    expect(visit!.text).toContain('Déjà noté aujourd’hui : 1 exercice réussi sans aide (« Exercice 4 »)')
    expect(review!.text).toContain('Aujourd’hui : 1 exercice réussi sans aide (« Exercice 4 »). C’est à toi, et ça reste.')
  })

  it('appelle par le prénom, sans jamais afficher de confidence sur l’écran verrouillé', () => {
    const ws = known({ ...confided, days: [{ date: today, form: 'stress' }] }, { ...course(), ...days, tasks: [task({ title: 'DM' })] })
    const morning = new Date(`${today}T06:00:00`)
    const messages = [...eveningMessages(ws, morning, '20:00'), ...coachMessages(ws, morning, '20:00', coach)]
    expect(messages.filter((m) => m.title.includes('Camille')).length).toBe(messages.length)
    const all = messages.map((m) => `${m.title}\n${m.text}`).join('\n')
    for (const secret of ['aéronautique', 'téléphone', 'comprendre le vol', 'premier 18', 'stress', 'à plat']) expect(all).not.toContain(secret)
  })

  it('reste dans ce que le relais accepte', () => {
    const ws = known({ ...confided, holidayUntil: '2027-01-03' }, course())
    const morning = new Date(`${today}T06:00:00`)
    const messages = [...eveningMessages(ws, morning, '20:00'), ...coachMessages(ws, morning, '20:00', coach)]
    expect(messages.length).toBeLessThanOrEqual(40)
    expect(messages.length).toBeGreaterThan(35)
    expect(relayReminderSchema.safeParse({ address: 'https://web.push.apple.com/x', p256dh: 'a'.repeat(87), auth: 'b'.repeat(22), time: '20:00', until: '2026-12-28', messages }).success).toBe(true)
  })
})

it('confie à Claude le prénom et ce qui a été raconté, avec les mots de l’étudiant', () => {
  const dossier = buildDossier(known({ ...confided, days: [{ date: today, form: 'a_plat' }] }), noon, today)
  expect(dossier.a_propos_de_lui).toMatchObject({ prenom: 'Camille', forme_du_jour: 'À plat', en_vacances_jusqu_au: null })
  expect(dossier.a_propos_de_lui.ce_qu_il_a_raconte[0]).toEqual({ sujet: 'Ton but', texte: 'une école d’aéronautique', le: '2026-12-01' })
})
