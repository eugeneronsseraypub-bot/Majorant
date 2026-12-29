/** Parcours : partir de là où l'étudiant en est vraiment, avancer dans l'ordre, ne pas perdre l'ancien. */
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/data/db'
import { addDays, daysBetween } from '../src/domain/dates'
import { defaultSettings, type Attempt, type Chapter, type Exercise, type Workspace } from '../src/domain/schema'
import { masteryAt } from '../src/pedagogy/history'
import { chapterMastery, skillGaps, skillMastery, subjectMastery } from '../src/pedagogy/mastery'
import { setChapterStatus, setPathway } from '../src/pedagogy/review-service'
import { buildDayPlan, buildWorkItems } from '../src/planning/engine'
import { launchTarget } from '../src/planning/launch'
import { challengeOf, isUnplaced, openChapters, pathwayChanges, pathwayOf, reminderOf } from '../src/planning/pathway'
import { chapterPaces, trainingOf } from '../src/planning/training'
import { threadOf } from '../src/relay/threads'
import { attempt, chapter, deadline, exercise, knowledge, skill, subject, workspace } from './factories'

const today = '2027-01-05'
const evening = (date: string) => new Date(`${date}T14:00:00`)
const stages: Exercise['stage'][] = ['application', 'intermediaire', 'difficile']

/** Matière dont chaque chapitre a trois compétences, trois exercices par compétence et un point de cours chacune. */
function course(subjectId: string, statuses: Chapter['status'][], weight = 5): Workspace {
  const ids = statuses.map((_, i) => `${subjectId}${i + 1}`)
  const each = ids.flatMap((id) => [0, 1, 2].map((k) => ({ id, k: `${id}-${k}` })))
  return workspace({
    subjects: [subject({ id: subjectId, name: subjectId, weight })],
    chapters: ids.map((id, i) => chapter({ id, subjectId, title: `Chapitre ${id}`, order: i + 1, status: statuses[i]! })),
    skills: each.map(({ id, k }) => skill({ id: `k-${k}`, chapterId: id, knowledgeIds: [`n-${k}`] })),
    knowledge: each.map(({ id, k }) => knowledge({ id: `n-${k}`, chapterId: id })),
    exercises: each.flatMap(({ id, k }) => stages.map((stage) => exercise({ id: `x-${k}-${stage}`, chapterId: id, stage, skillIds: [`k-${k}`], targetMinutes: 15 }))),
  })
}
const both = (a: Workspace, b: Workspace): Workspace =>
  workspace({ subjects: [...a.subjects, ...b.subjects], chapters: [...a.chapters, ...b.chapters], skills: [...a.skills, ...b.skills], knowledge: [...a.knowledge, ...b.knowledge], exercises: [...a.exercises, ...b.exercises] })
const tryAll = (ws: Workspace, chapterId: string, date: string, v: Partial<Attempt> = {}): Attempt[] =>
  ws.skills.filter((s) => s.chapterId === chapterId).map((s) => attempt({ chapterId, skillIds: [s.id], date, ...v }))
const items = (ws: Workspace, date = today) => trainingOf(ws, date, () => 0).items
const reminders = (ws: Workspace, date = today) => items(ws, date).filter((i) => i.key.startsWith('reminder:'))

describe('ce qui s’ouvre', () => {
  it('ouvre deux chapitres à la fois, dans l’ordre, et rien de connu ni de pas encore vu', () => {
    const ws = course('m', ['connu', 'connu', 'en_cours', 'en_cours', 'en_cours', 'a_venir'])
    expect([...openChapters(ws, today)]).toEqual(['m3', 'm4'])
    const path = pathwayOf(ws, ws.subjects[0]!, today)
    expect([path.known, path.open, path.waiting, path.ahead].map((list) => list.map((c) => c.id))).toEqual([['m1', 'm2'], ['m3', 'm4'], ['m5'], ['m6']])
    expect(new Set(items(ws).filter((i) => i.skillId).map((i) => i.refId))).toEqual(new Set(['m3', 'm4']))
    expect(chapterPaces(ws, today).map((p) => [p.chapter.id, p.waiting])).toEqual([['m3', false], ['m4', false], ['m5', true]])
  })
  it('passe à la suite quand chaque compétence a été essayée, même ratée', () => {
    const ws = course('m', ['en_cours', 'en_cours', 'en_cours'])
    const failed = { ...ws, attempts: tryAll(ws, 'm1', addDays(today, -1), { result: 'echec' }) }
    // Le premier chapitre reste au programme pour ses échecs, le troisième s'ouvre.
    expect([...openChapters(failed, today)]).toEqual(['m1', 'm2', 'm3'])
    expect(items(failed)[0]).toMatchObject({ reason: 'Échec à rattraper' })
  })
  it('n’attend pas une compétence sans exercice', () => {
    const ws = course('m', ['en_cours', 'en_cours', 'en_cours'])
    const bare = { ...ws, exercises: ws.exercises.filter((e) => e.chapterId !== 'm1') }
    expect(openChapters(bare, today).has('m3')).toBe(true)
  })
  it('ouvre d’avance un chapitre au programme d’une épreuve', () => {
    const ws = { ...course('m', ['en_cours', 'en_cours', 'en_cours']), deadlines: [deadline({ date: addDays(today, 12), chapterIds: ['m3'] })] }
    expect(openChapters(ws, today).has('m3')).toBe(true)
  })
  it('garde deux chapitres par matière, pas en tout', () => {
    const ws = both(course('m', ['en_cours', 'en_cours', 'en_cours']), course('p', ['connu', 'en_cours', 'en_cours', 'en_cours']))
    expect([...openChapters(ws, today)]).toEqual(['m1', 'm2', 'p2', 'p3'])
  })
})

describe('une journée bien remplie', () => {
  const at = (minutes: number) => ({ ...defaultSettings, weekdayMinutes: minutes, weekendMinutes: minutes })
  const ws = { ...course('m', ['en_cours', 'en_cours', 'en_cours']), settings: at(180) }
  it('commence par le chapitre le plus ancien, puis alterne', () => {
    // Le chapitre 2 a l'exercice le plus court : à égalité, c'est pourtant l'ordre du cours qui décide.
    const short = { ...ws, exercises: ws.exercises.map((e) => (e.chapterId === 'm2' ? { ...e, targetMinutes: 5 } : e)) }
    expect(items(short).filter((i) => i.skillId).slice(0, 2).map((i) => i.refId)).toEqual(['m1', 'm2'])
  })
  it('avance plus vite que le rythme minimal tant qu’il reste du temps avant l’objectif', () => {
    const chapters = (minutes: number) => buildDayPlan({ ...ws, settings: at(minutes) }, evening(today)).today.filter((i) => i.skillId).map((i) => i.refId)
    // Rythme minimal : un exercice par chapitre. Avec du temps, toutes les compétences ouvertes, sans doublon ni chapitre fermé.
    expect(items(ws).filter((i) => i.skillId)).toHaveLength(2)
    expect(chapters(180).sort()).toEqual(['m1', 'm1', 'm1', 'm2', 'm2', 'm2'])
    expect(chapters(45)).toEqual(['m1', 'm2'])
    const plan = buildDayPlan(ws, evening(today))
    expect(new Set(plan.today.map((i) => i.key)).size).toBe(plan.today.length)
    expect(plan.plannedMinutes).toBeLessThanOrEqual(plan.capacityMinutes)
  })
  it('n’ajoute rien une fois l’objectif atteint', () => {
    const done = { ...ws, attempts: [attempt({ chapterId: 'm1', skillIds: ['k-m1-0'], date: today, minutes: 180 })] }
    expect(buildDayPlan(done, evening(today)).today).toEqual([])
  })
})

describe('chapitres connus', () => {
  const ws = course('m', ['connu', 'connu', 'en_cours', 'en_cours'])
  it('ne les fait ni réapprendre ni réciter', () => {
    const { items: all, recall } = trainingOf(ws, today, () => 0)
    expect(all.filter((i) => i.skillId).some((i) => /k-m[12]/.test(i.skillId!))).toBe(false)
    expect(recall.some((k) => ['m1', 'm2'].includes(k.chapterId))).toBe(false)
    expect(buildWorkItems({ ...ws, chapters: ws.chapters.map((c) => ({ ...c, nextReviewOn: c.status === 'connu' ? null : c.nextReviewOn })) }, today).some((i) => i.source === 'chapter-review')).toBe(false)
  })
  it('y glisse un exercice difficile tous les trois jours, en commençant par le plus délaissé', () => {
    const [first] = reminders(ws)
    expect(first).toMatchObject({ exerciseId: expect.stringMatching(/^x-m1-\d-difficile$/), title: ws.exercises.find((e) => e.id === first!.exerciseId)!.title, reason: 'Pour ne pas rouiller : Chapitre m1', mandatory: false })
    const done = { ...ws, attempts: [attempt({ chapterId: 'm1', targetId: first!.exerciseId!, skillIds: ['k-m1-0'], stage: 'difficile', date: today })] }
    expect(reminders(done)).toEqual([])
    expect(reminders(done, addDays(today, 2))).toEqual([])
    expect(reminders(done, addDays(today, 3))).toMatchObject([{ reason: 'Pour ne pas rouiller : Chapitre m2' }])
  })
  it('alterne les matières', () => {
    const mixed = both(ws, course('p', ['connu', 'en_cours'], 4))
    const done = { ...mixed, attempts: [attempt({ chapterId: 'm1', skillIds: ['k-m1-0'], date: today })] }
    expect(reminderOf(mixed, today)?.chapter.id).toBe('m1')
    expect(reminderOf(done, addDays(today, 3))?.chapter.id).toBe('p1')
  })
  it('en propose un par jour quand une épreuve proche les interroge', () => {
    const exam = { ...ws, deadlines: [deadline({ title: 'DS 4', date: addDays(today, 5), chapterIds: ['m2'] })], attempts: [attempt({ chapterId: 'm1', skillIds: ['k-m1-0'], date: addDays(today, -1) })] }
    expect(reminders(exam)).toMatchObject([{ refId: 'm2', reason: expect.stringContaining('DS 4') }])
  })
  it('rouvre la compétence ratée, et elle seule, jusqu’à ce qu’elle soit rattrapée', () => {
    const failed = attempt({ chapterId: 'm1', skillIds: ['k-m1-0'], stage: 'difficile', result: 'echec', date: addDays(today, -1) })
    expect(items({ ...ws, attempts: [failed] }).filter((i) => /k-m1/.test(i.skillId ?? ''))).toMatchObject([{ skillId: 'k-m1-0', reason: 'Échec à rattraper' }])
    const fixed = attempt({ chapterId: 'm1', skillIds: ['k-m1-0'], stage: 'difficile', date: addDays(today, -1) })
    expect(items({ ...ws, attempts: [failed, fixed] }).filter((i) => /k-m1/.test(i.skillId ?? ''))).toEqual([])
  })
  it('n’a aucun rappel sans chapitre connu', () => {
    expect(reminderOf(course('m', ['en_cours', 'termine']), today)).toBeNull()
  })
  it('compte pour ce qui a été testé, ni 0 ni 100 %', () => {
    const learnt = { ...ws, attempts: tryAll(ws, 'm3', today) }
    const reference = subjectMastery('m', learnt.chapters.filter((c) => c.status !== 'connu'), learnt.skills, learnt.attempts)
    expect(subjectMastery('m', learnt.chapters, learnt.skills, learnt.attempts)).toBe(reference)
    expect(masteryAt(learnt, today)).toBe(reference)
    // Un rappel réussi : la compétence reste « partielle », le chapitre n'affiche que ce qui est testé.
    const one = [attempt({ chapterId: 'm1', skillIds: ['k-m1-0'], stage: 'difficile', date: today })]
    expect(skillMastery('k-m1-0', one).level).toBe(2)
    expect(chapterMastery(ws.chapters[0]!, ws.skills, one)).toBe(0.5)
    expect(chapterMastery({ id: 'm1', status: 'en_cours' }, ws.skills, one)).toBeCloseTo(1 / 6)
    expect(skillGaps({ ...ws, attempts: one })).toEqual([])
  })
  it('s’ouvre sur l’exercice annoncé, avec sa propre discussion', () => {
    const [item] = reminders(ws)
    expect(launchTarget(ws, item!, today)).toMatchObject({ key: `exercise:${item!.exerciseId}`, minutes: 15, back: '/' })
    expect(threadOf(item!)).toBe(`exercice:${item!.exerciseId}`)
  })
})

describe('annales et hors programme', () => {
  const base = course('m', ['en_cours', 'a_venir'], 2)
  const annale = exercise({ id: 'annale', title: 'DS 5, exercice 2', chapterId: 'm1', skillIds: ['k-m1-0'], stage: 'transversal', origin: 'genere', transcribed: true, serves: 'Tombé au DS 5' })
  const beyond = exercise({ id: 'hors', title: 'Hors programme : un théorème', chapterId: 'm1', skillIds: ['k-m1-0', 'k-m1-1'], stage: 'transversal', origin: 'genere' })
  const won = (skillId: string, ago: number, v: Partial<Attempt> = {}) => attempt({ chapterId: 'm1', targetId: `gagne-${skillId}-${ago}`, skillIds: [skillId], stage: 'intermediaire', date: addDays(today, -ago), ...v })
  const ws = { ...base, exercises: [...base.exercises, beyond, annale] }
  const challenged = (attempts: Attempt[], date = today) => challengeOf({ ...ws, attempts }, date)?.exercise.id ?? null
  const played = (id: string, date: string) => attempt({ chapterId: 'm1', targetId: id, skillIds: ['k-m1-0'], stage: 'transversal', date })

  it('attend que chaque compétence demandée ait été réussie seul, au niveau intermédiaire', () => {
    expect(challenged([])).toBeNull()
    expect(challenged([won('k-m1-0', 1, { stage: 'application' })])).toBeNull()
    expect(challenged([won('k-m1-0', 1, { autonomy: 'indice' })])).toBeNull()
    expect(challenged([won('k-m1-0', 1)])).toBe('annale')
    // Il manque encore une compétence au hors programme.
    expect(challenged([won('k-m1-0', 5), played('annale', addDays(today, -4))])).toBeNull()
    expect(challenged([won('k-m1-0', 5), won('k-m1-1', 5), played('annale', addDays(today, -4))])).toBe('hors')
  })
  it('revient tous les deux jours, et chaque jour avant une épreuve', () => {
    const attempts = [won('k-m1-0', 5), won('k-m1-1', 5), played('annale', addDays(today, -1))]
    expect([challenged(attempts), challenged(attempts, addDays(today, 1))]).toEqual([null, 'hors'])
    const exam = { ...ws, attempts, deadlines: [deadline({ date: addDays(today, 5), chapterIds: ['m1'] })] }
    expect(challengeOf(exam, today)?.exercise.id).toBe('hors')
  })
  it('se place dans la liste du jour, une seule fois, avec ce à quoi elle sert', () => {
    const list = items({ ...ws, attempts: [won('k-m1-0', 1), won('k-m1-1', 1)] })
    expect(list.filter((i) => i.exerciseId === 'annale')).toMatchObject([{ key: 'challenge:annale', title: 'DS 5, exercice 2', reason: 'Tombé au DS 5', mandatory: false }])
  })
  it('laisse tranquille un chapitre à venir, et reprend une annale d’un chapitre connu quand rien d’autre n’est prêt', () => {
    const as = (status: Chapter['status'], attempts: Attempt[] = []) => ({ ...ws, attempts, chapters: ws.chapters.map((c) => ({ ...c, status })) })
    expect(challengeOf(as('a_venir', [won('k-m1-0', 1)]), today)).toBeNull()
    expect(challengeOf(as('connu'), today)?.exercise.id).toBe('annale')
    // Le hors programme d'un chapitre connu attend qu'on le demande.
    expect(challengeOf(as('connu', [played('annale', addDays(today, -4))]), today)).toBeNull()
    // Un exercice de TD n'est pas une annale.
    const td = { ...annale, title: 'TD 5, exercice 2' }
    expect(challengeOf({ ...as('connu'), exercises: [...base.exercises, td] }, today)).toBeNull()
    // Elle tient lieu de rappel ce jour-là.
    expect(items(as('connu')).map((i) => i.key)).toEqual(['challenge:annale'])
    const mixed = both(as('connu'), course('p', ['en_cours'], 5))
    const own = exercise({ id: 'actuel', title: 'DS 6, exercice 1', chapterId: 'p1', skillIds: ['k-p1-0'], stage: 'transversal', origin: 'genere' })
    const now = { ...mixed, exercises: [...mixed.exercises, own], attempts: [attempt({ chapterId: 'p1', targetId: 'x', skillIds: ['k-p1-0'], stage: 'intermediaire', date: addDays(today, -1) })] }
    expect(challengeOf(now, today)?.exercise.id).toBe('actuel')
  })
})

it('avance de chapitre en chapitre pendant des semaines, sans tourner en rond ni perdre l’ancien', () => {
  let ws = both(course('m', ['connu', 'connu', 'connu', 'en_cours', 'en_cours', 'en_cours', 'en_cours']), course('p', ['connu', 'connu', 'en_cours', 'en_cours', 'en_cours'], 4))
  const reminded: { date: string; chapterId: string }[] = []
  const reached = new Map<string, number>()
  for (let day = 0; day < 28; day++) {
    const date = addDays(today, day)
    for (const id of openChapters(ws, date)) if (!reached.has(id)) reached.set(id, day)
    for (const item of buildDayPlan(ws, evening(date)).today) {
      const own = item.exerciseId ? ws.exercises.find((e) => e.id === item.exerciseId)! : ws.exercises.filter((e) => item.skillId && e.skillIds.includes(item.skillId)).sort((a, b) => ws.attempts.filter((x) => x.targetId === a.id).length - ws.attempts.filter((x) => x.targetId === b.id).length)[0]
      if (!own) continue
      if (item.key.startsWith('reminder:')) reminded.push({ date, chapterId: own.chapterId })
      // Un essai sur quatre échoue : l'avancée ne doit pas s'arrêter pour autant.
      ws = { ...ws, attempts: [...ws.attempts, attempt({ targetId: own.id, chapterId: own.chapterId, skillIds: own.skillIds, stage: own.stage, date, result: ws.attempts.length % 4 === 3 ? 'echec' : 'reussi' })] }
    }
  }
  expect([...reached.keys()].sort()).toEqual(['m4', 'm5', 'm6', 'm7', 'p3', 'p4', 'p5'])
  expect(Math.max(...reached.values())).toBeLessThan(14)
  // Chaque chapitre connu est revenu, sans jamais envahir : trois jours au moins entre deux rappels.
  expect(new Set(reminded.map((r) => r.chapterId))).toEqual(new Set(['m1', 'm2', 'm3', 'p1', 'p2']))
  expect(reminded.slice(1).every((r, i) => daysBetween(reminded[i]!.date, r.date) >= 3)).toBe(true)
})

describe('dire où on en est', () => {
  const ws = course('m', ['a_venir', 'a_venir', 'en_cours', 'a_venir', 'a_venir'])
  const statuses = (from: string | null, to: string) => {
    const changes = new Map(pathwayChanges(ws.chapters, { from, to }).map((c) => [c.chapter.id, c.status]))
    return ws.chapters.map((c) => changes.get(c.id) ?? c.status)
  }
  it('déduit l’avancement de chaque chapitre', () => {
    expect(statuses('m3', 'm4')).toEqual(['connu', 'connu', 'en_cours', 'en_cours', 'a_venir'])
    expect(statuses('m1', 'm5')).toEqual(Array(5).fill('en_cours'))
    expect(statuses(null, 'm4')).toEqual(['connu', 'connu', 'connu', 'connu', 'a_venir'])
    // Un dernier chapitre vu placé avant le premier à apprendre : on garde au moins celui-là.
    expect(statuses('m4', 'm2')).toEqual(['connu', 'connu', 'connu', 'en_cours', 'a_venir'])
    expect(statuses('inconnu', 'm4')).toEqual(ws.chapters.map((c) => c.status))
  })
  it('remarque une matière dont Jarvis ne connaît pas le départ', () => {
    const at = (statuses: Chapter['status'][]) => {
      const own = course('m', statuses)
      return isUnplaced(pathwayOf(own, own.subjects[0]!, today), own)
    }
    expect(at(['a_venir', 'a_venir'])).toBe(true)
    expect(at(['connu', 'a_venir'])).toBe(false)
    expect(isUnplaced({ subject: ws.subjects[0]!, known: [], open: [], waiting: [], ahead: ws.chapters }, { skills: [] })).toBe(false)
  })
})

describe('enregistrement', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()))
  })
  it('ne touche ni aux essais ni aux niveaux, et arrête les révisions d’un chapitre connu', async () => {
    const ws = course('m', ['termine', 'a_venir', 'a_venir'])
    await db.chapters.bulkAdd(ws.chapters.map((c, i) => (i === 0 ? { ...c, nextReviewOn: today, reviewStage: 2 } : c)))
    await db.attempts.add(attempt({ id: 'essai', chapterId: 'm1' }))
    expect(await setPathway('m', { from: 'm2', to: 'm3' }, today)).toBe(3)
    expect((await db.chapters.orderBy('id').toArray()).map((c) => [c.status, c.nextReviewOn, c.reviewStage])).toEqual([['connu', null, 2], ['en_cours', null, 0], ['en_cours', null, 0]])
    expect(await db.attempts.count()).toBe(1)
    // Rien à changer : rien n'est réécrit.
    expect(await setPathway('m', { from: 'm2', to: 'm3' }, today)).toBe(0)
  })
  it('garde un choix plus récent que la demande reçue', async () => {
    const ws = course('m', ['a_venir', 'a_venir'])
    await db.chapters.bulkAdd(ws.chapters)
    await setChapterStatus((await db.chapters.get('m1'))!, 'en_cours', today)
    expect(await setPathway('m', { from: null, to: 'm2' }, today, '2026-06-01T00:00:00.000Z')).toBe(1)
    expect((await db.chapters.orderBy('id').toArray()).map((c) => c.status)).toEqual(['en_cours', 'connu'])
  })
})
