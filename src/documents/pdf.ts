/** Seul fichier qui connaît PDF.js. Chargé à la demande pour ne pas alourdir le démarrage. */
import { getDocument, GlobalWorkerOptions, OPS, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { MAX_PHOTO_LENGTH } from '../domain/relay'
import type { PageReader } from './extraction-service'
import { FEW_CHARACTERS, type PageContent } from './page-status'

GlobalWorkerOptions.workerSrc = workerUrl

const asset = (path: string) => new URL(`pdfjs/${path}/`, document.baseURI).href

/** `data` est cédé au worker de PDF.js et devient inutilisable : passer une copie si on en a encore besoin. */
export async function openPdf(data: ArrayBuffer): Promise<PDFDocumentProxy> {
  return getDocument({
    data: new Uint8Array(data),
    cMapUrl: asset('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: asset('standard_fonts'),
    wasmUrl: asset('wasm'),
    iccUrl: asset('iccs'),
  }).promise
}

export async function countPages(data: ArrayBuffer): Promise<number> {
  const pdf = await openPdf(data.slice(0))
  try {
    return pdf.numPages
  } finally {
    await pdf.loadingTask.destroy()
  }
}

/** Safari iOS refuse les canevas trop grands : la résolution est plafonnée. */
const MAX_CANVAS_PIXELS = 12_000_000

export interface PageRender {
  done: Promise<void>
  cancel: () => void
}

export async function renderPage(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  cssWidth: number,
): Promise<PageRender> {
  const page = await pdf.getPage(pageNumber)
  const natural = page.getViewport({ scale: 1 })
  const cssScale = cssWidth / natural.width
  const cssHeight = natural.height * cssScale
  const wanted = Math.min(window.devicePixelRatio || 1, 3)
  const density = Math.min(wanted, Math.sqrt(MAX_CANVAS_PIXELS / (cssWidth * cssHeight)))
  const viewport = page.getViewport({ scale: cssScale * density })
  canvas.width = Math.floor(viewport.width)
  canvas.height = Math.floor(viewport.height)
  canvas.style.width = `${cssWidth}px`
  canvas.style.height = `${cssHeight}px`
  const task = page.render({ canvas, viewport })
  return { done: task.promise, cancel: () => task.cancel() }
}

/** Côté le plus long d'une page imprimée envoyée : assez net pour des indices et des exposants. */
const JPEG_SIDE = 1600
/** Page sans texte, donc scannée ou manuscrite : à peu près la plus grande A4 que Claude regarde sans la réduire. */
const HANDWRITTEN_SIDE = 2300

/** Pages en JPEG base64, l'une après l'autre pour ménager la mémoire de l'iPhone. L'original n'est pas modifié. */
export async function renderPagesToJpeg(data: ArrayBuffer, pages: number[], onPage: (jpeg: string, page: number) => void): Promise<void> {
  const pdf = await openPdf(data)
  const canvas = document.createElement('canvas')
  try {
    for (const number of pages) {
      const page = await pdf.getPage(number)
      const natural = page.getViewport({ scale: 1 })
      const { items } = await page.getTextContent()
      const printed = items.reduce((sum, item) => sum + ('str' in item ? item.str.trim().length : 0), 0) > FEW_CHARACTERS
      const viewport = page.getViewport({ scale: (printed ? JPEG_SIDE : HANDWRITTEN_SIDE) / Math.max(natural.width, natural.height) })
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      await page.render({ canvas, viewport }).promise
      page.cleanup()
      let jpeg = ''
      for (const quality of [0.8, 0.7, 0.6, 0.4]) {
        jpeg = canvas.toDataURL('image/jpeg', quality).split(',')[1] ?? ''
        if (jpeg.length <= MAX_PHOTO_LENGTH) break
      }
      onPage(jpeg, number)
    }
  } finally {
    canvas.width = 0
    await pdf.loadingTask.destroy()
  }
}

type Matrix = [number, number, number, number, number, number]

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
]

/** Images et tracés d'une page. Une image occupe le carré unité de la matrice courante. */
async function readGraphics(page: PDFPageProxy): Promise<Omit<PageContent, 'text'>> {
  const { fnArray, argsArray } = await page.getOperatorList()
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = page.view
  const pageArea = Math.abs((x1 - x0) * (y1 - y0)) || 1
  let matrix: Matrix = [1, 0, 0, 1, 0, 0]
  const stack: Matrix[] = []
  let covered = 0
  let hasGraphics = false
  fnArray.forEach((operation, i) => {
    switch (operation) {
      case OPS.save:
        stack.push(matrix)
        break
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
        matrix = stack.pop() ?? matrix
        break
      case OPS.transform:
        matrix = multiply(matrix, argsArray[i] as Matrix)
        break
      case OPS.paintFormXObjectBegin: {
        stack.push(matrix)
        const own = argsArray[i]?.[0] as Matrix | null
        if (own) matrix = multiply(matrix, own)
        break
      }
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
      case OPS.paintImageMaskXObject:
        covered += Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2])
        hasGraphics = true
        break
      case OPS.paintImageXObjectRepeat:
      case OPS.paintImageMaskXObjectRepeat:
      case OPS.paintImageMaskXObjectGroup:
      case OPS.paintInlineImageXObjectGroup:
      case OPS.shadingFill:
      case OPS.constructPath:
        hasGraphics = true
        break
    }
  })
  return { imageCoverage: Math.min(1, covered / pageArea), hasGraphics }
}

/** Lecture page par page. Les images ne sont examinées que si le texte manque : les décoder coûte cher. */
export async function openReader(data: ArrayBuffer): Promise<PageReader> {
  const pdf = await openPdf(data)
  return {
    async read(number) {
      const page = await pdf.getPage(number)
      try {
        const { items } = await page.getTextContent()
        const text = items.map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : '')).join('')
        const enough = text.replace(/\s/g, '').length >= FEW_CHARACTERS
        return { text, ...(enough ? { imageCoverage: 0, hasGraphics: false } : await readGraphics(page)) }
      } finally {
        page.cleanup()
      }
    },
    close: () => pdf.loadingTask.destroy(),
  }
}

export type { PDFDocumentProxy }
