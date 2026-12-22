/**
 * Bloquer l'iPhone pendant le travail. Une application web ne peut pas le faire elle-même :
 * l'Accès guidé d'Apple, si, et l'étudiant garde la main dessus.
 */
import { setGuard, useLaunches } from '../data/launch-store'
import { Notice } from './components/primitives'

const steps: { title: string; detail: string }[] = [
  { title: 'Une seule fois, dans les Réglages de l’iPhone', detail: 'Accessibilité, puis Accès guidé : active-le. Dans « Réglages des codes », choisis un code.' },
  { title: 'À chaque départ, dans Majorant', detail: 'Appuie trois fois de suite sur le bouton latéral, puis sur Démarrer. L’iPhone reste bloqué sur Majorant.' },
  { title: 'Pour sortir', detail: 'Trois appuis sur le bouton latéral, ton code ou Face ID, puis Terminer.' },
]

export function GuardPanel() {
  const { guard } = useLaunches()
  return (
    <div className="space-y-3">
      <p className="text-[15px]">Majorant ne peut pas bloquer ton iPhone. L’Accès guidé d’Apple le peut : il verrouille l’écran sur une seule application, sans rien installer.</p>
      <ol className="space-y-3">
        {steps.map((step, i) => (
          <li key={step.title} className="flex gap-3">
            <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-sunken text-sm font-semibold">{i + 1}</span>
            <span className="min-w-0 text-[15px] leading-snug"><span className="block font-medium">{step.title}</span><span className="text-muted">{step.detail}</span></span>
          </li>
        ))}
      </ol>
      <Notice>Pendant l’Accès guidé, l’appel d’urgence par les boutons et la détection des accidents sont coupés. Termine-le pour t’en servir.</Notice>
      <label className="flex min-h-12 items-center gap-3 text-[15px]">
        <span className="min-w-0 flex-1"><span className="block font-medium">Me le rappeler au départ</span><span className="block text-sm text-muted">Quand le réglage de l’iPhone est fait.</span></span>
        <input type="checkbox" className="switch" aria-label="Me le rappeler au départ" checked={guard} onChange={() => setGuard(!guard)} />
      </label>
    </div>
  )
}
