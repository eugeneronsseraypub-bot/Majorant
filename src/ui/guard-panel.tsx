/**
 * Bloquer l'iPhone pendant le travail. Une application web ne peut pas le faire elle-même :
 * l'Accès guidé d'Apple, si, et l'étudiant garde la main dessus.
 */
import { answerGuard } from '../data/focus-store'
import { setGuard, useLaunches } from '../data/launch-store'
import { bigButton, Button, Notice } from './components/primitives'
import { Sheet } from './components/Sheet'

const steps: { title: string; detail: string }[] = [
  { title: 'Une seule fois, dans les Réglages de l’iPhone', detail: 'Accessibilité, puis Accès guidé : active-le. Dans « Réglages des codes », choisis un code.' },
  { title: 'À chaque exercice, sans quitter Majorant', detail: 'Appuie trois fois de suite sur le bouton latéral, puis sur Démarrer. L’iPhone reste bloqué sur Majorant.' },
  { title: 'Pour sortir', detail: 'Trois appuis sur le bouton latéral, ton code ou Face ID, puis Terminer.' },
]

export function GuardPanel() {
  const { unguarded } = useLaunches()
  return (
    <div className="space-y-3">
      <p className="text-[15px]">Majorant ne peut pas bloquer ton iPhone, mais l’Accès guidé d’Apple le peut.</p>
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
        <span className="min-w-0 flex-1"><span className="block font-medium">Me le rappeler à chaque exercice</span></span>
        <input type="checkbox" className="switch" aria-label="Me le rappeler à chaque exercice" checked={!unguarded} onChange={() => setGuard(unguarded)} />
      </label>
    </div>
  )
}

/** Le geste, à l'ouverture de chaque exercice : trois appuis, sans quitter l'application. */
export function GuardReminder() {
  return (
    <Sheet title="Bloque l’iPhone" closeLabel="Pas cette fois" onClose={() => answerGuard(false)}>
      <div className="flex items-center gap-5">
        <SideButton />
        <ol className="min-w-0 flex-1 space-y-3 text-[18px] leading-snug font-semibold">
          <li>Trois appuis rapides sur le bouton latéral</li>
          <li>Puis « Démarrer », en haut à droite</li>
        </ol>
      </div>
      <Button variant="primary" className={`mt-5 ${bigButton}`} onClick={() => answerGuard(true)}>C’est bloqué</Button>
      <details className="mt-2">
        <summary className="flex min-h-11 items-center justify-center text-[15px] font-medium text-accent">Rien ne se passe ?</summary>
        <GuardPanel />
      </details>
    </Sheet>
  )
}

/** L'iPhone vu de face, son bouton latéral à droite et les trois appuis. */
const SideButton = () => (
  <svg viewBox="0 0 96 120" width="96" height="120" role="img" aria-label="Bouton latéral, à droite de l’iPhone" className="shrink-0">
    <rect x="6" y="4" width="56" height="112" rx="11" fill="none" stroke="currentColor" strokeWidth="3" />
    <rect x="25" y="10" width="18" height="5" rx="2.5" fill="currentColor" />
    <rect x="62.5" y="34" width="5" height="26" rx="2" className="fill-accent" />
    {[0, 1, 2].map((i) => <circle key={i} cx={78} cy={35 + i * 12} r="4" className="fill-accent" />)}
  </svg>
)
