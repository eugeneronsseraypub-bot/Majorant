/** Après un exercice : le suivant, prêt à lancer. L'étudiant n'a rien à chercher ni à choisir. */
import { Play } from 'lucide-react'
import { useMemo } from 'react'
import { useFocus } from '../data/focus-store'
import { bindPunctuation, formatMinutes, isLate } from '../domain/dates'
import { nextUp } from '../planning/day-list'
import { bigButton, Button, ButtonLink, Dot, Meta } from './components/primitives'
import { startLabel, useMission } from './mission'
import { useWorkspace } from './workspace'

/** `done` : l'exercice qu'il vient de rendre. `main` : il est réussi, il n'y a plus qu'à enchaîner. Sinon la suite tient en une ligne : la correction passe avant. */
export function NextUp({ done, main }: { done: string; main: boolean }) {
  const { ws, now, subject } = useWorkspace()
  const timer = useFocus()
  const mission = useMission()
  const next = useMemo(() => nextUp(ws, now, done), [ws, now, done])
  const variant = main && !isLate(now) ? 'primary' : 'secondary'
  const shown = timer ?? next
  const from = subject(next?.subjectId ?? null)
  if (!timer && next && variant === 'secondary') {
    return (
      <section aria-label="La suite" className="mb-5 flex items-center gap-3 rounded-2xl bg-surface py-3 pr-3 pl-4">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-sm font-semibold text-accent"><Dot color={from?.color ?? 'gris'} />{next.source === 'practice' ? 'Exercice suivant' : 'Ensuite'}</p>
          <h2 className="mt-0.5 leading-snug font-semibold break-words">{bindPunctuation(next.title)}</h2>
          <Meta items={[from?.name, formatMinutes(next.minutes)]} />
        </div>
        <button type="button" aria-label={startLabel(next)} onClick={() => mission.start(next)} className="grid size-12 shrink-0 place-items-center rounded-full bg-sunken active:opacity-80"><Play size={20} fill="currentColor" aria-hidden className="translate-x-px" /></button>
        {mission.sheets}
      </section>
    )
  }
  return (
    <section aria-label="La suite" className={`mb-5 rounded-2xl p-4 ${variant === 'primary' ? 'paper' : 'bg-surface'}`}>
      <p className="flex items-center gap-2 text-sm font-semibold text-accent">
        {!timer && next && <Dot color={from?.color ?? 'gris'} />}
        {timer ? 'En cours' : next?.source === 'practice' ? 'Exercice suivant' : 'Ensuite'}
      </p>
      {shown && <h2 className="mt-1 text-[18px] leading-snug font-semibold break-words">{bindPunctuation(shown.title)}</h2>}
      {!timer && next && <Meta items={[from?.name, formatMinutes(next.minutes), next.reason]} />}
      {timer ? (
        <ButtonLink to="/focus" variant={variant} className={`mt-3 ${bigButton}`}>Reprendre</ButtonLink>
      ) : next ? (
        <Button variant={variant} className={`mt-3 ${bigButton}`} onClick={() => mission.start(next)}>{startLabel(next)}</Button>
      ) : (
        <ButtonLink to="/exercices" variant={variant} className={`mt-3 ${bigButton}`}>Choisir un exercice</ButtonLink>
      )}
      {mission.sheets}
    </section>
  )
}
