/** Relecture de ce que Claude a relevé dans un cours ou un TD, avant de l'ajouter au chapitre. */
import { useState, type ReactNode } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { useChatMessage, type ChatMessage, type PageSource } from '../../data/relay-db'
import { formatMinutes } from '../../domain/dates'
import { exerciseStageLabels, knowledgeKindLabels } from '../../domain/labels'
import type { RelayProposal } from '../../domain/relay'
import type { Chapter } from '../../domain/schema'
import { addProposal, type AddedCounts, type ProposalChoice } from '../../pedagogy/proposal-service'
import { isIncomplete, reasonsToCheck, UNREADABLE, type Transcribed } from '../../pedagogy/transcription'
import { markProposalAdded } from '../../relay/chat-service'
import { chapterThread, threadPath } from '../../relay/threads'
import { TextArea } from '../components/fields'
import { MathText } from '../components/MathText'
import { PageImages } from '../components/page-image'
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
const reasonsOf = (item: RelayProposal['knowledge'][number]) => reasonsToCheck(item, item.content, item.kind === 'demonstration')
const plural = (count: number) => (count > 1 ? 's' : '')

function Review({ message, chapter, proposal: received }: { message: ChatMessage; chapter: Chapter; proposal: RelayProposal }) {
  /** Copie de travail : l'étudiant y corrige ce que Claude a mal lu. */
  const [proposal, setProposal] = useState(received)
  // Ce qui est incertain n'est pas coché d'avance : il entre dans le cours une fois comparé avec la page.
  const [choice, setChoice] = useState<ProposalChoice>({
    knowledge: received.knowledge.filter((k) => reasonsOf(k).length === 0).map((k) => k.key),
    skills: received.skills.map((s) => s.key),
    exercises: received.exercises.flatMap((e, i) => (reasonsToCheck(e, e.statement).length === 0 ? [i] : [])),
  })
  const [verified, setVerified] = useState<string[]>([])
  // D'après le texte reçu : une correction ne fait pas disparaître la demande de comparaison.
  const pointReasons = received.knowledge.map((k) => (verified.includes(`c:${k.key}`) ? [] : reasonsOf(k)))
  const exerciseReasons = received.exercises.map((e, i) => (verified.includes(`e:${i}`) ? [] : reasonsToCheck(e, e.statement)))
  const [added, setAdded] = useState<AddedCounts | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const sources = message.analysis!.sources
  const count = choice.knowledge.length + choice.skills.length + choice.exercises.length
  const waiting = [...pointReasons, ...exerciseReasons].filter((reasons) => reasons.length > 0).length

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
  const editPoint = (key: string, patch: Partial<RelayProposal['knowledge'][number]>) => setProposal({ ...proposal, knowledge: proposal.knowledge.map((k) => (k.key === key ? { ...k, ...patch } : k)) })
  const editExercise = (index: number, patch: Partial<RelayProposal['exercises'][number]>) => setProposal({ ...proposal, exercises: proposal.exercises.map((e, i) => (i === index ? { ...e, ...patch } : e)) })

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
        {waiting > 0 && (
          <div className="mt-3"><Notice>
            {waiting > 1 ? `${waiting} éléments n’ont pas été ajoutés : ils sont` : '1 élément n’a pas été ajouté : il est'} encore à comparer avec ta page.{' '}
            <button type="button" className="font-semibold text-accent" onClick={() => setAdded(null)}>Continuer la relecture</button>
          </Notice></div>
        )}
      </Page>
    )
  }
  return (
    <Page back={{ to: threadPath(chapterThread(chapter.id)), label: 'Discussion' }} eyebrow={chapter.title} title="Contenu relevé">
      <div className="mb-5 space-y-3">
        <Notice>Relevé par Claude, qui peut se tromper ou en oublier. Compare avec ton cours et décoche ce qui ne convient pas.</Notice>
        {waiting > 0 && <Notice>À comparer avec ta page avant l’ajout : {waiting}. Ce sont les passages incertains, les schémas et les démonstrations manuscrites.</Notice>}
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
            {proposal.knowledge.map((k, i) => {
              const reasons = pointReasons[i]!
              return (
                <Row key={k.key} checked={choice.knowledge.includes(k.key)} locked={reasons.length > 0} title={k.title} onToggle={() => setChoice({ ...choice, knowledge: toggle(choice.knowledge, k.key) })}>
                  <p className="mt-0.5 text-sm text-muted">{knowledgeKindLabels[k.kind]}, {source(k.page)}</p>
                  <Compare
                    item={k} text={k.content} reasons={reasons} sources={sources}
                    onEdit={(content) => editPoint(k.key, { content })}
                    onWholePage={() => editPoint(k.key, { figures: k.figures?.map((f) => ({ ...f, top: 0, bottom: 100 })) })}
                    onVerified={() => {
                      setVerified([...verified, `c:${k.key}`])
                      setChoice({ ...choice, knowledge: [...choice.knowledge.filter((key) => key !== k.key), k.key] })
                    }}
                  />
                </Row>
              )
            })}
          </Rows>
        </Section>
      )}
      {proposal.exercises.length > 0 && (
        <Section title={`Exercices (${proposal.exercises.length})`}>
          <Rows>
            {proposal.exercises.map((e, i) => {
              const reasons = exerciseReasons[i]!
              return (
                <Row key={i} checked={choice.exercises.includes(i)} locked={reasons.length > 0} title={e.title} onToggle={() => setChoice({ ...choice, exercises: toggle(choice.exercises, i) })}>
                  <p className="mt-0.5 text-sm text-muted">{exerciseStageLabels[e.stage]}, {formatMinutes(e.minutes)}, {source(e.page)}</p>
                  <Compare
                    item={e} text={e.statement} reasons={reasons} sources={sources}
                    onEdit={(statement) => editExercise(i, { statement })}
                    onWholePage={() => editExercise(i, { figures: e.figures?.map((f) => ({ ...f, top: 0, bottom: 100 })) })}
                    onVerified={() => {
                      setVerified([...verified, `e:${i}`])
                      setChoice({ ...choice, exercises: [...choice.exercises.filter((n) => n !== i), i] })
                    }}
                  />
                </Row>
              )
            })}
          </Rows>
        </Section>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      <Card className="sticky bottom-[calc(env(safe-area-inset-bottom)+4rem)] shadow-lg md:bottom-4">
        <Button variant="primary" className="w-full" disabled={busy || count === 0} onClick={() => void save()}>{busy ? 'Un instant…' : `Ajouter ${count} élément${plural(count)}`}</Button>
        {waiting > 0 && <p className="mt-2 text-center text-sm text-muted">{waiting > 1 ? `${waiting} autres attendent` : '1 autre attend'} ta vérification.</p>}
      </Card>
    </Page>
  )
}

/** Le texte relevé, sous la page d'où il vient. Rien n'est chargé tant que ce n'est pas ouvert. */
function Compare({ item, text, reasons, sources, onEdit, onWholePage, onVerified }: {
  item: Transcribed
  text: string
  reasons: string[]
  sources: PageSource[]
  onEdit: (text: string) => void
  onWholePage: () => void
  onVerified: () => void
}) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const sent = item.page === null ? undefined : sources[item.page - 1]
  const figures = (item.figures ?? []).flatMap((f, i) => {
    const from = sources[f.page - 1]
    return from?.documentId && from.documentId === sent?.documentId && from.page ? [{ page: from.page, top: f.top, bottom: f.bottom, label: `Schéma ${i + 1}` }] : []
  })
  if (!text && !sent) return null
  const incomplete = isIncomplete(text)
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="flex min-h-11 items-center text-[15px] font-medium text-accent">
        {reasons.length > 0 ? <span>Comparer avec ma page <span className="block text-sm font-normal text-danger">À vérifier : {reasons.join(', ')}</span></span> : sent ? 'Lire et comparer' : 'Lire'}
      </summary>
      {open && (
        <div className="space-y-3 pb-3">
          {sent?.documentId && sent.page
            ? <PageImages documentId={sent.documentId} bands={[{ page: sent.page, label: `${sent.name}, page ${sent.page}` }]} />
            : sent && <p className="text-sm text-muted">La photo n’a pas été gardée : compare avec ta feuille.</p>}
          {(item.doubts?.length ?? 0) > 0 && (
            <div className="rounded-xl border border-line px-3 py-2.5 text-[15px]">
              <p className="font-semibold">Claude hésite</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">{item.doubts!.map((doubt) => <li key={doubt}><MathText text={doubt} /></li>)}</ul>
            </div>
          )}
          <MathText text={text} className="rounded-xl bg-bg px-3 py-2.5 text-[15px]" />
          {editing && <TextArea label="Texte à corriger (formules entre $)" value={text} onChange={onEdit} rows={8} />}
          {figures.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium text-muted">{figures.length > 1 ? 'Schémas gardés en image, tels que tu les as dessinés' : 'Schéma gardé en image, tel que tu l’as dessiné'}</p>
              <PageImages documentId={sent!.documentId!} bands={figures} />
              {figures.some((f) => f.top > 0 || f.bottom < 100) && <Button className="w-full" onClick={onWholePage}>Mal cadré : garder la page entière</Button>}
            </div>
          )}
          {incomplete && <p className="text-sm text-danger">Remplace chaque {UNREADABLE} par ce qui est écrit sur ta page.</p>}
          <div className="flex flex-wrap gap-2">
            <Button className="flex-1" onClick={() => setEditing(!editing)}>{editing ? 'Fermer la correction' : 'Corriger'}</Button>
            {reasons.length > 0 && (
              <Button
                variant="primary" className="flex-1" disabled={incomplete}
                onClick={() => {
                  setOpen(false)
                  setEditing(false)
                  onVerified()
                }}
              >
                C’est conforme
              </Button>
            )}
          </div>
        </div>
      )}
    </details>
  )
}

const Rows = ({ children }: { children: ReactNode }) => <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-surface">{children}</ul>

function Row({ checked, locked = false, title, onToggle, children }: { checked: boolean; locked?: boolean; title: string; onToggle: () => void; children: ReactNode }) {
  return (
    <li className="flex gap-1 py-2 pr-4 pl-1.5">
      <label className="grid size-11 shrink-0 place-items-center">
        <input type="checkbox" aria-label={title} className="size-5 accent-accent disabled:opacity-40" checked={checked} disabled={locked} onChange={onToggle} />
      </label>
      <div className="min-w-0 flex-1 py-2">
        <p className="leading-snug break-words">{title}</p>
        {children}
      </div>
    </li>
  )
}
