/** Défis : un objectif choisi pour la semaine, et des récompenses qui se gagnent par des preuves. */
import { CalendarCheck, Flame, Glasses, ShieldCheck, Sparkles, Star, Trophy, type LucideIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { chooseChallenge, useChallenge, useMascotPrefs } from '../../data/jarvis-store'
import { accessoriesOf, badgeBoard, challengeOptions, recapLine, weeklyChallenge, weekRecap } from '../../pedagogy/mascot'
import { Mascot } from '../components/Mascot'
import { bigButton, Button, Gauge, List, Page, Section, SubNav } from '../components/primitives'
import { Medal } from '../components/progress-charts'
import { useWorkspace } from '../workspace'
import { progressLinks } from './SubjectScreens'

/** Une forme et une teinte par récompense ; grise tant qu'elle n'est pas gagnée. */
const badgeLooks: Record<string, [LucideIcon, string]> = {
  'premier-essai': [Sparkles, '#8f7bff, #5b46ec'],
  'regulier-5': [Flame, '#ffa04d, #d1491f'],
  'regulier-14': [CalendarCheck, '#57b6ff, #2565d8'],
  'difficile-seul': [Glasses, '#d38bff, #8335c9'],
  'premiere-maitrisee': [Star, '#ffcf5c, #c97a0a'],
  'erreur-vaincue': [ShieldCheck, '#4fd9b0, #0d7f63'],
  'chapitre-solide': [Trophy, '#ffc04d, #b9630c'],
}

function BadgeIcon({ id, earned }: { id: string; earned: boolean }) {
  const [Icon, colors] = badgeLooks[id] ?? [Star, '#8f7bff, #5b46ec']
  return (
    <span aria-hidden className={`grid size-10 shrink-0 place-items-center rounded-full ${earned ? 'text-white' : 'bg-sunken text-muted/70'}`} style={earned ? { background: `linear-gradient(160deg, ${colors})` } : undefined}>
      <Icon size={20} />
    </span>
  )
}

export function ChallengesScreen() {
  const { ws, today } = useWorkspace()
  const choice = useChallenge(today)
  const prefs = useMascotPrefs()
  const [choosing, setChoosing] = useState(false)
  const [all, setAll] = useState(false)
  const challenge = useMemo(() => weeklyChallenge(ws, today, choice), [ws, today, choice])
  const options = useMemo(() => challengeOptions(ws, today), [ws, today])
  const board = useMemo(() => badgeBoard(ws), [ws])
  const said = useMemo(() => recapLine(weekRecap(ws, today)), [ws, today])
  const earned = board.filter((b) => b.earned)
  const reached = challenge.done >= challenge.goal
  const ordered = [...earned, ...board.filter((b) => !b.earned)]

  return (
    <Page title="Progression">
      <SubNav links={progressLinks} />
      <section aria-label="Défi de la semaine" className="mb-8">
        <div className="relative flex justify-center pt-3">
          <Medal won={reached} />
          <Mascot mood={reached ? 'fete' : 'content'} size={104} accessories={accessoriesOf(earned)} animate={prefs.animations} className="absolute top-0 -right-1" />
        </div>
        <div className="mt-5 text-center">
          <p className="text-[15px] font-semibold text-gold">Défi de la semaine</p>
          <h2 className="mx-auto mt-1 max-w-sm text-[22px] leading-[1.2] font-semibold tracking-[-0.02em]">{challenge.title}</h2>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <div className="flex-1"><Gauge gold done={challenge.done} goal={challenge.goal} label="Avancement du défi" /></div>
          <span className="text-[15px] font-semibold tabular-nums">{Math.min(challenge.done, challenge.goal)}/{challenge.goal}</span>
        </div>
        <p className="mt-2 text-center text-[15px] text-muted">{reached ? 'Défi relevé.' : 'D’ici dimanche.'} {said.text}</p>
        {choosing ? (
          <ul className="mt-3 divide-y divide-line overflow-hidden rounded-2xl bg-surface">
            {options.map((o) => (
              <li key={o.id}>
                <button
                  type="button"
                  aria-pressed={o.id === challenge.id}
                  onClick={() => {
                    chooseChallenge(o.id, today)
                    setChoosing(false)
                  }}
                  className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left"
                >
                  <span className="min-w-0 flex-1 leading-snug">{o.title}</span>
                  <span className="shrink-0 text-sm text-muted tabular-nums">{Math.min(o.done, o.goal)}/{o.goal}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Button className="mt-3 w-full" onClick={() => setChoosing(true)}>Changer de défi</Button>
        )}
      </section>

      <Section title="Mes récompenses" aside={`${earned.length} sur ${board.length}`}>
        <ul className="mb-4 grid grid-cols-7 gap-1.5 rounded-2xl bg-surface p-3" aria-hidden>
          {ordered.map((b) => <li key={b.id} className="flex justify-center"><BadgeIcon id={b.id} earned={b.earned} /></li>)}
        </ul>
        {all && (
          <List>
            {ordered.map((b) => (
              <li key={b.id} className="flex items-center gap-3 px-4 py-3">
                <BadgeIcon id={b.id} earned={b.earned} />
                <span className="min-w-0 flex-1">
                  <span className={`block leading-snug font-medium ${b.earned ? '' : 'text-muted'}`}>{b.title}</span>
                  <span className="mt-0.5 block text-sm leading-snug text-muted">{b.earned ? b.detail : b.how}</span>
                </span>
                {!b.earned && b.goal > 1 && <span className="shrink-0 text-sm text-muted tabular-nums">{b.done}/{b.goal}</span>}
              </li>
            ))}
          </List>
        )}
        {all && <p className="mt-2 px-1 text-sm text-muted">Trois d’entre elles changent l’allure de Jarvis : l’écharpe, les lunettes et l’étoile.</p>}
        <Button variant={all ? 'secondary' : 'primary'} aria-expanded={all} className={`mt-3 ${bigButton}`} onClick={() => setAll(!all)}>{all ? 'Réduire' : 'Voir mes récompenses'}</Button>
      </Section>
    </Page>
  )
}
