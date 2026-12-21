/** Séance guidée d'une compétence : une seule chose à faire à la fois, du cours au transversal. */
import { MascotLine } from '../jarvis'
import { Check } from 'lucide-react'
import { useState } from 'react'
import { Navigate, useLocation, useParams } from 'react-router-dom'
import { formatMinutes } from '../../domain/dates'
import { skillLevelLabels, stageLabels } from '../../domain/labels'
import { SESSION_STEPS, skillSession, verdict, type SessionStep, type SkillSession } from '../../pedagogy/session'
import { Button, Card, FoldedSection, List, Page, Section } from '../components/primitives'
import { ErrorList } from '../error-list'
import { NextStep, PracticePanels, type PracticePanel } from '../practice-panels'
import { useWorkspace } from '../workspace'

export function SessionScreen() {
  const { id = '' } = useParams()
  const { ws, today, chapter } = useWorkspace()
  const fromToday = (useLocation().state as { from?: string } | null)?.from === 'accueil'
  const [panel, setPanel] = useState<PracticePanel | null>(null)
  const skill = ws.skills.find((s) => s.id === id)
  if (!skill) return <Navigate to="/matieres/competences" replace />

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
      <MascotLine place="seance" />
      <p className="-mt-2 mb-5 text-[15px]">
        <span className="font-semibold">{skillLevelLabels[mastery.level]}.</span>
        {mastery.missing && <span className="text-muted"> {mastery.missing}</span>}
      </p>

      {pause && (
        <Card className="mb-3">
          <p className="font-medium">Pause</p>
          <p className="text-[15px] text-muted">{pause}</p>
        </Card>
      )}
      {next ? <NextStep label="Maintenant" next={next} onOpen={setPanel} /> : !pause && <Finished session={session} />}

      <Section title="Progression">
        <ol className="divide-y divide-line overflow-hidden rounded-2xl bg-surface">
          {steps.map((step, i) => <Step key={step.stage} step={step} number={i + 1} />)}
        </ol>
      </Section>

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

function Step({ step: { stage, state, detail }, number }: { step: SessionStep; number: number }) {
  const done = state === 'validee'
  return (
    <li className="flex items-center gap-3 px-4 py-3" aria-label={`Étape ${number} sur ${SESSION_STEPS}, ${stageLabels[stage]}, ${stateLabels[state]}`}>
      <span aria-hidden className={`grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold ${done ? 'bg-accent text-on-accent' : state === 'a_reprendre' ? 'bg-danger-soft text-danger' : 'bg-sunken'}`}>
        {done ? <Check size={16} strokeWidth={3} /> : number}
      </span>
      <span className="min-w-0">
        <span className="block leading-snug font-medium">{stageLabels[stage]}</span>
        <span className={`text-sm ${state === 'a_reprendre' ? 'font-medium text-danger' : 'text-muted'}`}>{detail}</span>
      </span>
    </li>
  )
}
