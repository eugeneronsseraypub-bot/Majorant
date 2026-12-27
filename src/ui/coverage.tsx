/** Avancement des chapitres commencés : ce qui est solide, le rythme à tenir et ce qui manque. */
import { useMemo, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useRelayLink } from '../data/relay-db'
import { formatDueDate } from '../domain/dates'
import { chapterPaces, type ChapterPace } from '../planning/training'
import { ButtonLink, Dot, FoldedSection, List, Meta, RowChevron } from './components/primitives'
import { useWorkspace } from './workspace'

const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`

export function CoverageSection() {
  const { ws, today, subject } = useWorkspace()
  const paces = useMemo(() => chapterPaces(ws, today).filter((p) => p.remaining > 0).sort((a, b) => Number(a.waiting) - Number(b.waiting) || (a.waiting ? a.chapter.order - b.chapter.order : 0) || (a.exam?.date ?? '9').localeCompare(b.exam?.date ?? '9') || a.solid / a.skills - b.solid / b.skills), [ws, today])
  const empty = ws.chapters.filter((c) => c.status === 'en_cours' && !ws.skills.some((s) => s.chapterId === c.id))
  const connected = Boolean(useRelayLink())
  if (paces.length + empty.length === 0) return null

  const pace = ({ remaining, exam, perDay, waiting }: ChapterPace) =>
    waiting ? 'Ensuite : il s’ouvre quand les précédents sont entamés' : `${plural(remaining, 'exercice à réussir', 'exercices à réussir')}${exam ? `, ${perDay} par jour jusqu’à : ${exam.title}, ${formatDueDate(exam.date, today).toLowerCase()}` : ''}`
  return (
    <FoldedSection title={`Avancement des chapitres (${paces.length + empty.length})`}>
      <List>
        {empty.map((c) => (
          <Row key={c.id} id={c.id} title={c.title} color={subject(c.subjectId)?.color ?? 'gris'}>
            <Meta danger items={['Compétences à relever dans ton cours']} />
          </Row>
        ))}
        {paces.map((p) => (
          <Row key={p.chapter.id} id={p.chapter.id} title={p.chapter.title} color={subject(p.chapter.subjectId)?.color ?? 'gris'}>
            <Meta items={[`${p.sorted ? 'Au programme, solides' : 'Solides'} : ${p.solid} sur ${p.skills}`, pace(p)]} />
            {p.blocked.length > 0 && <Meta danger items={[`${plural(p.blocked.length, 'compétence', 'compétences')} sans exercice adapté`]} />}
          </Row>
        ))}
      </List>
      {connected && <ButtonLink to="/analyse" className="mt-2 w-full">Faire analyser un cours ou un TD</ButtonLink>}
    </FoldedSection>
  )
}

function Row({ id, title, color, children }: { id: string; title: string; color: Parameters<typeof Dot>[0]['color']; children: ReactNode }) {
  return (
    <li>
      <Link to={`/chapitre/${id}`} className="flex min-h-14 items-center gap-3 px-4 py-3">
        <Dot color={color} />
        <span className="min-w-0 flex-1">
          <span className="block leading-snug break-words">{title}</span>
          {children}
        </span>
        <RowChevron />
      </Link>
    </li>
  )
}
