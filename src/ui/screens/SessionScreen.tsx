/** Séance guidée d'une compétence : une seule chose à faire à la fois, du cours au transversal. */
import { Check } from 'lucide-react'
import { useState } from 'react'
import { Link, Navigate, useLocation, useParams } from 'react-router-dom'
import { useRelayLink } from '../../data/relay-db'
import { formatMinutes } from '../../domain/dates'
import { skillLevelLabels, stageLabels } from '../../domain/labels'
import { SESSION_STEPS, skillSession, verdict, type SessionStep, type SkillSession } from '../../pedagogy/session'
import { Button, Card, FoldedSection, List, Page } from '../components/primitives'
import { ErrorList } from '../error-list'
import { Mascot } from '../components/Mascot'
import { Scene } from '../components/Scene'
import { Speech } from '../components/Speech'
import { useMascot } from '../jarvis'
import { NextStep, PracticePanels, type PracticePanel } from '../practice-panels'
import { threadPath } from '../../relay/threads'
import { useWorkspace } from '../workspace'

export function SessionScreen() {
  const { id = '' } = useParams()
  const { ws, today, chapter } = useWorkspace()
  const fromToday = (useLocation().state as { from?: string } | null)?.from === 'accueil'
  const [panel, setPanel] = useState<PracticePanel | null>(null)
  const connected = Boolean(useRelayLink())
  const { reaction, accessories, prefs } = useMascot('seance')
  const skill = ws.skills.find((s) => s.id === id)
  if (!skill) return <Navigate to="/progression/competences" replace />

  const session = skillSession(ws, skill, today)
  const { mastery, steps, errors, done, pause, next } = session
  const parent = chapter(skill.chapterId)
  const minutes = done.reduce((sum, a) => sum + (a.minutes ?? 0), 0)
  return (
    <Page
      back={fromToday ? { to: '/', label: 'Aujourd’hui' } : { to: `/chapitre/${skill.chapterId}`, label: parent?.title ?? 'Chapitre' }}
      eyebrow="Séance guidée"
      title={skill.label}
      action={<Button onClick={() => setPanel({ type: 'skill', id })}>Résultats</Button>}
    >
      <Stepper steps={steps} current={next && (next.type === 'connaissance' ? 'theorie' : next.type === 'exercice' ? next.exercise.stage : next.stage)} />

      {pause && (
        <Card className="mb-3">
          <p className="font-medium">Pause</p>
          <p className="text-[15px] text-muted">{pause}</p>
        </Card>
      )}
      {next ? <NextStep label="Maintenant" next={next} onOpen={setPanel} /> : !pause && <Finished session={session} />}

      {connected && next && <Link to={threadPath(`competence:${id}`)} className="-mt-4 mb-1 inline-flex min-h-11 items-center px-1 text-[16px] font-medium text-accent">Je bloque : demander à Claude</Link>}
      {/* Au bivouac : ce qui manque encore pour monter, dit par Jarvis. */}
      <section aria-label="Ton niveau" className="relative isolate -mx-4 mb-5 flex h-60 items-end gap-3 overflow-hidden px-4 pb-7 md:mx-0 md:rounded-2xl">
        <Scene kind="bivouac" className="-z-10 [mask-image:linear-gradient(transparent,#000_35%)] md:[mask-image:none]" />
        <Mascot mood={reaction.mood} posture="lecture" size={150} accessories={accessories} animate={prefs.animations} />
        <Speech className="mb-6 min-w-0 flex-1">
          {reaction.line && <p aria-live="polite" className="mb-1.5">{reaction.line}</p>}
          <p className={reaction.line ? 'text-sm font-normal text-muted' : ''}><span className="font-semibold text-ink">{skillLevelLabels[mastery.level]}.</span>{mastery.missing && ` ${mastery.missing}`}</p>
        </Speech>
      </section>
      <FoldedSection title="Les six étapes">
        <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-surface">
          {steps.map((step, i) => <Step key={step.stage} step={step} number={i + 1} />)}
        </ul>
      </FoldedSection>

      {errors.length > 0 && <FoldedSection title={`Erreurs à corriger (${errors.length})`}><ErrorList errors={errors.map((c) => c.error)} /></FoldedSection>}

      {done.length > 0 && (
        <FoldedSection title={`Fait aujourd’hui (${done.length}${minutes > 0 ? `, ${formatMinutes(minutes)}` : ''})`}>
          <List>
            {[...done].reverse().map((a) => (
              <li key={a.id} className="px-4 py-3">
                <p className="leading-snug break-words">{a.label}</p>
                <p className="mt-0.5 text-sm text-muted">{verdict(a)}</p>
              </li>
            ))}
          </List>
        </FoldedSection>
      )}
      <PracticePanels panel={panel} chapterId={skill.chapterId} onOpen={setPanel} onClose={() => setPanel(null)} />
    </Page>
  )
}

function Finished({ session: { mastery } }: { session: SkillSession }) {
  return (
    <Card className="mb-7">
      <p className="font-medium">{mastery.missing === null ? 'Compétence maîtrisée, preuves à l’appui.' : 'Rien de plus à faire aujourd’hui.'}</p>
      <p className="text-sm text-muted">{mastery.missing === null ? 'Un échec ultérieur la rouvrirait.' : mastery.missing}</p>
    </Card>
  )
}

const stateLabels: Record<SessionStep['state'], string> = { validee: 'validée', a_reprendre: 'à reprendre', a_faire: 'à faire', absente: 'non vérifiable' }

/** Le chemin d'un coup d'œil : six étapes, celle du moment en toutes lettres. */
function Stepper({ steps, current }: { steps: SessionStep[]; current: SessionStep['stage'] | null }) {
  const index = steps.findIndex((s) => s.stage === current)
  const colors: Record<SessionStep['state'], string> = { validee: 'bg-gain', a_reprendre: 'bg-danger', a_faire: 'bg-sunken', absente: 'border border-line' }
  return (
    <div className="mb-4">
      {current && index >= 0 && (
        <p className="mb-2 flex items-baseline justify-between gap-3 text-[15px]">
          <span className="font-semibold">{stageLabels[current]}</span>
          <span className="shrink-0 text-muted tabular-nums">Étape {index + 1} sur {SESSION_STEPS}</span>
        </p>
      )}
      <ol className="flex h-2.5 items-center gap-1.5">
        {steps.map((step, i) => (
          <li
            key={step.stage}
            aria-label={`Étape ${i + 1} sur ${SESSION_STEPS}, ${stageLabels[step.stage]}, ${stateLabels[step.state]}`}
            aria-current={i === index ? 'step' : undefined}
            className={`flex-1 rounded-full ${i === index ? 'fill h-2.5' : `h-1.5 ${colors[step.state]}`}`}
          />
        ))}
      </ol>
    </div>
  )
}

function Step({ step: { stage, state, detail }, number }: { step: SessionStep; number: number }) {
  const done = state === 'validee'
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <span aria-hidden className={`grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold ${done ? 'bg-gain-soft text-gain' : state === 'a_reprendre' ? 'bg-danger-soft text-danger' : 'bg-sunken'}`}>
        {done ? <Check size={16} strokeWidth={3} /> : number}
      </span>
      <span className="min-w-0">
        <span className="block leading-snug font-medium">{stageLabels[stage]}</span>
        <span className={`text-sm ${state === 'a_reprendre' ? 'font-medium text-danger' : 'text-muted'}`}>{detail}</span>
      </span>
    </li>
  )
}
