/** Bilan : ce que la journée a laissé, ce qu'il faut en retenir, et demain. */
import { useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { planTasks } from '../../data/commands'
import { useRelayLink } from '../../data/relay-db'
import { formatLongDate, formatMinutes, isLate } from '../../domain/dates'
import { skillLevelLabels } from '../../domain/labels'
import { dayReview, movableTasks, tomorrowOf, type DayReview } from '../../planning/day-review'
import { effortOn, sternMood } from '../../planning/drive'
import { buildDayPlan } from '../../planning/engine'
import { sendQuestion } from '../../relay/chat-service'
import { JARVIS, JARVIS_CONTEXT } from '../../relay/threads'
import { Mascot } from '../components/Mascot'
import { TaskList } from '../components/items'
import { bigButton, Button, List, Meta, Page, RowChevron, Section } from '../components/primitives'
import { Scene } from '../components/Scene'
import { Speech } from '../components/Speech'
import { CityLink } from '../city/CityLink'
import { useMascot } from '../jarvis'
import { useWorkspace } from '../workspace'

/** Une phrase de faits : ce qui est noté, rien de plus. */
function summary({ attempts, alone, tasks }: DayReview): string {
  const parts = [
    attempts > 0 && `${attempts} essai${attempts > 1 ? 's' : ''}${alone > 0 ? `, dont ${alone} réussi${alone > 1 ? 's' : ''} seul` : ''}`,
    tasks.length > 0 && `${tasks.length} tâche${tasks.length > 1 ? 's' : ''} terminée${tasks.length > 1 ? 's' : ''}`,
  ].filter(Boolean)
  return `${parts.join(' et ')}.`
}

function Tile({ value, label, tone }: { value: ReactNode; label: string; tone: string }) {
  return (
    <div className="flex flex-col-reverse justify-end rounded-2xl bg-surface px-2 py-3.5">
      <dt className="mt-1 text-sm leading-tight text-muted">{label}</dt>
      <dd className={`text-[22px] leading-tight font-semibold tracking-[-0.02em] tabular-nums ${tone}`}>{value}</dd>
    </div>
  )
}

const QUESTION = 'Fais le bilan de ma journée : ce qui a avancé, ce qui coince, et une seule chose à changer demain.'

export function ReviewScreen() {
  const { ws, now, today, subject, chapter } = useWorkspace()
  const navigate = useNavigate()
  const connected = Boolean(useRelayLink())
  const { accessories, prefs } = useMascot('accueil')
  const [moved, setMoved] = useState(0)
  const [detail, setDetail] = useState(false)
  const review = useMemo(() => dayReview(ws, today), [ws, today])
  const tomorrow = useMemo(() => tomorrowOf(ws, now), [ws, now])
  const plan = useMemo(() => buildDayPlan(ws, now), [ws, now])
  const movable = movableTasks(ws, plan.today, today)
  const move = (ids: string[]) => {
    setMoved(moved + ids.length)
    void planTasks(ids, tomorrow.date)
  }
  const good = review.improved.length > 0 || review.fixed > 0
  const effort = effortOn(ws, today, prefs.demand)
  const lacking = effort.goal > 0 && !effort.held
  const mood = good ? (lacking ? 'content' : 'fete') : review.noted ? (lacking ? sternMood(now) : 'content') : isLate(now) ? 'fatigue' : 'neutre'
  const gain = Math.round((review.gain ?? 0) * 100)
  const hasDetail = review.improved.length > 0 || review.tasks.length > 0

  return (
    <Page back={{ to: '/', label: 'Aujourd’hui' }} scene={<Scene kind="nuit" />} title="Bilan" eyebrow={formatLongDate(today)}>
      <Mascot mood={mood} size={158} accessories={accessories} animate={prefs.animations} className="mx-auto -mt-3" />
      <Speech from="top" className="mx-auto mt-4 mb-3 max-w-sm text-center">
        {review.noted ? (
          <>
            <p className="text-[17px] font-semibold">{lacking ? (good ? 'Du progrès, mais pas assez de travail.' : 'Pas encore assez.') : good ? 'Belle journée.' : 'Journée notée.'}</p>
            <p className="mt-0.5 font-normal">{summary(review)}</p>
            {effort.goal > 0 && effort.done > 0 && <p className="mt-0.5 font-normal">{effort.held ? `Objectif de ${formatMinutes(effort.goal)} tenu.` : `${formatMinutes(effort.done)} sur ${formatMinutes(effort.goal)}. ${isLate(now) ? 'Demain, tu commences plus tôt.' : 'La journée n’est pas finie.'}`}</p>}
          </>
        ) : (
          <>
            <p className="text-[17px] font-semibold">Aucune trace aujourd’hui.</p>
            <p className="mt-0.5 font-normal">{lacking ? `Si tu as travaillé, note-le. Sinon, ${isLate(now) ? 'demain se passera autrement.' : 'il est encore temps.'}` : 'Ça ne veut pas dire que tu n’as rien fait.'}</p>
          </>
        )}
      </Speech>
      {review.noted && (
        <dl className="mb-3 grid grid-cols-3 gap-2.5 text-center">
          <Tile tone="text-gold" value={formatMinutes(review.minutes)} label="notées" />
          <Tile tone={gain > 0 ? 'text-gain' : ''} value={review.gain === null ? '–' : gain === 0 ? '0' : `${gain > 0 ? '+' : '−'}${Math.abs(gain)}`} label={`point${Math.abs(gain) > 1 ? 's' : ''} de maîtrise`} />
          <Tile tone="text-accent" value={review.fixed} label={`erreur${review.fixed > 1 ? 's' : ''} corrigée${review.fixed > 1 ? 's' : ''}`} />
        </dl>
      )}
      {hasDetail && <Button variant="primary" aria-expanded={detail} className={`mb-7 ${bigButton}`} onClick={() => setDetail(!detail)}>{detail ? 'Masquer le détail' : 'Voir le détail'}</Button>}
      {!hasDetail && <div className="mb-7" />}
      <CityLink onlyChest />

      {detail && review.improved.length > 0 && (
        <Section title="En progrès">
          <List>
            {review.improved.map(({ skill, level }) => (
              <li key={skill.id} className="flex items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block leading-snug break-words">{skill.label}</span>
                  <Meta items={[chapter(skill.chapterId)?.title]} />
                </span>
                <span className="shrink-0 rounded-full bg-gain-soft px-3 py-1 text-sm font-semibold text-gain">{skillLevelLabels[level]}</span>
              </li>
            ))}
          </List>
        </Section>
      )}
      {detail && review.tasks.length > 0 && <Section title={`Terminé aujourd’hui (${review.tasks.length})`}><TaskList tasks={review.tasks} /></Section>}

      {review.advice.length > 0 && (
        <Section title="À retenir">
          <ul className="space-y-3 px-1">
            {review.advice.map(({ text, to }) => (
              <li key={text} className="border-l-2 border-accent pl-3 text-[16px] leading-snug">
                {text}
                {to && <Link to={to.path} className="flex min-h-11 items-center font-semibold text-accent">{to.label}</Link>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {movable.length > 0 && (
        <Section title="Il reste" aside={movable.length > 1 && <Button variant="ghost" className="-mr-3" onClick={() => move(movable.map((i) => i.refId))}>Tout passer à demain</Button>}>
          <List>
            {movable.map((item) => (
              <li key={item.key} className="flex items-center gap-3 py-2 pr-2 pl-4">
                <span className="min-w-0 flex-1">
                  <span className="block leading-snug break-words">{item.title}</span>
                  <Meta items={[item.reason, formatMinutes(item.minutes)]} />
                </span>
                <Button className="shrink-0 px-3" aria-label={`Passer à demain : ${item.title}`} onClick={() => move([item.refId])}>À demain</Button>
              </li>
            ))}
          </List>
        </Section>
      )}

      <Section title="Demain" aside={tomorrow.minutes > 0 && `${formatMinutes(tomorrow.minutes)} de travail`}>
        <p className="mb-2 px-1 text-[15px] text-muted" aria-live="polite">
          {formatLongDate(tomorrow.date)}. {tomorrow.classes ? `Cours de ${tomorrow.classes.start} à ${tomorrow.classes.end}.` : 'Aucun cours prévu.'}
          {tomorrow.exams.map((d) => <span key={d.id} className="font-medium text-danger"> {d.title}{d.time && ` à ${d.time}`}.</span>)}
          {moved > 0 && ` ${moved} tâche${moved > 1 ? 's' : ''} repoussée${moved > 1 ? 's' : ''}.`}
        </p>
        {tomorrow.items.length > 0 && (
          <List>
            {tomorrow.items.slice(0, 4).map((item) => (
              <li key={item.key} className="flex items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block leading-snug break-words">{item.title}</span>
                  {/* Sans la raison : calculée pour demain, elle dirait « aujourd'hui ». */}
                  <Meta subject={subject(item.subjectId)} items={[formatMinutes(item.minutes)]} />
                </span>
              </li>
            ))}
            <li>
              <Link to="/semaine" className="flex min-h-12 items-center justify-between gap-3 px-4 text-[15px] font-semibold text-accent">Voir la semaine <RowChevron /></Link>
            </li>
          </List>
        )}
      </Section>

      {connected && (
        <Button
          className="mt-3 w-full"
          onClick={() => {
            void sendQuestion({ text: QUESTION, photos: [], subject: null, thread: { id: JARVIS, title: 'Jarvis', context: JARVIS_CONTEXT } })
            navigate('/jarvis')
          }}
        >
          En parler avec Jarvis
        </Button>
      )}
    </Page>
  )
}
