// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Shield } from '../src/ui/components/Shield'

afterEach(cleanup)
const Broken = () => {
  throw new Error('panne')
}

it('un écran qui tombe en panne laisse deux sorties, et changer d’écran suffit pour repartir', () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const { rerender } = render(<Shield path="/ville"><Broken /></Shield>)
  expect(screen.getByRole('button', { name: 'Réessayer' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Retour à l’accueil' })).toBeTruthy()
  rerender(<Shield path="/"><p>Accueil</p></Shield>)
  expect(screen.getByText('Accueil')).toBeTruthy()
  quiet.mockRestore()
})
