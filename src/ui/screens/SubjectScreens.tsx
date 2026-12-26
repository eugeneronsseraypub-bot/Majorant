import { useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { addPcsiSubjects } from '../../data/commands'
import { formatDueDate } from '../../domain/dates'
import { chapterStatusLabels, skillLevelLabels } from '../../domain/labels'
import type { Skill } from '../../domain/schema'
import { chapterMastery, MAX_LEVEL, skillMastery, SOLID_LEVEL, subjectMastery } from '../../pedagogy/mastery'
import { TaskList } from '../components/items'
import { AddButton, Button, Dot, Empty, FoldedSection, List, MasteryBar, Meta, Page, RowChevron, Section, SubNav } from '../components/primitives'
import { ChapterForm, SubjectForm } from '../forms'
import { PathwayCard, pathwaySummary } from '../pathway'
import { useWorkspace } from '../workspace'
import { DocumentList } from './DocumentScreens'

export const courseLinks = [
  { to: '/matieres', label: 'Matières' },
  { to: '/documents', label: 'Documents' },
]
export const progressLinks = [
  { to: '/progression', label: 'Aperçu' },
  { to: '/progression/competences', label: 'Compétences' },
  { to: '/progression/erreurs', label: 'Erreurs' },
  { to: '/progression/defis', label: 'Défis' },
]

const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`

export function SubjectsScreen() {
  const { ws, today } = useWorkspace()
  const [adding, setAdding] = useState(false)
  return (
    <Page title="Cours" action={<AddButton label="Ajouter une matière" onClick={() => setAdding(true)} />}>
      <SubNav links={courseLinks} />
      {ws.subjects.length === 0 ? (
        <Empty
          title="Aucune matière"
          action={
            <>
              <Button variant="primary" onClick={() => void addPcsiSubjects()}>Ajouter les matières de PCSI</Button>
              <Button onClick={() => setAdding(true)}>Créer une matière</Button>
            </>
          }
        />
      ) : (
        <List>
          {ws.subjects.map((s) => (
            <li key={s.id}>
              <Link to={`/matiere/${s.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3">
                <Dot color={s.color} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium break-words">{s.name}</span>
                  <span className="text-sm text-muted">{pathwaySummary(ws, s, today)}</span>
                </span>
                <MasteryBar value={subjectMastery(s.id, ws.chapters, ws.skills, ws.attempts)} />
                <RowChevron />
              </Link>
            </li>
          ))}
        </List>
      )}
      {adding && <SubjectForm onClose={() => setAdding(false)} />}
    </Page>
  )
}

export function SubjectScreen() {
  const { id = '' } = useParams()
  const { ws, today, subject } = useWorkspace()
  const navigate = useNavigate()
  const [panel, setPanel] = useState<'edit' | 'chapter' | null>(null)
  const current = subject(id)
  if (!current) return <Navigate to="/matieres" replace />
  const chapters = ws.chapters.filter((c) => c.subjectId === id)
  const tasks = ws.tasks.filter((t) => t.subjectId === id && t.status !== 'termine')
  const documents = ws.documents.filter((d) => d.subjectId === id && d.chapterIds.length === 0)
  return (
    <Page
      back={{ to: '/matieres', label: 'Matières' }}
      title={current.name}
      eyebrow={<MasteryBar value={subjectMastery(id, ws.chapters, ws.skills, ws.attempts)} />}
      action={<Button onClick={() => setPanel('edit')}>Modifier</Button>}
    >
      <PathwayCard subject={current} />
      <Section title="Chapitres" aside={<Button variant="ghost" className="-mr-3" onClick={() => setPanel('chapter')}>Ajouter</Button>}>
        {chapters.length === 0 ? (
          <Empty title="Aucun chapitre">Ajoute les chapitres au fur et à mesure du cours.</Empty>
        ) : (
          <List>
            {chapters.map((c) => (
              <li key={c.id}>
                <Link to={`/chapitre/${c.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium break-words">{c.title}</span>
                    <Meta items={[chapterStatusLabels[c.status], c.nextReviewOn && (c.nextReviewOn <= today ? 'À réviser' : `Révision : ${formatDueDate(c.nextReviewOn, today).toLowerCase()}`)]} />
                  </span>
                  <MasteryBar value={chapterMastery(c, ws.skills, ws.attempts)} />
                  <RowChevron />
                </Link>
              </li>
            ))}
          </List>
        )}
      </Section>
      {tasks.length > 0 && <Section title="Tâches en cours"><TaskList tasks={tasks} /></Section>}
      {documents.length > 0 && <Section title="Documents"><DocumentList documents={documents} /></Section>}
      {panel === 'edit' && <SubjectForm subject={current} onClose={() => setPanel(null)} onDeleted={() => navigate('/matieres', { replace: true })} />}
      {panel === 'chapter' && <ChapterForm subjectId={id} onClose={() => setPanel(null)} />}
    </Page>
  )
}

export function SkillsScreen() {
  const { ws, subject, chapter } = useWorkspace()
  const levels = new Map(ws.skills.map((s) => [s.id, skillMastery(s.id, ws.attempts).level]))
  const level = (s: Skill) => levels.get(s.id) ?? 0
  const weak = ws.skills.filter((s) => level(s) > 0 && level(s) < SOLID_LEVEL).sort((a, b) => level(a) - level(b))
  const known = new Set(ws.chapters.filter((c) => c.status === 'connu').map((c) => c.id))
  const unassessed = ws.skills.filter((s) => level(s) === 0 && !known.has(s.chapterId))
  const declared = ws.skills.filter((s) => level(s) === 0 && known.has(s.chapterId))
  const solid = ws.skills.filter((s) => level(s) >= SOLID_LEVEL)
  const mastered = solid.filter((s) => level(s) === MAX_LEVEL).length

  const list = (skills: Skill[]) => (
    <List>
      {skills.map((s) => {
        const parent = chapter(s.chapterId)
        return (
          <li key={s.id}>
            <Link to={`/seance/${s.id}`} className="flex items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block leading-snug break-words">{s.label}</span>
                <Meta subject={subject(parent?.subjectId ?? null)} items={[parent?.title, level(s) > 0 && skillLevelLabels[level(s)]]} />
              </span>
              <RowChevron />
            </Link>
          </li>
        )
      })}
    </List>
  )

  return (
    <Page title="Progression">
      <SubNav links={progressLinks} />
      {ws.skills.length === 0 ? (
        <Empty title="Aucune compétence suivie">Ouvre un chapitre et liste ce que tu dois savoir faire. Les plus fragiles apparaîtront ici.</Empty>
      ) : (
        <>
          <p className="mb-5 px-1 text-[15px] text-muted">
            {plural(ws.skills.length, 'compétence')}, dont {mastered} {mastered > 1 ? 'maîtrisées' : 'maîtrisée'}.
          </p>
          {weak.length > 0 && <Section title="À renforcer" aside={weak.length}>{list(weak)}</Section>}
          {unassessed.length > 0 && <Section title="À évaluer" aside={unassessed.length}>{list(unassessed)}</Section>}
          {declared.length > 0 && <FoldedSection title={`Dans tes chapitres connus, pas encore testées (${declared.length})`}>{list(declared)}</FoldedSection>}
          {solid.length > 0 && <FoldedSection title={`Solides (${solid.length})`}>{list(solid)}</FoldedSection>}
        </>
      )}
    </Page>
  )
}
