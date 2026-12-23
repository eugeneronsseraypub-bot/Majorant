/** L'exigence voulue par l'étudiant : une petite soirée ne suffit pas, arrêter trop tôt fait revenir Jarvis. */
import { describe, expect, it } from 'vitest'
import { defaultSettings, type About } from '../src/domain/schema'
import { emptyAbout } from '../src/pedagogy/acquaintance'
import { defaultPrefs, emptyMemory, mascotReaction } from '../src/pedagogy/mascot'
import { coachMessages } from '../src/planning/coach'
import { dodgeLines, effortOn, goalOn, heldLines, moreLines, pushLines, quitLines } from '../src/planning/drive'
import { buildDossier } from '../src/planning/dossier'
import { eveningMessages } from '../src/planning/evening'
import { cheerFor, quitWord } from '../src/planning/word'
import { dailyWord } from '../src/planning/welcome'
import { attempt, chapter, deadline, exercise, skill, slot, subject, workspace } from './factories'

// Mardi 5 janvier 2027, cours jusqu'à 17 h.
const today = '2027-01-05'
const at = (time: string) => new Date(`${today}T${time}:00`)
const worked = (minutes: number, time = '19:30') => attempt({ id: `a${minutes}`, chapterId: 'c', skillIds: ['k'], date: today, minutes, createdAt: at(time).toISOString() })
const ws = (minutes: number | null = null, about: Partial<About> = {}, more = {}) =>
  workspace({
    subjects: [subject({ id: 's' })], chapters: [chapter({ id: 'c', status: 'en_cours' })], skills: [skill({ id: 'k', chapterId: 'c' }), skill({ id: 'l', chapterId: 'c', label: 'Dériver' })], exercises: [exercise({ chapterId: 'c', skillIds: ['k'] }), exercise({ id: 'y', chapterId: 'c', skillIds: ['l'] })],
    slots: [slot({ weekday: 2, start: '08:00', end: '17:00', kind: 'cours' })], attempts: minutes === null ? [] : [worked(minutes)],
    settings: { ...defaultSettings, about: { ...emptyAbout, ...about } }, ...more,
  })
const coach = { morning: null, nudge: true, visits: false, review: '22:30' }
const sent = (w: ReturnType<typeof ws>, now = at('19:35'), options = {}) => coachMessages(w, now, '18:30', coach, 1, options).filter((m) => m.date === today)
const LEAVE = /tu décides|t’arrêter|tu t’arrêtes|soirée est à toi|t’appartient|c’est du bonus|ou pause|ça compte|suffit/i

describe('objectif du jour', () => {
  it('suit les réglages, jamais moins de trois heures', () => {
    expect([goalOn(ws(), today), goalOn(ws(), '2027-01-09')]).toEqual([180, 300])
    expect(goalOn({ ...ws(), settings: { ...defaultSettings, weekdayMinutes: 90 } }, today)).toBe(180)
    expect(goalOn({ ...ws(), settings: { ...defaultSettings, weekdayMinutes: 0 } }, today)).toBe(0)
    expect([effortOn(ws(120), today), effortOn(ws(180), today)]).toMatchObject([{ short: true, held: false }, { short: false, held: true }])
  })

  it('ne réclame rien un jour difficile, un jour d’épreuve ou en exigence douce', () => {
    for (const w of [ws(20, { days: [{ date: today, form: 'a_plat' }] }), ws(20, { days: [{ date: today, form: 'stress' }] }), ws(20, {}, { deadlines: [deadline({ kind: 'ds', date: today })] })]) {
      expect(goalOn(w, today)).toBe(0)
      expect(quitWord(w, at('20:00'), 2)).toBeNull()
      expect(sent(w).filter((m) => /Déjà fini|Reviens/.test(m.title))).toEqual([])
    }
    expect(goalOn(ws(), today, 1)).toBe(0)
    expect(sent(ws(20), at('19:35'), { demand: 1 }).map((m) => m.time)).toEqual(['22:30'])
  })
})

describe('Jarvis exigeant', () => {
  it('n’est content qu’une fois l’objectif tenu', () => {
    expect(moreLines.some((l) => l === cheerFor(ws(120), today, 2)) || cheerFor(ws(120), today, 2).startsWith('2 h notées, 3 h visées')).toBe(true)
    expect(heldLines).toContain(cheerFor(ws(190), today, 2))
    const mood = (minutes: number, time: string) => mascotReaction({ ws: ws(minutes), now: at(time), memory: { ...emptyMemory, lastAttemptAt: at('23:00').toISOString(), badges: ['premier-essai'] }, prefs: defaultPrefs, place: 'accueil', sessionStart: '18:30' })
    expect(mood(60, '21:00')).toMatchObject({ situation: 'pas-assez', mood: 'decu' })
    expect(mood(190, '21:00').situation).not.toBe('pas-assez')
  })

  it('ne donne jamais la permission d’arrêter, et ne s’en prend jamais à la personne', () => {
    const lines = [...pushLines, ...moreLines, ...quitLines, ...dodgeLines, ...heldLines]
    const days = Array.from({ length: 28 }, (_, i) => `2027-02-${String(i + 1).padStart(2, '0')}`)
    lines.push(...days.flatMap((d) => [0, 1, 2].map((m) => cheerFor(ws(null, { facts: [{ id: 'obstacle', text: 'fatigue, peur de rater, envie', date: today }, { id: 'pourquoi', text: 'ma famille', date: today }] }), d, m))))
    for (const line of lines) {
      expect(line).not.toMatch(LEAVE)
      expect(line).not.toMatch(/\bnul|lâche\b|bon à rien|incapable|tu n’y arriveras|les autres|famille|parents|amis/i)
      expect(line.length).toBeLessThanOrEqual(120)
    }
  })

  it('retient quand on veut arrêter, sauf objectif tenu ou heure de dormir', () => {
    expect(quitLines).toContain(quitWord(ws(60), at('20:00'), 2))
    expect(dodgeLines).toContain(quitWord(ws(), at('18:30'), 2, null, { dodge: true }))
    expect([quitWord(ws(190), at('20:00'), 2), quitWord(ws(170), at('20:00'), 2, null, { extra: 15 }), quitWord(ws(60), at('22:40'), 2), quitWord(ws(60), at('20:00'), 1)]).toEqual([null, null, null, null])
  })

  it('ne plaisante ni ne félicite à l’accueil tant que l’objectif est loin', () => {
    const word = (minutes: number | null, time: string) => dailyWord(ws(minutes), at(time), undefined, false)
    expect([word(60, '19:00'), word(60, '21:00')]).toMatchObject([{ joke: null, stern: 'determine' }, { joke: null, stern: 'decu' }])
    for (const w of [word(null, '19:00'), word(200, '21:00'), word(60, '22:40')]) expect(w.stern).toBeNull()
    expect(word(200, '21:00').joke).not.toBeNull()
  })

  it('revient après un arrêt trop tôt, puis fait le compte au bilan', () => {
    const messages = sent(ws(60))
    expect(messages.map((m) => m.time)).toEqual(['19:55', '20:30', '22:30'])
    expect(messages[0]!.text).toMatch(/^1 h notées sur 3 h\.\n.+\n(La suite|Programme vidé).+\n.*note-le/i)
    // Deux retours, deux phrases.
    expect(messages[0]!.text.split('\n')[1]).not.toBe(messages[1]!.text.split('\n')[1])
    expect(messages[2]).toMatchObject({ title: '🌙 Pas encore assez', text: expect.stringContaining('ce n’est pas assez') as string })
    // Objectif tenu : plus rien, et un vrai bravo. Minuteur en marche : il laisse travailler.
    expect(sent(ws(200)).map((m) => m.time)).toEqual(['22:30'])
    expect(sent(ws(200))[0]!.text).toContain('Objectif tenu')
    expect(sent(ws(60), at('19:35'), { quietMinutes: 40 }).map((m) => m.time)).toEqual(['20:30', '22:30'])
    // Jamais après 22 h.
    expect(sent(ws(60, {}, { attempts: [worked(60, '21:30')] }), at('21:31')).map((m) => m.time)).toEqual(['21:55', '22:30'])
    // Rien de noté : il ne l'accuse pas, il ne sait pas.
    expect(sent(ws(), at('21:00')).at(-1)!.text).toContain('Si tu as travaillé, raconte-le-moi.')
  })

  it('donne l’objectif à Claude, et rien d’intime sur l’écran verrouillé', () => {
    expect(buildDossier(ws(60), at('20:00'), today).objectif_du_jour).toEqual({ minutes_visees: 180, minutes_notees: 60, atteint: false })
    expect(buildDossier(ws(60), at('20:00'), today, undefined, null, null, 1).objectif_du_jour).toBeNull()
    const w = ws(null, { facts: [{ id: 'obstacle', text: 'mon téléphone', date: today }] })
    expect([...eveningMessages(w, at('12:00'), '18:30'), ...coachMessages(w, at('12:00'), '18:30', { ...coach, visits: true })].map((m) => m.text).join(' ')).not.toMatch(/téléphone|écran/)
  })
})
