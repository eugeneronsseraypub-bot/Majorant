import { expect, it } from 'vitest'
import { plainTitle, speakable, splitMath } from '../src/relay/math-text'

it('repère les formules dans la phrase et sur leur propre ligne', () => {
  expect(splitMath('On a $u_n \\le 2$, donc :\n\n$$u_{n+1} = \\sqrt{2 + u_n}$$\n\nFin.')).toEqual([
    { kind: 'text', value: 'On a ' },
    { kind: 'math', value: 'u_n \\le 2', display: false },
    { kind: 'text', value: ', donc :' },
    { kind: 'math', value: 'u_{n+1} = \\sqrt{2 + u_n}', display: true },
    { kind: 'text', value: 'Fin.' },
  ])
  expect(splitMath('\\(x\\) et \\[y\\]')).toMatchObject([{ value: 'x', display: false }, { value: ' et' }, { value: 'y', display: true }])
})
it('laisse intact un texte sans formule, un prix ou une formule non refermée', () => {
  for (const text of ['uₙ₊₁ = √(2 + uₙ)', 'De 5 $ à 10 $.', 'Reste $x', '']) expect(splitMath(text)).toEqual(text ? [{ kind: 'text', value: text }] : [])
})
it('dit les formules avec des mots', () => {
  expect(speakable('Donc $u_{n+1} - u_n \\geq 0$.')).toBe('Donc u n plus 1 moins u n supérieur ou égal à 0.')
  expect(speakable('$\\dfrac{2u_n + v_n}{3}$')).toBe('2 u n plus v n sur 3')
  expect(speakable('$\\left(\\frac{1}{2}\\right)^n \\to 0$ et $\\sqrt[3]{x^2}$')).toBe('( 1 sur 2 ) puissance n tend vers 0 et racine d’ordre 3 de x au carré')
  expect(speakable('$\\forall \\varepsilon > 0, x \\in \\mathbb{R}$')).toBe('pour tout epsilon supérieur à 0 , x appartient à R')
  expect(speakable('$\\begin{aligned} a &= b \\\\ &= c \\end{aligned}$')).toBe('a égale b , égale c')
  expect(speakable('$\\frac{1}{$ et $x^$')).not.toContain('\\')
})

it('écrit un titre lisible sans LaTeX', () => {
  expect(plainTitle('Étudier $u_{n+1} = f(u_n)$')).toBe('Étudier uₙ₊₁ = f(uₙ)')
  expect(plainTitle('Montrer que $x^2 \\ge \\frac{1}{n+1}$ sur $\\mathbb{R}$')).toBe('Montrer que x² ≥ 1/(n+1) sur ℝ')
  expect(plainTitle('Limite de $\\sqrt{2 + u_n}$ quand $n \\to +\\infty$')).toBe('Limite de √(2 + uₙ) quand n → +∞')
  expect(plainTitle('Dérivée de $e^{ax}$')).toBe('Dérivée de e^(ax)')
  expect(plainTitle('TD 8, exercice 3')).toBe('TD 8, exercice 3')
})
