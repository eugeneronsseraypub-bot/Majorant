/** Le même exercice avec d'autres valeurs : il remplace l'original, sans jamais compter double. */
import { describe, expect, it } from 'vitest'
import { addDays } from '../src/domain/dates'
import type { Workspace } from '../src/domain/schema'
import { pick } from '../src/pedagogy/choice'
import { errorState } from '../src/pedagogy/error-cycle'
import { isCorrected, skillMastery } from '../src/pedagogy/mastery'
import { exerciseState, isPicked, pickedExercises, pickedReason } from '../src/pedagogy/picked'
import { readyVariant, variantFrom } from '../src/pedagogy/variants'
import { attempt, errorEntry, exercise, workspace } from './factories'

const today = '2027-01-05'
const source = exercise({ id: 'x', title: 'TD, exercice 9', stage: 'intermediaire', targetMinutes: 25, serves: 'Tombé au DS', statement: 'A', solution: 'B', origin: 'professeur', documentId: 'd', page: 3 })
const other = exercise({ id: 'y', stage: 'intermediaire' })
const written = (id: string, at = `${today}T18:00:00.000Z`) => ({ id, createdAt: at, updatedAt: at, statement: 'A2', solution: 'B2', picked: { at, by: 'claude' as const, question: `q-${id}` } })
const variant = variantFrom(source, [source, other], written('v'))
const read = attempt({ targetId: 'x', result: 'partiel', autonomy: 'corrige', stage: 'intermediaire', date: today, createdAt: `${today}T18:05:00.000Z` })
const ws = (v: Partial<Workspace> = {}): Workspace => ({ ...workspace(), exercises: [source, other, variant], attempts: [read], ...v })

describe('variante d’un exercice', () => {
  it('reprend le chapitre, le niveau et la durée de l’original, sans se faire passer pour le professeur', () => {
    expect(variant).toMatchObject({ title: 'TD, exercice 9 (autres valeurs)', variantOf: 'x', stage: 'intermediaire', targetMinutes: 25, serves: 'Tombé au DS', origin: 'genere', documentId: null, page: null })
    // Une variante de la variante garde le même original.
    expect(variantFrom(variant, [source, other, variant], written('w'))).toMatchObject({ title: 'TD, exercice 9 (autres valeurs 2)', variantOf: 'x' })
  })
  it('ouvre la liste, et l’original attend qu’elle soit faite', () => {
    const chosen = { ...other, picked: { at: `${today}T08:00:00.000Z`, by: 'etudiant' as const } }
    const data = ws({ exercises: [source, chosen, variant] })
    expect(pickedExercises(data).map((e) => e.id)).toEqual(['v', 'y'])
    expect(pickedReason(variant)).toBe('Même exercice, autres valeurs')
    expect(readyVariant(source, data)?.id).toBe('v')
    expect(pick(ws(), [source], 'intermediaire', addDays(today, 1))).toBeNull()
    expect(pick(ws(), [source, variant], 'intermediaire', addDays(today, 1))?.id).toBe('v')
    // Réussie : l'original n'est plus à faire.
    const won = ws({ attempts: [read, attempt({ targetId: 'v', variantOf: 'x', stage: 'intermediaire', date: today, createdAt: `${today}T19:00:00.000Z` })] })
    expect(isPicked(variant, won)).toBe(false)
    expect(pick(won, [source, variant], 'intermediaire', addDays(today, 2))).toBeNull()
  })
  it('ne compte avec l’original que pour un exercice', () => {
    const won = [read, attempt({ targetId: 'v', variantOf: 'x', stage: 'intermediaire', date: today }), attempt({ targetId: 'x', stage: 'intermediaire', date: addDays(today, 4) })]
    expect(skillMastery('k', won).level).toBe(2)
    expect(skillMastery('k', [...won, attempt({ targetId: 'y', stage: 'intermediaire', date: addDays(today, 4) })]).level).toBeGreaterThan(2)
    const mistake = errorEntry({ skillIds: ['k'], stage: 'intermediaire', createdAt: '2020-01-01T10:00:00.000Z' })
    expect(errorState(mistake, { attempts: won, skills: [], knowledge: [] }).phase).toBe('verification')
  })
  it('dit « corrigé lu », ni réussi ni raté', () => {
    expect(isCorrected(read)).toBe(true)
    expect(exerciseState(source, ws())).toBe('Corrigé lu')
    expect(isCorrected({ ...read, cause: 'calcul' })).toBe(false)
  })
})
