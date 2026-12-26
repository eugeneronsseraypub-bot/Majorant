/** Tous les exercices au même endroit : ceux de la liste, ceux de Jarvis, puis chaque chapitre. */
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { contentOrigin, exerciseStageLabels } from '../../domain/labels'
import type { Exercise } from '../../domain/schema'
import { fold, searchTerms } from '../../documents/text'
import { exerciseState, pickedExercises } from '../../pedagogy/picked'
import { exerciseGroups, listedToday, type ExerciseGroup } from '../../planning/day-list'
import { buildDayPlan } from '../../planning/engine'
import { ButtonLink, Dot, Empty, List, Meta, Page, RowChevron, Section } from '../components/primitives'
import { PickButton, SubjectChips } from '../day-list'
import { ExerciseSheet } from '../practice-sheets'
import { useWorkspace } from '../workspace'

/** Au-delà, mieux vaut préciser la recherche. */
const MAX_FOUND = 60

export function ExercisesScreen() {
  const { ws, now, today, chapter, subject } = useWorkspace()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const [unfolded, setUnfolded] = useState<string[]>([])
  const [opened, setOpened] = useState<string | null>(null)
  // Une matière supprimée, ou une adresse abîmée, montre tout.
  const subjectId = subject(params.get('matiere'))?.id ?? null
  const plan = useMemo(() => buildDayPlan(ws, now), [ws, now])
  const listed = useMemo(() => listedToday(plan), [plan])
  const terms = searchTerms(query)
  const groups = useMemo(() => {
    const wanted = searchTerms(query)
    return exerciseGroups(ws, today, subjectId, (text) => wanted.every((term) => fold(text).includes(term)))
  }, [ws, today, subjectId, query])
  const subjects = useMemo(() => {
    const own = new Set(exerciseGroups(ws, today, null, () => true).map((g) => g.subjectId))
    return ws.subjects.filter((s) => own.has(s.id))
  }, [ws, today])
  const inSubject = (e: Exercise) => subjectId === null || chapter(e.chapterId)?.subjectId === subjectId
  const picks = pickedExercises(ws).filter(inSubject)
  const jarvis = ws.exercises.filter((e) => (e.picked?.by === 'claude' || e.picked?.question) && !picks.includes(e) && inSubject(e)).reverse()
  const exercise = ws.exercises.find((e) => e.id === opened)

  const rows = (exercises: Exercise[], withChapter = false) => (
    <List>
      {exercises.map((e) => (
        <li key={e.id} className="flex items-center pr-1.5">
          <button type="button" onClick={() => setOpened(e.id)} className="min-w-0 flex-1 py-3 pl-4 text-left">
            <span className="block leading-snug break-words">{e.title}</span>
            <Meta items={[withChapter && chapter(e.chapterId)?.title, exerciseStageLabels[e.stage], exerciseState(e, ws), listed.has(e.id) && !e.picked && 'Prévu aujourd’hui', e.origin === 'genere' && !e.transcribed && contentOrigin(e)]} />
          </button>
          <PickButton exercise={e} />
        </li>
      ))}
    </List>
  )
  const found = groups.flatMap((g) => g.exercises)
  const byChapter = (list: ExerciseGroup[]) => (
    <div className="space-y-2">
      {list.map((g) => {
        const isOpen = unfolded.includes(g.chapterId)
        return (
          <div key={g.chapterId}>
            <button type="button" aria-expanded={isOpen} onClick={() => setUnfolded(isOpen ? unfolded.filter((id) => id !== g.chapterId) : [...unfolded, g.chapterId])} className="flex min-h-13 w-full items-center gap-3 rounded-2xl bg-surface px-4 py-3 text-left">
              <Dot color={subject(g.subjectId)?.color ?? 'gris'} />
              <span className="min-w-0 flex-1 leading-snug break-words">{g.title}</span>
              <span className="shrink-0 text-sm text-muted tabular-nums">{g.exercises.length}</span>
              <span className={isOpen ? 'rotate-90' : ''}><RowChevron /></span>
            </button>
            {isOpen && <div className="mt-2 mb-4">{rows(g.exercises)}</div>}
          </div>
        )
      })}
    </div>
  )
  const current = groups.filter((g) => g.current)
  const others = groups.filter((g) => !g.current)

  return (
    <Page back={{ to: '/', label: 'Aujourd’hui' }} title="Choisir un exercice" eyebrow="Le bouton + le met dans ta liste du jour.">
      {ws.exercises.length === 0 ? (
        <Empty title="Aucun exercice enregistré" action={<ButtonLink to="/matieres" variant="primary">Voir mes matières</ButtonLink>}>
          Ouvre un chapitre pour y noter les exercices de ton TD, ou fais analyser le TD.
        </Empty>
      ) : (
        <>
          <input type="search" aria-label="Rechercher un exercice" placeholder="Un titre, un chapitre, une compétence" className="input mb-3 border-transparent bg-sunken" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="mb-6"><SubjectChips label="Matière" subjects={subjects} value={subjectId} onChange={(id) => setParams(id ? { matiere: id } : {}, { replace: true })} /></div>
          {terms.length > 0 ? (
            <Section title={found.length === 0 ? 'Aucun exercice trouvé' : `${found.length} exercice${found.length > 1 ? 's' : ''}`}>
              {found.length > 0 ? rows(found.slice(0, MAX_FOUND), true) : <p className="px-1 text-[15px] text-muted">Essaie un autre mot, ou le nom du chapitre.</p>}
              {found.length > MAX_FOUND && <p className="mt-2 px-1 text-[15px] text-muted">Les {MAX_FOUND} premiers sont affichés : précise ta recherche.</p>}
            </Section>
          ) : (
            <>
              {picks.length > 0 && <Section title="Dans ma liste">{rows(picks, true)}</Section>}
              {jarvis.length > 0 && <Section title="Déjà proposés par Jarvis">{rows(jarvis, true)}</Section>}
              {current.length > 0 && <Section title="Chapitres du moment">{byChapter(current)}</Section>}
              {others.length > 0 && <Section title={current.length > 0 ? 'Autres chapitres' : 'Par chapitre'}>{byChapter(others)}</Section>}
            </>
          )}
        </>
      )}
      {exercise && <ExerciseSheet exercise={exercise} onClose={() => setOpened(null)} />}
    </Page>
  )
}
