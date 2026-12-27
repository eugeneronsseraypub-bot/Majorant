import { Camera, ChevronLeft, ChevronRight, Ellipsis, FileText, Plus, ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { mergeDuplicate, type DocumentLinks } from '../../data/commands'
import { findDuplicates, formatSize, importDocuments, rememberPage, type ImportSummary, type PendingPdf } from '../../documents/document-service'
import { processLibrary } from '../../documents/extraction-service'
import { selectDocuments } from '../../documents/passages'
import type { PageRender } from '../../documents/pdf'
import { coverageOf, searchPages, type Coverage, type PageCounts, type PageHit, type SearchResult } from '../../documents/search'
import { fold } from '../../documents/text'
import { usePageCounts } from '../../documents/use-library'
import { useRelayLink } from '../../data/relay-db'
import { documentKindLabels, documentOriginLabels } from '../../domain/labels'
import type { DocumentMeta } from '../../domain/schema'
import { DocumentLinkFields, SubjectChapterFields, useDraft } from '../components/fields'
import { usePdf } from '../components/page-image'
import { checkImport, PdfPicker, PendingPdfList, ReusedSheet } from '../components/pdf'
import { Button, Card, ConfirmButton, Empty, List, Meta, Notice, Page, Section, SubNav } from '../components/primitives'
import { FormSheet } from '../components/Sheet'
import { DocumentForm } from '../forms'
import { PhotoCourseSheet } from '../photo-course'
import { chapterThread, GENERAL } from '../../relay/threads'
import { AskClaude } from '../chat-link'
import { useWorkspace } from '../workspace'
import { courseLinks } from './SubjectScreens'

export function DocumentsScreen() {
  const { ws, subject } = useWorkspace()
  const [files, setFiles] = useState<PendingPdf[] | null>(null)
  const [photographing, setPhotographing] = useState(false)
  const openAnalysis = useAnalysisOf()
  // Dans l'adresse : revenir d'un PDF retrouve la recherche telle quelle.
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const subjectId = params.get('matiere')
  const chapterId = params.get('chapitre')
  const search = (changes: Record<string, string | null>) =>
    setParams(
      (current) => {
        for (const [key, value] of Object.entries(changes)) {
          if (value) current.set(key, value)
          else current.delete(key)
        }
        return current
      },
      { replace: true },
    )
  const counts = usePageCounts()
  const groups = [
    ...ws.subjects.map((s) => ({ title: s.name, documents: ws.documents.filter((d) => d.subjectId === s.id) })),
    { title: 'Non classés', documents: ws.documents.filter((d) => !subject(d.subjectId)) },
  ].filter((group) => group.documents.length > 0)

  return (
    <Page
      title="Cours"
      action={
        <div className="flex shrink-0 gap-2">
          <button type="button" aria-label="Ajouter un cours en photos" title="Ajouter un cours en photos" className="grid size-11 place-items-center rounded-full bg-sunken text-accent" onClick={() => setPhotographing(true)}>
            <Camera size={21} aria-hidden />
          </button>
          <PdfPicker label="Importer des PDF" className="grid size-11 place-items-center rounded-full bg-sunken text-accent" onPick={setFiles}>
            <Plus size={22} aria-hidden />
          </PdfPicker>
        </div>
      }
    >
      <SubNav links={courseLinks} />
      {ws.documents.length === 0 ? (
        <Empty
          title="Aucun document"
          action={
            <>
              <PdfPicker label="Choisir des PDF" className="inline-flex min-h-11 items-center fill rounded-full px-4 text-[15px] font-semibold" onPick={setFiles}>
                Choisir des PDF
              </PdfPicker>
              <Button onClick={() => setPhotographing(true)}>Cours sur papier</Button>
            </>
          }
        >
          Importe tes cours, TD et corrigés. Ils restent sur cet appareil et s’ouvrent hors ligne.
        </Empty>
      ) : (
        <>
          <input
            type="search"
            aria-label="Rechercher un document"
            placeholder="Un mot du cours, un titre, un chapitre"
            className="input mb-5 border-transparent bg-sunken"
            value={query}
            onChange={(e) => search({ q: e.target.value })}
          />
          {query.trim() ? (
            <>
              {ws.chapters.length > 0 && (
                <div className="mb-5">
                  <SubjectChapterFields filter subjectId={subjectId} chapterId={chapterId} onChange={(value) => search({ matiere: value.subjectId, chapitre: value.chapterId })} />
                </div>
              )}
              <SearchResults query={query} subjectId={subjectId} chapterId={chapterId} counts={counts} />
            </>
          ) : (
            <>
              <Duplicates />
              {groups.map((group) => (
                <Section key={group.title} title={group.title} aside={group.documents.length}>
                  <DocumentList documents={group.documents} />
                </Section>
              ))}
              {counts && <CoverageNote coverage={coverageOf(ws.documents, counts)} />}
            </>
          )}
        </>
      )}
      {files && <ImportForm files={files} onClose={() => setFiles(null)} />}
      {photographing && <PhotoCourseSheet onSaved={openAnalysis} onClose={() => setPhotographing(false)} />}
    </Page>
  )
}

/** Après des photos : propose de faire relever le cours, si Claude est connecté et le chapitre connu. */
export function useAnalysisOf(): (document: DocumentMeta) => void {
  const navigate = useNavigate()
  const connected = Boolean(useRelayLink())
  return (document) => {
    const [chapterId] = document.chapterIds
    if (connected && chapterId) navigate('/analyse', { state: { chapterId, documentId: document.id } })
  }
}

const pages = (count: number) => `${count} page${count > 1 ? 's' : ''}`

/** Ce que la recherche ne voit pas. Rien ne s'affiche si toutes les pages ont été lues. */
function CoverageNote({ coverage: { pages: total, pending, unreadable } }: { coverage: Coverage }) {
  if (pending + unreadable === 0) return null
  return (
    <p className="px-1 text-sm text-muted" role="status">
      {pending > 0 && `${pages(pending)} sur ${total} à lire. `}
      {unreadable > 0 && `${pages(unreadable)} sans texte lisible, scannée${unreadable > 1 ? 's' : ''} ou à vérifier : la recherche ne ${unreadable > 1 ? 'les' : 'la'} voit pas.`}
    </p>
  )
}

function Duplicates() {
  const { ws } = useWorkspace()
  const [problem, setProblem] = useState<string | null>(null)
  const groups = useMemo(() => findDuplicates(ws.documents), [ws.documents])
  if (groups.length === 0) return null
  const merge = async (kept: DocumentMeta, copies: DocumentMeta[]) => {
    try {
      for (const copy of copies) await mergeDuplicate(kept.id, copy.id)
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : 'Réunion impossible.')
    }
  }
  return (
    <Section title="Fichiers en double">
      {problem && <Notice tone="danger">{problem}</Notice>}
      <div className="space-y-3">
        {groups.map((group) => {
          const [kept, ...copies] = [...group].sort((a, b) => a.createdAt.localeCompare(b.createdAt)) as [DocumentMeta, ...DocumentMeta[]]
          return (
            <Card key={kept.id} className="space-y-3">
              <p className="text-[15px] [overflow-wrap:anywhere]">
                {[kept, ...copies].map((d) => `« ${d.name} »`).join(' et ')} sont le même fichier.
                <span className="block text-sm text-muted">Les réunir garde « {kept.name} », tous leurs chapitres et tous leurs renvois.</span>
              </p>
              <ConfirmButton className="w-full" label="Réunir" confirmLabel={`Réunir et effacer ${copies.length > 1 ? 'les copies' : 'la copie'} ?`} onConfirm={() => void merge(kept, copies)} />
            </Card>
          )
        })}
      </div>
    </Section>
  )
}

const FIRST_RESULTS = 15
const FIRST_DOCUMENTS = 3

function SearchResults({ query, subjectId, chapterId, counts }: { query: string; subjectId: string | null; chapterId: string | null; counts: Map<string, PageCounts> | undefined }) {
  const { ws, subject, chapter } = useWorkspace()
  const [limit, setLimit] = useState(FIRST_RESULTS)
  const [allNames, setAllNames] = useState(false)
  const [result, setResult] = useState<SearchResult | null>(null)
  const [failed, setFailed] = useState(false)
  const documents = useMemo(
    () => selectDocuments(ws.documents, { subjectId: subjectId ?? undefined, chapterId: chapterId ?? undefined }),
    [ws.documents, subjectId, chapterId],
  )
  // `counts` relance la recherche quand de nouvelles pages viennent d'être lues.
  useEffect(() => {
    let cancelled = false
    const timer = setTimeout(() => {
      searchPages(query, { documents, limit }).then(
        (found) => {
          if (cancelled) return
          setResult(found)
          setFailed(false)
        },
        () => !cancelled && setFailed(true),
      )
    }, 120)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query, documents, limit, counts])

  const words = fold(query).split(/\s+/).filter(Boolean)
  const named = documents.filter((d) => {
    const text = fold([d.name, documentKindLabels[d.kind], subject(d.subjectId)?.name, ...d.chapterIds.map((id) => chapter(id)?.title)].join(' '))
    return words.every((word) => text.includes(word))
  })
  const hits = result?.hits ?? []
  return (
    <>
      {named.length > 0 && (
        <Section title="Documents" aside={named.length}>
          <DocumentList documents={allNames ? named : named.slice(0, FIRST_DOCUMENTS)} />
          {!allNames && named.length > FIRST_DOCUMENTS && <Button variant="ghost" className="w-full" onClick={() => setAllNames(true)}>Afficher les {named.length} documents</Button>}
        </Section>
      )}
      {failed && <Notice tone="danger">La recherche dans le contenu a échoué. Recharge l’application.</Notice>}
      {result && hits.length > 0 && (
        <Section title="Dans le contenu" aside={pages(result.total)}>
          <List>
            {hits.map((hit) => (
              <HitRow key={`${hit.documentId}-${hit.page}`} hit={hit} />
            ))}
          </List>
          {result.total > hits.length && <Button variant="ghost" className="w-full" onClick={() => setLimit(limit + 30)}>Afficher plus de pages</Button>}
        </Section>
      )}
      {result && hits.length === 0 && named.length === 0 && <Empty title="Aucun résultat">Aucune page lue ne contient tous ces mots. Essaie avec moins de mots.</Empty>}
      {result && counts && <CoverageNote coverage={coverageOf(documents, counts)} />}
    </>
  )
}

function HitRow({ hit: { documentId, page, excerpt } }: { hit: PageHit }) {
  const { ws, subject, chapter } = useWorkspace()
  const document = ws.documents.find((d) => d.id === documentId)
  if (!document) return null
  const titles = document.chapterIds.flatMap((id) => chapter(id)?.title ?? [])
  let at = 0
  return (
    <li>
      <Link to={`/document/${documentId}?page=${page}`} className="block px-4 py-3">
        <span className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 leading-snug font-medium [overflow-wrap:anywhere]">{document.name}</span>
          <span className="shrink-0 text-sm font-medium text-accent">Page {page}</span>
        </span>
        <Meta subject={subject(document.subjectId)} items={[!document.subjectId && 'Sans matière', titles.join(', ') || 'Sans chapitre', document.origin === 'genere' && documentOriginLabels.genere]} />
        <span className="mt-1 block text-[15px] leading-snug [overflow-wrap:anywhere]">
          {excerpt.marks.map(([start, end]) => {
            const before = excerpt.text.slice(at, start)
            at = end
            return (
              <span key={start}>
                {before}
                <mark className="rounded bg-accent-soft font-semibold text-ink">{excerpt.text.slice(start, end)}</mark>
              </span>
            )
          })}
          {excerpt.text.slice(at)}
        </span>
      </Link>
    </li>
  )
}

export function ImportForm({ files, links, onClose }: { files: PendingPdf[]; links?: DocumentLinks; onClose: () => void }) {
  const { draft, patch } = useDraft<DocumentLinks>(links ?? { subjectId: null, chapterIds: [], origin: null })
  const [pending, setPending] = useState(files)
  const [reused, setReused] = useState<ImportSummary['reused']>([])

  const save = async () => {
    const summary = await importDocuments(pending, draft, setPending)
    // Un fichier remis en place ne change pas la liste des documents : la lecture est demandée ici.
    void processLibrary().catch(() => undefined)
    const complete = checkImport(summary)
    setReused(summary.reused)
    return complete
  }

  if (reused.length > 0 && pending.length === 0) return <ReusedSheet reused={reused} onClose={onClose} />
  return (
    <FormSheet title={files.length > 1 ? `Classer ${files.length} PDF` : 'Classer le PDF'} submitLabel="Importer" onClose={onClose} onSubmit={save}>
      <DocumentLinkFields value={draft} onChange={patch} />
      {pending.length > 0 && <PendingPdfList items={pending} onChange={setPending} />}
      {files.length > 1 && <p className="text-sm text-muted" role="status">{files.length - pending.length} sur {files.length} traités</p>}
    </FormSheet>
  )
}

export function DocumentList({ documents }: { documents: DocumentMeta[] }) {
  const { chapter } = useWorkspace()
  const [editing, setEditing] = useState<DocumentMeta | null>(null)
  return (
    <>
      <List>
        {documents.map((d) => (
          <li key={d.id} className="flex items-center">
            <Link to={`/document/${d.id}`} className="flex min-h-16 min-w-0 flex-1 items-center gap-3 py-3 pl-4">
              <FileText size={20} aria-hidden className="shrink-0 text-muted" />
              <span className="min-w-0">
                <span className="block leading-snug font-medium [overflow-wrap:anywhere]">{d.name}</span>
                <Meta items={[documentKindLabels[d.kind], d.chapterIds.flatMap((id) => chapter(id)?.title ?? []).join(', '), d.origin === 'genere' && documentOriginLabels.genere, `${d.pageCount} p.`, formatSize(d.size)]} />
              </span>
            </Link>
            <button type="button" aria-label={`Modifier ${d.name}`} onClick={() => setEditing(d)} className="grid size-12 shrink-0 place-items-center text-muted">
              <Ellipsis size={20} aria-hidden />
            </button>
          </li>
        ))}
      </List>
      {editing && <DocumentForm document={editing} onClose={() => setEditing(null)} />}
    </>
  )
}

const zoomLevels = [1, 1.5, 2, 3]

export function DocumentViewer() {
  const { id = '' } = useParams()
  const { ws } = useWorkspace()
  const navigate = useNavigate()
  const meta = ws.documents.find((d) => d.id === id)
  const { pdf, problem: unopened } = usePdf(id)
  const [failed, setProblem] = useState<string | null>(null)
  const problem = unopened ?? failed
  // « ?page=12 » : renvoi depuis une connaissance ou un exercice ; sinon, reprise de la lecture.
  const [params] = useSearchParams()
  const [page, setPage] = useState(() => {
    const asked = Number(params.get('page'))
    return Number.isInteger(asked) && asked >= 1 ? Math.min(asked, meta?.pageCount ?? asked) : (meta?.lastPage ?? 1)
  })
  const [zoom, setZoom] = useState(0)
  const [width, setWidth] = useState(0)
  const area = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const total = pdf?.numPages ?? meta?.pageCount ?? 1

  useEffect(() => {
    const element = area.current
    if (!element) return
    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!pdf || !canvas.current || width === 0) return
    let render: PageRender | null = null
    let cancelled = false
    const target = canvas.current
    void (async () => {
      try {
        const { renderPage } = await import('../../documents/pdf')
        if (cancelled) return
        render = await renderPage(pdf, page, target, Math.min(width, 1100) * zoomLevels[zoom]!)
        if (cancelled) render.cancel()
        await render.done
      } catch {
        if (!cancelled) setProblem('Cette page ne peut pas être affichée.')
      }
    })()
    return () => {
      cancelled = true
      render?.cancel()
    }
  }, [pdf, page, zoom, width])

  const go = (target: number) => {
    const next = Math.min(total, Math.max(1, target))
    if (next === page) return
    setPage(next)
    area.current?.scrollTo(0, 0)
    void rememberPage(id, next)
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight' || event.key === 'PageDown') go(page + 1)
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') go(page - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const tool = 'grid size-11 place-items-center rounded-full disabled:opacity-30'
  return (
    <main className="fixed inset-0 z-20 flex flex-col bg-bg pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <header className="flex items-center gap-1 border-b border-line bg-surface px-2">
        <button type="button" aria-label="Retour" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/documents'))} className={`${tool} text-accent`}>
          <ChevronLeft size={24} aria-hidden />
        </button>
        <h1 className="min-w-0 flex-1 truncate py-3 font-semibold">{meta?.name ?? 'Document introuvable'}</h1>
        <AskClaude icon thread={meta?.chapterIds[0] ? chapterThread(meta.chapterIds[0]) : GENERAL} about={meta?.name} />
        <button type="button" aria-label="Réduire" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)} className={tool}>
          <ZoomOut size={20} aria-hidden />
        </button>
        <button type="button" aria-label="Agrandir" disabled={zoom === zoomLevels.length - 1} onClick={() => setZoom(zoom + 1)} className={tool}>
          <ZoomIn size={20} aria-hidden />
        </button>
      </header>
      <div ref={area} className="flex-1 overflow-auto overscroll-contain">
        {problem ? <div className="p-4"><Notice tone="danger">{problem}</Notice></div> : <canvas ref={canvas} aria-label={`Page ${page}`} role="img" className="mx-auto block bg-white" />}
      </div>
      <footer className="flex items-center justify-between border-t border-line bg-surface px-4">
        <button type="button" aria-label="Page précédente" disabled={page <= 1} onClick={() => go(page - 1)} className={tool}>
          <ChevronLeft size={24} aria-hidden />
        </button>
        <p className="text-[15px] tabular-nums">Page {page} sur {total}</p>
        <button type="button" aria-label="Page suivante" disabled={page >= total} onClick={() => go(page + 1)} className={tool}>
          <ChevronRight size={24} aria-hidden />
        </button>
      </footer>
    </main>
  )
}
