/** Humeur de Jarvis : décidée par ce qui est noté, sans IA. */
import { describe, expect, it } from 'vitest'
import type { Attempt } from '../src/domain/schema'
import { acknowledge, defaultPrefs, earnedBadges, emptyMemory, mascotReaction, splitMood, weeklyChallenge, weekRecap, type MascotInput, type MascotMemory } from '../src/pedagogy/mascot'
import { attempt, chapter, deadline, errorEntry, exercise, skill, slot, workspace } from './factories'

const at = (day: string, time = '19:00') => new Date(`${day}T${time}:00`)
const base = () => workspace({
  chapters: [chapter({ id: 'c', title: '11. Limite et continuité', status: 'en_cours' })],
  skills: [skill({ id: 'k', chapterId: 'c', label: 'Prolonger par continuité' })],
  exercises: [exercise({ id: 'x', chapterId: 'c', skillIds: ['k'], targetMinutes: 20 })],
})
const seen = (lastAttemptAt = '2027-01-01T00:00:00.000Z'): MascotMemory => ({ ...emptyMemory, lastAttemptAt, lastErrorAt: lastAttemptAt, badges: ['premier-essai'], lastOpenDay: '2027-01-05' })
const input = (v: Partial<MascotInput>): MascotInput => ({ ws: base(), now: at('2027-01-05'), memory: seen(), prefs: defaultPrefs, place: 'accueil', sessionStart: '20:00', ...v })
const tried = (v: Partial<Attempt>) => attempt({ chapterId: 'c', skillIds: ['k'], date: '2027-01-05', createdAt: '2027-01-05T18:30:00.000Z', ...v })

describe('réactions', () => {
  it('ne fête pas l’historique la première fois, et dit bonjour le matin', () => {
    const ws = { ...base(), attempts: [tried({ stage: 'difficile', date: '2027-01-04', createdAt: '2027-01-04T18:00:00.000Z' })] }
    const first = mascotReaction(input({ ws, memory: emptyMemory, now: at('2027-01-05', '07:30') }))
    expect(first).toMatchObject({ situation: 'matin', mood: 'content' })
    const memory = acknowledge(emptyMemory, ws, first, at('2027-01-05', '07:30'))
    expect(memory.badges).toContain('difficile-seul')
    expect(mascotReaction(input({ ws, memory, now: at('2027-01-05', '07:31') })).situation).not.toBe('matin')
  })

  it('est fier d’un exercice difficile réussi seul, et le rattache aux difficultés passées', () => {
    const hard = tried({ stage: 'intermediaire' })
    expect(mascotReaction(input({ ws: { ...base(), attempts: [hard] } }))).toMatchObject({ mood: 'fier', situation: 'difficile' })
    const struggles = [tried({ result: 'echec', date: '2027-01-01', createdAt: '2026-12-31T18:00:00.000Z' }), tried({ autonomy: 'corrige', date: '2027-01-02', createdAt: '2026-12-31T19:00:00.000Z' })]
    const comeback = mascotReaction(input({ ws: { ...base(), attempts: [...struggles, tried({ stage: 'application' })] } }))
    expect(comeback).toMatchObject({ mood: 'fier', situation: 'retour' })
    expect(comeback.line).toMatch(/Limite et continuité|Prolonger par continuité/)
  })

  it('célèbre une compétence maîtrisée, plus sobrement si on le demande', () => {
    const proofs = [
      tried({ stage: 'application', date: '2026-12-20', createdAt: '2026-12-20T18:00:00.000Z' }),
      tried({ stage: 'intermediaire', date: '2026-12-22', createdAt: '2026-12-22T18:00:00.000Z' }),
      tried({ stage: 'difficile', writing: 'rigoureuse' }),
    ]
    const ws = { ...base(), attempts: proofs }
    expect(mascotReaction(input({ ws }))).toMatchObject({ mood: 'fete', big: true, situation: 'maitrisee' })
    expect(mascotReaction(input({ ws, prefs: { ...defaultPrefs, intensity: 1 } }))).toMatchObject({ mood: 'fier', big: false })
  })

  it('encourage après un échec plein d’efforts, sans plaisanter', () => {
    const r = mascotReaction(input({ ws: { ...base(), attempts: [tried({ result: 'echec', minutes: 35, targetMinutes: 20 })] }, prefs: { ...defaultPrefs, humor: 2 } }))
    expect(r).toMatchObject({ mood: 'determine', situation: 'effort' })
    expect(r.tone).not.toBe('humour')
  })

  it('pousse à commencer quand la séance aurait dû démarrer, avec l’humour choisi', () => {
    const late = at('2027-01-05', '20:45')
    const funny = mascotReaction(input({ now: late, prefs: { ...defaultPrefs, humor: 2 } }))
    expect(funny).toMatchObject({ mood: 'determine', situation: 'demarrage', tone: 'humour' })
    const sober = mascotReaction(input({ now: late, prefs: { ...defaultPrefs, humor: 0 } }))
    expect(sober.situation).toBe('demarrage')
    expect(sober.tone).not.toBe('humour')
    // Une fois les cinq minutes faites, il n'insiste plus.
    expect(mascotReaction(input({ now: late, launched: true })).situation).not.toBe('demarrage')
  })

  it('ne dit jamais qu’il n’y a pas eu de travail, seulement que rien n’est noté', () => {
    const ws = { ...base(), attempts: [tried({ date: '2027-01-01', createdAt: '2026-12-31T00:00:00.000Z' })] }
    const r = mascotReaction(input({ ws, now: at('2027-01-05', '17:00') }))
    expect(r.situation).toBe('sans-nouvelles')
    expect(r.line).toMatch(/noté|nouvelles/)
  })

  it('se tait en mode silencieux et pendant les cours', () => {
    expect(mascotReaction(input({ prefs: { ...defaultPrefs, frequency: 'silencieux' } })).line).toBeNull()
    const ws = { ...base(), slots: [slot({ weekday: 2, start: '08:00', end: '10:00', kind: 'cours' })] }
    expect(mascotReaction(input({ ws, now: at('2027-01-05', '09:00') }))).toMatchObject({ mood: 'concentre', line: null })
  })

  it('fait de l’humour sur une étourderie, et varie ses répliques', () => {
    const ws = { ...base(), errors: [errorEntry({ category: 'etourderie', createdAt: '2027-01-05T18:00:00.000Z' })] }
    const memory = { ...seen(), badges: earnedBadges(ws).map((b) => b.id) }
    const once = mascotReaction(input({ ws, memory }))
    expect(once).toMatchObject({ mood: 'surpris', situation: 'etourderie' })
    const twice = mascotReaction(input({ ws, memory: { ...memory, lastLines: [once.line!] } }))
    expect(twice.line).not.toBe(once.line)
  })

  it('coupe l’humour quand la période est dure', () => {
    const fails = Array.from({ length: 6 }, (_, i) => tried({ result: 'echec', date: `2027-01-0${i % 4 + 1}`, createdAt: '2026-12-31T00:00:00.000Z' }))
    const r = mascotReaction(input({ ws: { ...base(), attempts: fails }, now: at('2027-01-05', '17:00'), prefs: { ...defaultPrefs, humor: 2 } }))
    expect(r).toMatchObject({ situation: 'periode-dure' })
    expect(r.tone).not.toBe('humour')
  })

  it('se prépare au DS', () => {
    const ws = { ...base(), deadlines: [deadline({ title: 'DS 5', kind: 'ds', date: '2027-01-06' })], attempts: [tried({ createdAt: '2026-12-31T00:00:00.000Z' })] }
    expect(mascotReaction(input({ ws, now: at('2027-01-05', '17:00') }))).toMatchObject({ mood: 'determine', line: expect.stringContaining('DS 5 demain') as string })
  })
})

describe('progrès', () => {
  it('compte la semaine, propose un défi et débloque des accessoires', () => {
    const ws = { ...base(), attempts: [tried({ date: '2027-01-04', minutes: 20 }), tried({ stage: 'difficile', date: '2027-01-05', minutes: 30 })] }
    expect(weekRecap(ws, '2027-01-05')).toMatchObject({ activeDays: 2, attempts: 2, alone: 2, minutes: 50 })
    expect(weeklyChallenge(ws, '2027-01-05')).toEqual({ id: 'soirs', title: 'Noter une séance 4 soirs cette semaine', done: 2, goal: 4 })
    expect(earnedBadges(ws).flatMap((b) => b.accessory ?? [])).toEqual(['lunettes'])
  })
})

it('lit l’humeur choisie par Claude en tête de sa réponse', () => {
  expect(splitMood('[humeur:fier] Bravo pour hier.')).toEqual({ mood: 'fier', text: 'Bravo pour hier.' })
  expect(splitMood('[humeur: Déterminé] On y va.')).toEqual({ mood: 'determine', text: 'On y va.' })
  expect(splitMood('[humeur:furieux] Hm.')).toEqual({ mood: null, text: 'Hm.' })
  expect(splitMood('Pas d’humeur.')).toEqual({ mood: null, text: 'Pas d’humeur.' })
})
