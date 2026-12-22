/** Page d'un document affichée dans un écran : pour comparer une transcription, ou montrer un schéma tel qu'il a été dessiné. */
import { ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { readDocumentFile } from '../../documents/document-service'
import type { PageRender, PDFDocumentProxy } from '../../documents/pdf'
import type { Knowledge } from '../../domain/schema'
import { Notice } from './primitives'

/** Ouvre le PDF le temps que l'écran l'utilise. */
export function usePdf(documentId: string): { pdf: PDFDocumentProxy | null; problem: string | null } {
  const [state, setState] = useState<{ pdf: PDFDocumentProxy | null; problem: string | null }>({ pdf: null, problem: null })
  useEffect(() => {
    let cancelled = false
    let opened: PDFDocumentProxy | null = null
    void (async () => {
      try {
        const data = await readDocumentFile(documentId)
        if (!data) {
          if (!cancelled) setState({ pdf: null, problem: 'Le fichier est absent de cet appareil. Importe-le à nouveau.' })
          return
        }
        const { openPdf } = await import('../../documents/pdf')
        opened = await openPdf(data)
        if (cancelled) void opened.loadingTask.destroy()
        else setState({ pdf: opened, problem: null })
      } catch {
        if (!cancelled) setState({ pdf: null, problem: 'Ce PDF ne peut pas être affiché.' })
      }
    })()
    return () => {
      cancelled = true
      void opened?.loadingTask.destroy()
    }
  }, [documentId])
  return state
}

/** `top` et `bottom` : bande à montrer, en pourcentage de la hauteur. */
function PageBand({ pdf, page, top, bottom, label }: { pdf: PDFDocumentProxy; page: number; top: number; bottom: number; label: string }) {
  const [zoomed, setZoomed] = useState(false)
  const [height, setHeight] = useState(0)
  const [failed, setFailed] = useState(false)
  const area = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const target = canvas.current
    const width = area.current?.clientWidth ?? 0
    if (!target || width === 0) return
    let render: PageRender | null = null
    let cancelled = false
    void (async () => {
      try {
        const { renderPage } = await import('../../documents/pdf')
        if (cancelled) return
        render = await renderPage(pdf, page, target, width * (zoomed ? 2.2 : 1))
        if (cancelled) return render.cancel()
        setHeight(parseFloat(target.style.height))
        await render.done
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()
    return () => {
      cancelled = true
      render?.cancel()
    }
  }, [pdf, page, zoomed])
  // Rend la mémoire de l'image dès qu'elle quitte l'écran, limitée sur iPhone.
  useEffect(() => {
    const target = canvas.current
    return () => {
      if (target) target.width = 0
    }
  }, [])
  if (failed) return <Notice tone="danger">Cette page ne peut pas être affichée.</Notice>
  return (
    <div className="relative">
      <div ref={area} className="max-h-[60dvh] overflow-auto overscroll-contain rounded-xl border border-line bg-white">
        <div className="overflow-hidden" style={{ height: height ? (height * (bottom - top)) / 100 : 120, width: 'max-content' }}>
          <canvas ref={canvas} role="img" aria-label={label} className="block" style={{ marginTop: (-height * top) / 100 }} />
        </div>
      </div>
      <button type="button" aria-label={zoomed ? 'Réduire la page' : 'Agrandir la page'} onClick={() => setZoomed(!zoomed)} className="absolute right-2 bottom-2 grid size-11 place-items-center rounded-full bg-ink text-bg">
        {zoomed ? <ZoomOut size={20} aria-hidden /> : <ZoomIn size={20} aria-hidden />}
      </button>
    </div>
  )
}

export function PageImages({ documentId, bands }: { documentId: string; bands: { page: number; top?: number; bottom?: number; label: string }[] }) {
  const { pdf, problem } = usePdf(documentId)
  if (problem) return <Notice tone="danger">{problem}</Notice>
  if (!pdf) return <p className="py-3 text-sm text-muted">Ouverture de la page…</p>
  return (
    <div className="space-y-3">
      {bands.map(({ page, top = 0, bottom = 100, label }, i) => <PageBand key={`${i}-${page}-${top}-${bottom}`} pdf={pdf} page={page} top={top} bottom={bottom} label={label} />)}
    </div>
  )
}

/** Schémas d'un point de cours ou d'un énoncé, pris dans la page d'origine. */
export function Figures({ item }: { item: Pick<Knowledge, 'documentId' | 'figures' | 'title'> }) {
  if (!item.documentId || !item.figures?.length) return null
  return <PageImages documentId={item.documentId} bands={item.figures.map((f, i) => ({ ...f, label: `Schéma ${i + 1} : ${item.title}` }))} />
}
