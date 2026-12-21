/** Choix de plusieurs PDF et de leur type avant import. */
import type { ReactNode } from 'react'
import { guessDocumentKind, type ImportSummary, type PendingPdf } from '../../documents/document-service'
import { documentKindLabels } from '../../domain/labels'
import type { DocumentMeta } from '../../domain/schema'
import { Sheet } from './Sheet'

export function PdfPicker({ label, className, onPick, children }: { label: string; className: string; onPick: (items: PendingPdf[]) => void; children: ReactNode }) {
  return (
    <label className={`relative cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent ${className}`} title={label}>
      <input
        type="file"
        accept="application/pdf,.pdf"
        multiple
        aria-label={label}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
        onChange={(event) => {
          const chosen = [...(event.target.files ?? [])]
          event.target.value = ''
          if (chosen.length > 0) onPick(chosen.map((file) => ({ file, kind: guessDocumentKind(file.name) })))
        }}
      />
      {children}
    </label>
  )
}

export function PendingPdfList({ items, onChange }: { items: PendingPdf[]; onChange: (items: PendingPdf[]) => void }) {
  return (
    <ul className="divide-y divide-line rounded-xl bg-bg px-3">
      {items.map((item, i) => (
        <li key={`${item.file.name}-${i}`} className="flex items-center gap-3 py-2">
          <span className="min-w-0 flex-1 text-[15px] leading-snug [overflow-wrap:anywhere]">{item.file.name}</span>
          <select
            className="input w-40 shrink-0 bg-surface"
            aria-label={`Type de ${item.file.name}`}
            value={item.kind}
            onChange={(event) => onChange(items.map((other) => (other === item ? { ...item, kind: event.target.value as DocumentMeta['kind'] } : other)))}
          >
            {Object.entries(documentKindLabels).map(([value, text]) => (
              <option key={value} value={value}>{text}</option>
            ))}
          </select>
        </li>
      ))}
    </ul>
  )
}

const reusedText = (reused: ImportSummary['reused']) =>
  `Déjà dans la bibliothèque, rattaché${reused.length > 1 ? 's' : ''} sans créer de copie : ${reused.map((r) => `« ${r.name} »`).join(', ')}.`

/** Lève une erreur lisible si un PDF a échoué ; renvoie false s'il reste un compte rendu à montrer. */
export function checkImport({ failures, reused }: ImportSummary): boolean {
  if (failures.length > 0) throw new Error([...failures, ...(reused.length > 0 ? [reusedText(reused)] : [])].join(' '))
  return reused.length === 0
}

export function ReusedSheet({ reused, onClose }: { reused: ImportSummary['reused']; onClose: () => void }) {
  return (
    <Sheet title="Import terminé" onClose={onClose}>
      <p className="text-[15px]">{reusedText(reused)}</p>
    </Sheet>
  )
}
