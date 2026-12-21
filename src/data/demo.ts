/**
 * Données de démonstration. Chaque enregistrement porte `demo: true`, ce qui permet
 * de les signaler à l'écran et de les effacer sans toucher aux données réelles.
 */
import { addDays, type ISODate } from '../domain/dates'
import type { Attempt, Chapter, Deadline, Entity, ErrorEntry, Exercise, Knowledge, NewEntity, Skill, Slot, Subject, Task } from '../domain/schema'
import { linkedTables, pcsiSubjects, repairReferences } from './commands'
import { db, entityTables } from './db'
import { createId } from './id'

export async function loadDemo(today: ISODate): Promise<void> {
  const now = new Date().toISOString()
  const make = <T extends Entity>(input: NewEntity<T>): T =>
    ({ ...input, id: createId(), createdAt: now, updatedAt: now, demo: true }) as unknown as T

  const subjects = pcsiSubjects.map((s) => make<Subject>(s))
  const [maths, physique, chimie, si, info, francais, anglais] = subjects.map((s) => s.id) as [
    string, string, string, string, string, string, string,
  ]

  const chapter = (subjectId: string, order: number, title: string, status: Chapter['status'], reviewIn: number | null) =>
    make<Chapter>({
      subjectId,
      order,
      title,
      status,
      notes: '',
      reviewStage: reviewIn === null ? 0 : 1,
      nextReviewOn: reviewIn === null ? null : addDays(today, reviewIn),
    })
  const suites = chapter(maths, 1, 'Suites réelles', 'termine', 0)
  const limites = chapter(maths, 2, 'Limites et continuité', 'en_cours', 3)
  const matrices = chapter(maths, 3, 'Calcul matriciel', 'a_venir', null)
  const oscillateurs = chapter(physique, 1, 'Oscillateur harmonique', 'termine', -1)
  const electrocinetique = chapter(physique, 2, 'Circuits du premier ordre', 'en_cours', null)
  const cinetique = chapter(chimie, 1, 'Cinétique chimique', 'en_cours', 5)
  const chapters = [suites, limites, matrices, oscillateurs, electrocinetique, cinetique]

  const skill = (chapterId: string, label: string, level: number) =>
    make<Skill>({ chapterId, label, level, assessedAt: level > 0 ? now : null, knowledgeIds: [] })
  const skills = [
    skill(suites.id, 'Étudier une suite récurrente u(n+1) = f(u(n))', 2),
    skill(suites.id, 'Démontrer que deux suites sont adjacentes', 3),
    skill(suites.id, 'Manipuler les équivalents', 1),
    skill(limites.id, 'Appliquer le théorème des valeurs intermédiaires', 2),
    skill(limites.id, 'Lever une forme indéterminée', 1),
    skill(oscillateurs.id, 'Établir l’équation différentielle d’un ressort', 4),
    skill(oscillateurs.id, 'Exploiter la conservation de l’énergie', 2),
    skill(cinetique.id, 'Déterminer un ordre par la méthode intégrale', 2),
  ]

  const [recurrence, adjacentes, equivalents, tvi, formes, ressort, energie] = skills as [Skill, Skill, Skill, Skill, Skill, Skill, Skill, Skill]

  const know = (chapterId: string, kind: Knowledge['kind'], title: string, content = '') =>
    make<Knowledge>({ chapterId, kind, title, content, origin: 'personnel', documentId: null, page: null })
  const convergence = know(suites.id, 'definition', 'Suite convergente', '(u(n)) converge vers l si, pour tout ε > 0, il existe un rang N tel que, pour tout n ≥ N, |u(n) − l| ≤ ε.')
  const monotone = know(suites.id, 'theoreme', 'Théorème de la limite monotone', 'Toute suite réelle croissante et majorée converge. Toute suite réelle croissante et non majorée tend vers +∞.')
  const unicite = know(suites.id, 'demonstration', 'Unicité de la limite', 'Par l’absurde : si l ≠ l’, prendre ε = |l − l’| / 3 et appliquer l’inégalité triangulaire à partir du plus grand des deux rangs.')
  const conservation = know(oscillateurs.id, 'theoreme', 'Conservation de l’énergie mécanique')
  const adjacency = know(suites.id, 'definition', 'Suites adjacentes', 'L’une est croissante, l’autre décroissante, et leur différence tend vers 0.')
  adjacentes.knowledgeIds = [convergence.id, adjacency.id]
  const knowledge = [
    convergence, monotone, unicite, adjacency,
    know(suites.id, 'methode', 'Étudier u(n+1) = f(u(n))', 'Intervalle stable, monotonie de f, signe de f(x) − x, points fixes, puis limite par continuité de f.'),
    know(suites.id, 'erreur_classique', 'Conserver une inégalité stricte à la limite'),
    know(limites.id, 'theoreme', 'Théorème des valeurs intermédiaires'),
    conservation,
  ]

  const exercise = (chapterId: string, title: string, stage: Exercise['stage'], linked: Skill[], targetMinutes: number) =>
    make<Exercise>({ chapterId, title, stage, skillIds: linked.map((s) => s.id), targetMinutes, statement: '', solution: '', origin: 'personnel', documentId: null, page: null })
  const td1 = exercise(suites.id, 'TD Suites, exercice 1', 'application', [adjacentes], 10)
  const td3 = exercise(suites.id, 'TD Suites, exercice 3', 'intermediaire', [adjacentes, recurrence], 20)
  const td5 = exercise(suites.id, 'TD Suites, exercice 5', 'application', [equivalents], 15)
  const ressort1 = exercise(oscillateurs.id, 'TD Oscillateur, exercice 1', 'application', [ressort], 15)
  const exercises = [
    td1, td3, td5, ressort1,
    exercise(suites.id, 'Question 2 du cours', 'comprehension', [recurrence, equivalents], 5),
    exercise(suites.id, 'TD Suites, exercice 6', 'application', [equivalents], 15),
    exercise(suites.id, 'TD Suites, exercice 7', 'application', [equivalents], 15),
    exercise(suites.id, 'TD Suites, exercice 8', 'difficile', [adjacentes], 35),
    exercise(limites.id, 'TD Limites, exercice 2', 'application', [tvi, formes], 15),
    exercise(oscillateurs.id, 'TD Oscillateur, exercice 4', 'intermediaire', [ressort, energie], 25),
  ]

  const attempt = (target: Exercise | Knowledge, daysAgo: number, input: Partial<NewEntity<Attempt>> & Pick<Attempt, 'result'>) => {
    const practice = 'stage' in target
    return make<Attempt>({
      chapterId: target.chapterId, targetType: practice ? 'exercice' : 'connaissance', targetId: target.id, label: target.title,
      skillIds: practice ? target.skillIds : [], stage: practice ? target.stage : 'theorie', targetMinutes: practice ? target.targetMinutes : null,
      autonomy: 'seul', writing: null, minutes: null, cause: null, errorId: null, date: addDays(today, -daysAgo), ...input,
    })
  }
  const failure = attempt(td5, 3, { result: 'echec', minutes: 25, cause: 'methode' })
  const attempts = [
    attempt(convergence, 9, { result: 'partiel' }),
    attempt(convergence, 6, { result: 'reussi' }),
    attempt(convergence, 2, { result: 'reussi' }),
    attempt(monotone, 2, { result: 'reussi' }),
    attempt(unicite, 2, { result: 'echec' }),
    attempt(conservation, 3, { result: 'reussi' }),
    attempt(td1, 6, { result: 'reussi', minutes: 9, writing: 'correcte' }),
    attempt(td3, 3, { result: 'reussi', minutes: 24, writing: 'correcte' }),
    failure,
    attempt(ressort1, 4, { result: 'reussi', minutes: 14 }),
  ]

  const deadline = (input: Partial<NewEntity<Deadline>> & Pick<Deadline, 'title' | 'kind' | 'date'>) =>
    make<Deadline>({ time: null, subjectId: null, chapterIds: [], notes: '', ...input })
  const dsMaths = deadline({
    title: 'DS de mathématiques', kind: 'ds', date: addDays(today, 3), time: '08:00', subjectId: maths, chapterIds: [suites.id, limites.id],
  })
  const collePhysique = deadline({
    title: 'Khôlle de physique', kind: 'colle', date: addDays(today, 1), time: '17:00', subjectId: physique, chapterIds: [oscillateurs.id],
  })
  const dmChimie = deadline({ title: 'DM de chimie', kind: 'dm', date: addDays(today, 6), subjectId: chimie, chapterIds: [cinetique.id] })

  const task = (input: Partial<NewEntity<Task>> & Pick<Task, 'title' | 'kind' | 'estimatedMinutes'>) =>
    make<Task>({
      status: 'a_faire', priority: 'normale', dueDate: null, plannedFor: null, completedAt: null,
      subjectId: null, chapterId: null, deadlineId: null, notes: '', ...input,
    })
  const tasks = [
    task({ title: 'Refaire les exercices 4 à 7 du TD Suites', kind: 'td', estimatedMinutes: 60, dueDate: addDays(today, 2), subjectId: maths, chapterId: suites.id, deadlineId: dsMaths.id }),
    task({ title: 'Fiche de cours : oscillateur harmonique', kind: 'cours', estimatedMinutes: 40, dueDate: addDays(today, 1), priority: 'haute', subjectId: physique, chapterId: oscillateurs.id, deadlineId: collePhysique.id }),
    task({ title: 'Commencer le DM de chimie', kind: 'dm', estimatedMinutes: 90, dueDate: addDays(today, 6), subjectId: chimie, chapterId: cinetique.id, deadlineId: dmChimie.id }),
    task({ title: 'Lire le chapitre 3 de l’œuvre au programme', kind: 'cours', estimatedMinutes: 45, dueDate: addDays(today, 9), subjectId: francais }),
    task({ title: 'Vocabulaire d’anglais, liste 5', kind: 'revision', estimatedMinutes: 15, dueDate: today, subjectId: anglais }),
    task({ title: 'Relire le cours sur les limites', kind: 'cours', estimatedMinutes: 30, status: 'termine', completedAt: now, subjectId: maths, chapterId: limites.id }),
  ]

  const slot = (weekday: number, start: string, end: string, kind: Slot['kind'], subjectId: string | null, location = '') =>
    make<Slot>({ title: '', weekday, start, end, kind, subjectId, location, week: 'toutes' })
  const slots = [
    slot(1, '08:00', '10:00', 'cours', maths, 'B204'), slot(1, '10:00', '12:00', 'cours', physique, 'B204'),
    slot(1, '14:00', '16:00', 'td', maths, 'B204'), slot(1, '18:00', '20:30', 'etude', null),
    slot(2, '08:00', '10:00', 'cours', chimie, 'Labo 2'), slot(2, '10:00', '12:00', 'cours', anglais, 'C101'),
    slot(2, '14:00', '17:00', 'tp', physique, 'Labo 1'),
    slot(2, '18:00', '20:30', 'etude', null),
    slot(3, '08:00', '12:00', 'cours', maths, 'B204'), slot(3, '14:00', '18:00', 'etude', null),
    slot(4, '08:00', '10:00', 'cours', si, 'Atelier'), slot(4, '10:00', '12:00', 'cours', francais, 'C101'),
    slot(4, '14:00', '16:00', 'tp', info, 'Salle info'), slot(4, '18:00', '20:30', 'etude', null),
    slot(5, '08:00', '10:00', 'cours', physique, 'B204'), slot(5, '10:00', '12:00', 'cours', maths, 'B204'),
    slot(5, '17:00', '19:00', 'etude', null),
    slot(6, '08:00', '12:00', 'ds', null, 'Amphi'), slot(6, '15:00', '19:00', 'etude', null),
    slot(7, '10:00', '12:30', 'etude', null), slot(7, '15:00', '18:00', 'etude', null),
  ]

  const error = (input: Omit<NewEntity<ErrorEntry>, 'reviewStage' | 'skillIds' | 'stage'> & Partial<ErrorEntry>) =>
    make<ErrorEntry>({ reviewStage: 0, skillIds: [], stage: null, ...input })
  const toCorrect = error({
    subjectId: maths, chapterId: suites.id, category: 'methode', source: td5.title, nextReviewOn: today, skillIds: [equivalents.id], stage: 'application',
    description: 'Addition d’équivalents pour trouver la limite d’une somme.',
    correction: 'On n’additionne pas des équivalents : factoriser par le terme dominant, puis conclure.',
  })
  failure.errorId = toCorrect.id
  const errors = [
    toCorrect,
    error({
      subjectId: maths, chapterId: suites.id, category: 'methode', source: 'DS n°2', nextReviewOn: today,
      description: 'Passage à la limite dans une inégalité stricte sans la rendre large.',
      correction: 'Une inégalité stricte devient large à la limite : u(n) < v(n) donne lim u ≤ lim v.',
    }),
    error({
      subjectId: physique, chapterId: oscillateurs.id, category: 'etourderie', source: 'TD 3', nextReviewOn: addDays(today, 2),
      description: 'Oubli de vérifier l’homogénéité du résultat.',
      correction: 'Contrôler la dimension de chaque terme avant l’application numérique.',
    }),
  ]

  await db.transaction('rw', linkedTables, async () => {
    await db.subjects.bulkAdd(subjects)
    await db.chapters.bulkAdd(chapters)
    await db.skills.bulkAdd(skills)
    await db.deadlines.bulkAdd([dsMaths, collePhysique, dmChimie])
    await db.tasks.bulkAdd(tasks)
    await db.slots.bulkAdd(slots)
    await db.errors.bulkAdd(errors)
    await db.knowledge.bulkAdd(knowledge)
    await db.exercises.bulkAdd(exercises)
    await db.attempts.bulkAdd(attempts)
  })
}

/**
 * Efface les données de démonstration. Une matière ou un chapitre de démonstration
 * auquel l'étudiant a ajouté du contenu réel est conservé et devient réel.
 */
export async function clearDemo(): Promise<void> {
  await db.transaction('rw', linkedTables, async () => {
    const keep = async (name: 'subjects' | 'chapters', ids: string[]) => {
      await db
        .table<Entity, string>(name)
        .where('id')
        .anyOf(ids)
        .modify((record) => {
          delete record.demo
        })
    }
    for (const name of ['skills', 'knowledge', 'exercises', 'attempts'] as const) {
      const real = await db.table<Entity & { chapterId: string }>(name).filter((r) => !r.demo).toArray()
      await keep('chapters', real.map((r) => r.chapterId))
    }
    const realChapters = await db.chapters.filter((c) => !c.demo).toArray()
    await keep('subjects', realChapters.map((c) => c.subjectId))

    for (const name of entityTables) await db.table<Entity>(name).filter((record) => record.demo === true).delete()
    await repairReferences()
  })
}
