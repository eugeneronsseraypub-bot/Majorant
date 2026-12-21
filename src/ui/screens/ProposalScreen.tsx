/** Relecture de ce que Claude a relevé dans un cours ou un TD, avant de l'ajouter au chapitre. */
import { useState, type ReactNode } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { useChatMessage, type ChatMessage } from '../../data/relay-db'
import { formatMinutes } from '../../domain/dates'
import { exerciseStageLabels, knowledgeKindLabels } from '../../domain/labels'
import type { RelayProposal } from '../../domain/relay'
import type { Chapter } from '../../domain/schema'
import { addProposal, type AddedCounts, type ProposalChoice } from '../../pedagogy/proposal-service'
import { markProposalAdded } from '../../relay/chat-service'
import { chapterThread, threadPath } from '../../relay/threads'
import { MathText } from '../components/MathText'
import { Button, ButtonLink, Card, Empty, Meta, Notice, Page, Section } from '../components/primitives'
import { useWorkspace } from '../workspace'

export function ProposalScreen() {
  const { id = '' } = useParams()
  const { chapter } = useWorkspace()
  const message = useChatMessage(id)
  if (message === undefined) return null
  if (!message?.proposal || !message.analysis) return <Navigate to="/assistant" replace />
  const owner = chapter(message.analysis.chapterId)
  if (!owner) {
    return (
      <Page back={{ to: '/', label: 'Aujourd’hui' }} title="Contenu relevé">
        <Empty title="Ce chapitre n’existe plus">Relance l’analyse depuis un autre chapitre.</Empty>
      </Page>
    )
  }
  return <Review key={id} message={message} chapter={owner} proposal={message.proposal} />
}

const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value])

function Review({ message, chapter, proposal }: { message: ChatMessage; chapter: Chapter; proposal: RelayProposal }) {
  const [choice, setChoice] = useState<ProposalChoice>({ knowledge: proposal.knowledge.map((k) => k.key), skills: proposal.skills.map((s) => s.key), exercises: proposal.exercises.map((_, i) => i) })
  const [added, setAdded] = useState<AddedCounts | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const sources = message.analysis!.sources
  const count = choice.knowledge.length + choice.skills.length + choice.exercises.length

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      setAdded(await addProposal(chapter, proposal, sources, choice))
      await markProposalAdded(message.id)
    } catch {
      setError('L’ajout a échoué. Rien n’a été modifié.')
    } finally {
      setBusy(false)
    }
  }
  const source = (page: number | null): ReactNode => {
    const sent = page === null ? undefined : sources[page - 1]
    if (!sent) return 'Rédigé par Claude'
    const label = `${sent.name}${sent.page ? `, page ${sent.page}` : ''}`
    return sent.documentId ? <Link to={`/document/${sent.documentId}${sent.page ? `?page=${sent.page}` : ''}`} className="font-medium text-accent">{label}</Link> : label
  }
  const exercisesOf = (key: string) => proposal.exercises.filter((e, i) => e.skills.includes(key) && choice.exercises.includes(i)).length

  if (added) {
    const total = added.knowledge + added.skills + added.exercises
    return (
      <Page back={{ to: `/chapitre/${chapter.id}`, label: chapter.title }} title="Contenu relevé">
        <Empty
          title={total > 0 ? 'Ajouté au chapitre' : 'Rien de nouveau'}
          action={<><ButtonLink to="/" variant="primary">Voir mon programme</ButtonLink><ButtonLink to={`/chapitre/${chapter.id}`}>Ouvrir le chapitre</ButtonLink></>}
        >
          {total > 0
            ? `Compétences : ${added.skills}. Points de cours : ${added.knowledge}. Exercices : ${added.exercises}. Ton programme du soir en tient compte dès maintenant.`
            : 'Tout ce que tu as gardé était déjà dans ce chapitre.'}
        </Empty>
      </Page>
    )
  }
  return (
    <Page back={{ to: threadPath(chapterThread(chapter.id)), label: 'Discussion' }} eyebrow={chapter.title} title="Contenu relevé">
      <div className="mb-5 space-y-3">
        <Notice>Relevé par Claude, qui peut se tromper ou en oublier. Compare avec ton cours et décoche ce qui ne convient pas.</Notice>
        {message.added && <Notice>Déjà ajouté. Ce qui existe déjà ne sera pas doublé.</Notice>}
      </div>

      {proposal.skills.length > 0 && (
        <Section title={`Compétences (${proposal.skills.length})`}>
          <Rows>
            {proposal.skills.map((s) => (
              <Row key={s.key} checked={choice.skills.includes(s.key)} title={s.label} onToggle={() => setChoice({ ...choice, skills: toggle(choice.skills, s.key) })}>
                <Meta danger={exercisesOf(s.key) < 2} items={[exercisesOf(s.key) > 1 ? `${exercisesOf(s.key)} exercices` : exercisesOf(s.key) === 1 ? '1 seul exercice' : 'Aucun exercice']} />
              </Row>
            ))}
          </Rows>
        </Section>
      )}
      {proposal.knowledge.length > 0 && (
        <Section title={`Cours à réciter (${proposal.knowledge.length})`}>
          <Rows>
            {proposal.knowledge.map((k) => (
              <Row key={k.key} checked={choice.knowledge.includes(k.key)} title={k.title} onToggle={() => setChoice({ ...choice, knowledge: toggle(choice.knowledge, k.key) })} detail={k.content}>
                <p className="mt-0.5 text-sm text-muted">{knowledgeKindLabels[k.kind]}, {source(k.page)}</p>
              </Row>
            ))}
          </Rows>
        </Section>
      )}
      {proposal.exercises.length > 0 && (
        <Section title={`Exercices (${proposal.exercises.length})`}>
          <Rows>
            {proposal.exercises.map((e, i) => (
              <Row key={i} checked={choice.exercises.includes(i)} title={e.title} onToggle={() => setChoice({ ...choice, exercises: toggle(choice.exercises, i) })} detail={e.statement}>
                <p className="mt-0.5 text-sm text-muted">{exerciseStageLabels[e.stage]}, {formatMinutes(e.minutes)}, {source(e.page)}</p>
              </Row>
            ))}
          </Rows>
        </Section>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      <Card className="sticky bottom-[calc(env(safe-area-inset-bottom)+4rem)] shadow-lg md:bottom-4">
        <Button variant="primary" className="w-full" disabled={busy || count === 0} onClick={() => void save()}>{busy ? 'Un instant…' : `Ajouter ${count} élément${count > 1 ? 's' : ''}`}</Button>
      </Card>
    </Page>
  )
}

const Rows = ({ children }: { children: ReactNode }) => <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-surface">{children}</ul>

function Row({ checked, title, detail, onToggle, children }: { checked: boolean; title: string; detail?: string; onToggle: () => void; children: ReactNode }) {
  return (
    <li className="flex gap-1 py-2 pr-4 pl-1.5">
      <label className="grid size-11 shrink-0 place-items-center">
        <input type="checkbox" aria-label={title} className="size-5 accent-accent" checked={checked} onChange={onToggle} />
      </label>
      <div className="min-w-0 flex-1 py-2">
        <p className="leading-snug break-words">{title}</p>
        {children}
        {detail && (
          <details>
            <summary className="flex min-h-11 items-center text-[15px] font-medium text-accent">Lire</summary>
            <MathText text={detail} className="rounded-xl bg-bg px-3 py-2.5 text-[15px]" />
          </details>
        )}
      </div>
    </li>
  )
}
