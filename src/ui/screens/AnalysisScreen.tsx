/** Choix des pages de cours et de TD à faire analyser par Claude pour un chapitre. */
import { ImagePlus, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { mergeLinks } from '../../data/commands'
import { useRelayLink } from '../../data/relay-db'
import { chapters, documents as documentRepository } from '../../data/repositories'
import { importDocument, type PendingPdf } from '../../documents/document-service'
import { documentKindLabels } from '../../domain/labels'
import { MAX_PAGES } from '../../domain/relay'
import type { Chapter, DocumentMeta } from '../../domain/schema'
import { byUsefulness, pageCount, startAnalysis, suggestedPages, type PdfPages } from '../../relay/analysis-service'
import { preparePhoto } from '../../relay/photo'
import { chapterThread, threadPath } from '../../relay/threads'
import { Field, FieldRow, SubjectChapterFields, TextArea, TextField } from '../components/fields'
import { PdfPicker } from '../components/pdf'
import { Button, ButtonLink, Card, Empty, FoldedSection, Meta, Notice, Page, Section } from '../components/primitives'
import { useWorkspace } from '../workspace'

type Ranges = Map<string, Omit<PdfPages, 'document'>>

export function AnalysisScreen() {
  const { ws, today, chapter } = useWorkspace()
  const navigate = useNavigate()
  const link = useRelayLink()
  const initial = chapter((useLocation().state as { chapterId?: string } | null)?.chapterId ?? null)
  const [target, setTarget] = useState({ subjectId: initial?.subjectId ?? null, chapterId: initial?.id ?? null })
  const [newTitle, setNewTitle] = useState('')
  /** null tant que l'étudiant n'a rien changé : le cours et le TD du chapitre sont alors proposés. */
  const [edited, setEdited] = useState<Ranges | null>(null)
  const suggested = useMemo<Ranges>(() => new Map(target.chapterId ? suggestedPages(ws, target.chapterId).map(({ document, from, to }) => [document.id, { from, to }]) : []), [ws, target.chapterId])
  const ranges = edited ?? suggested
  const [photos, setPhotos] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  const inChapter = (d: DocumentMeta) => target.chapterId !== null && d.chapterIds.includes(target.chapterId)
  const listed = ws.documents
    .filter((d) => ranges.has(d.id) || inChapter(d) || (target.subjectId !== null && d.subjectId === target.subjectId))
    .sort((a, b) => Number(inChapter(b)) - Number(inChapter(a)) || byUsefulness(a, b))
  const main = listed.filter((d) => ranges.has(d.id) || inChapter(d))
  const others = listed.filter((d) => !main.includes(d))
  const pdfs = listed.flatMap((document) => {
    const range = ranges.get(document.id)
    return range ? [{ document, ...range }] : []
  })
  const total = pageCount({ pdfs, photos })
  const hasChapter = target.chapterId !== null || (target.subjectId !== null && newTitle.trim() !== '')

  const run = async (label: string, action: () => Promise<void>, failure: string) => {
    setBusy(label)
    setError('')
    try {
      await action()
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : failure)
    } finally {
      setBusy('')
    }
  }
  const choose = (document: DocumentMeta, range: Omit<PdfPages, 'document'> | null) =>
    setEdited((current) => {
      const next = new Map(current ?? suggested)
      if (range) next.set(document.id, range)
      else next.delete(document.id)
      return next
    })
  const firstPages = (document: DocumentMeta) => ({ from: 1, to: Math.min(document.pageCount, Math.max(1, MAX_PAGES - total)) })
  const addPdfs = (pending: PendingPdf[]) =>
    run('Lecture du PDF…', async () => {
      for (const { file, kind } of pending) {
        const { document } = await importDocument(file, { kind, subjectId: target.subjectId, chapterIds: target.chapterId ? [target.chapterId] : [], origin: null })
        choose(document, firstPages(document))
      }
    }, 'Ce PDF n’a pas pu être importé.')
  const addPhotos = (files: File[]) =>
    run('Préparation des photos…', async () => {
      const added: string[] = []
      for (const file of files.slice(0, Math.max(0, MAX_PAGES - total))) added.push(await preparePhoto(file))
      setPhotos((current) => [...current, ...added])
    }, 'Une photo n’a pas pu être lue. Réessaie avec une autre.')

  const documentRows = (documents: DocumentMeta[]) => (
    <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-surface">
      {documents.map((d) => (
        <DocumentRow key={d.id} document={d} range={ranges.get(d.id) ?? null} onChange={(range) => choose(d, range)} onSelect={() => choose(d, firstPages(d))} />
      ))}
    </ul>
  )

  const send = () =>
    run('Préparation des pages…', async () => {
      const owner = chapter(target.chapterId) ?? (await createChapter())
      for (const { document } of pdfs) {
        if (!document.chapterIds.includes(owner.id)) await documentRepository.update(document.id, mergeLinks(document, { subjectId: owner.subjectId, chapterIds: [owner.id], origin: null }))
      }
      await startAnalysis(ws, today, { chapter: owner, pdfs, photos, note }, (done) => setBusy(`Page ${done} sur ${total}…`))
      navigate(threadPath(chapterThread(owner.id)), { replace: true })
    }, 'Les pages n’ont pas pu être préparées.')
  const createChapter = async (): Promise<Chapter> => {
    if (!target.subjectId || !newTitle.trim()) throw new Error('Choisis une matière et un chapitre.')
    const siblings = ws.chapters.filter((c) => c.subjectId === target.subjectId)
    const created = await chapters.create({
      subjectId: target.subjectId, title: newTitle.trim(), order: Math.max(0, ...siblings.map((c) => c.order)) + 1, status: 'en_cours', notes: '', reviewStage: 0, nextReviewOn: null,
    })
    setTarget({ subjectId: created.subjectId, chapterId: created.id })
    return created
  }

  if (link === undefined) return null
  const back = initial ? { to: `/chapitre/${initial.id}`, label: initial.title } : { to: '/', label: 'Aujourd’hui' }
  if (link === null) {
    return (
      <Page back={back} title="Analyser un cours">
        <Empty title="Aucune IA n’est connectée" action={<ButtonLink to="/reglages" variant="primary">Ouvrir les réglages</ButtonLink>}>Connecte ton relais pour que Claude puisse lire tes cours et tes TD.</Empty>
      </Page>
    )
  }
  return (
    <Page back={back} title="Analyser un cours">
      <p className="-mt-2 mb-5 text-[15px] text-muted">Claude relève les compétences, le cours à réciter et les exercices. Tu relis tout avant de l’ajouter. Joins le cours et le TD du même chapitre.</p>
      <Section title="Chapitre">
        <Card className="space-y-3">
          <SubjectChapterFields subjectId={target.subjectId} chapterId={target.chapterId} onChange={setTarget} />
          {target.subjectId && !target.chapterId && <TextField label="Ou nouveau chapitre" value={newTitle} onChange={setNewTitle} placeholder="Suites numériques" />}
          {ws.subjects.length === 0 && <Notice>Ajoute d’abord tes matières depuis l’accueil.</Notice>}
        </Card>
      </Section>

      <Section title="Pages" aside={<span className={total > MAX_PAGES ? 'font-medium text-danger' : ''}>{total} sur {MAX_PAGES}</span>}>
        {main.length > 0 && <div className="mb-3">{documentRows(main)}</div>}
        {photos.length > 0 && (
          <ul className="mb-3 flex flex-wrap gap-2">
            {photos.map((photo, i) => (
              <li key={i} className="relative">
                <img src={`data:image/jpeg;base64,${photo}`} alt={`Photo ${i + 1}`} className="h-24 rounded-lg object-cover" />
                <button type="button" aria-label={`Retirer la photo ${i + 1}`} className="absolute top-0 right-0 grid size-11 place-items-start justify-items-end p-1" onClick={() => setPhotos(photos.filter((_, j) => j !== i))}>
                  <span className="grid size-6 place-items-center rounded-full bg-ink text-bg"><X size={14} aria-hidden /></span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <PdfPicker label="Ajouter un PDF" className="flex min-h-11 flex-1 items-center justify-center rounded-xl bg-surface px-4 text-[15px] font-semibold" onPick={(files) => void addPdfs(files)}>Ajouter un PDF</PdfPicker>
          <label className="relative flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-surface px-4 text-[15px] font-semibold focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent">
            <input
              type="file"
              accept="image/jpeg,image/png"
              multiple
              aria-label="Ajouter des photos"
              className="absolute inset-0 size-full cursor-pointer opacity-0"
              disabled={busy !== ''}
              onChange={(event) => {
                const files = [...(event.target.files ?? [])]
                event.target.value = ''
                if (files.length > 0) void addPhotos(files)
              }}
            />
            <ImagePlus size={18} aria-hidden /> Photos
          </label>
        </div>
      </Section>
      {others.length > 0 && <FoldedSection title={`Autres documents de la matière (${others.length})`}>{documentRows(others)}</FoldedSection>}

      <div className="space-y-4">
        <TextArea label="Précision (facultatif)" value={note} onChange={setNote} rows={2} hint="Par exemple : la partie 4 n’a pas été traitée." />
        {error && <Notice tone="danger">{error}</Notice>}
        {total > MAX_PAGES && <Notice tone="danger">{MAX_PAGES} pages au maximum par analyse. Ajoute d’abord ce que Claude trouve, puis envoie la suite.</Notice>}
        <Button variant="primary" className="w-full" disabled={busy !== '' || total === 0 || total > MAX_PAGES || !hasChapter} onClick={() => void send()}>
          {busy || (total > 1 ? `Analyser ${total} pages` : 'Analyser la page')}
        </Button>
        <p className="text-sm text-muted">Les pages passent par ton relais, puis par Claude. Le relais les efface dès la réponse, ou après un jour. Compte quelques minutes : une analyse consomme plus ton abonnement qu’une question.</p>
      </div>
    </Page>
  )
}

function DocumentRow({ document, range, onChange, onSelect }: { document: DocumentMeta; range: { from: number; to: number } | null; onChange: (range: { from: number; to: number } | null) => void; onSelect: () => void }) {
  const pageField = (label: string, value: number, change: (page: number) => void) => (
    <Field label={label}>
      <select className="input" value={value} onChange={(event) => change(Number(event.target.value))}>
        {Array.from({ length: document.pageCount }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
      </select>
    </Field>
  )
  return (
    <li className="px-4 py-2">
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" className="size-5 shrink-0 accent-accent" checked={range !== null} onChange={() => (range ? onChange(null) : onSelect())} />
        <span className="min-w-0">
          <span className="block leading-snug [overflow-wrap:anywhere]">{document.name}</span>
          <Meta items={[documentKindLabels[document.kind], `${document.pageCount} p.`]} />
        </span>
      </label>
      {range && document.pageCount > 1 && (
        <div className="py-2">
          <FieldRow>
            {pageField('De la page', range.from, (from) => onChange({ from, to: Math.max(from, range.to) }))}
            {pageField('À la page', range.to, (to) => onChange({ from: Math.min(range.from, to), to }))}
          </FieldRow>
        </div>
      )}
    </li>
  )
}
