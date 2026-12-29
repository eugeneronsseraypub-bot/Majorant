/** Filet de sécurité : une erreur dans un écran ne laisse jamais l'application vide. */
import { Component, type ReactNode } from 'react'
import { bigButton, Button } from './primitives'

export class Shield extends Component<{ path: string; children: ReactNode }, { broken: boolean }> {
  override state = { broken: false }
  static getDerivedStateFromError() {
    return { broken: true }
  }
  /** Changer d'écran suffit pour repartir. */
  override componentDidUpdate(before: { path: string }) {
    if (this.state.broken && before.path !== this.props.path) this.setState({ broken: false })
  }
  override render() {
    if (!this.state.broken) return this.props.children
    return (
      <main className="mx-auto grid min-h-[70dvh] w-full max-w-sm content-center gap-2.5 px-5 text-center">
        <h1 className="mb-3 text-[24px] leading-tight font-semibold">Cet écran ne s’est pas ouvert.</h1>
        <p className="mb-3 text-muted">Tes données sont intactes.</p>
        <Button variant="primary" className={bigButton} onClick={() => window.location.reload()}>Réessayer</Button>
        <Button variant="ghost" className="w-full" onClick={() => { window.location.hash = '#/'; window.location.reload() }}>Retour à l’accueil</Button>
      </main>
    )
  }
}
