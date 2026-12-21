import { useState, type ReactNode } from 'react'
import type { DocumentLinks } from '../../data/commands'
import { documentOriginLabels } from '../../domain/labels'
import { useWorkspace } from '../workspace'

/** État local d'un formulaire : `set('champ')(valeur)`. */
export function useDraft<T extends object>(initial: T) {
  const [draft, setDraft] = useState(initial)
  const set =
    <K extends keyof T>(key: K) =>
    (value: T[K]) =>
      setDraft((current) => ({ ...current, [key]: value }))
  return { draft, set, patch: (values: Partial<T>) => setDraft((current) => ({ ...current, ...values })) }
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-sm font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-sm text-muted">{hint}</span>}
    </label>
  )
}

export function FieldRow({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3">{children}</div>
}

export function TextField({ label, value, onChange, required, placeholder }: {
  label: string
  value: string
  onChange: (value: string) => void
  required?: boolean
  placeholder?: string
}) {
  return (
    <Field label={label}>
      <input
        className="input"
        type="text"
        value={value}
        placeholder={placeholder}
        required={required}
        // Refuse un titre composé uniquement d'espaces.
        pattern={required ? '.*\\S.*' : undefined}
        title={required ? 'Ce champ est obligatoire' : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  )
}

export function TextArea({ label, value, onChange, required, rows = 3, hint }: {
  label: string
  value: string
  onChange: (value: string) => void
  required?: boolean
  rows?: number
  hint?: string
}) {
  return (
    <Field label={label} hint={hint}>
      <textarea className="input" rows={rows} value={value} required={required} onChange={(event) => onChange(event.target.value)} />
    </Field>
  )
}

export function NumberField({ label, value, onChange, hint }: {
  label: string
  value: number | null
  onChange: (value: number | null) => void
  hint?: string
}) {
  return (
    <Field label={label} hint={hint}>
      <input
        className="input"
        type="number"
        inputMode="numeric"
        min={1}
        step={1}
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value === '' ? null : Number(event.target.value))}
      />
    </Field>
  )
}

export function DateField({ label, value, onChange, required, hint }: {
  label: string
  value: string | null
  onChange: (value: string | null) => void
  required?: boolean
  hint?: string
}) {
  return (
    <Field label={label} hint={hint}>
      <input className="input" type="date" value={value ?? ''} required={required} onChange={(event) => onChange(event.target.value || null)} />
    </Field>
  )
}

export function TimeField({ label, value, onChange, required }: {
  label: string
  value: string | null
  onChange: (value: string | null) => void
  required?: boolean
}) {
  return (
    <Field label={label}>
      <input className="input" type="time" value={value ?? ''} required={required} onChange={(event) => onChange(event.target.value || null)} />
    </Field>
  )
}

export function SelectField<T extends string>({ label, value, labels, onChange }: {
  label: string
  value: T
  labels: Record<T, string>
  onChange: (value: T) => void
}) {
  return (
    <Field label={label}>
      <select className="input" value={value} onChange={(event) => onChange(event.target.value as T)}>
        {(Object.entries(labels) as [T, string][]).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </Field>
  )
}

/** Matière et chapitre : changer de matière réinitialise le chapitre. */
export function SubjectChapterFields({ subjectId, chapterId, filter = false, onChange }: {
  subjectId: string | null
  chapterId: string | null
  /** Pour filtrer une liste : l'absence de choix veut dire « tout ». */
  filter?: boolean
  onChange: (value: { subjectId: string | null; chapterId: string | null }) => void
}) {
  const { ws } = useWorkspace()
  const chapters = ws.chapters.filter((c) => c.subjectId === subjectId)
  return (
    <FieldRow>
      <SubjectField value={subjectId} emptyLabel={filter ? 'Toutes' : undefined} onChange={(id) => onChange({ subjectId: id, chapterId: null })} />
      <Field label="Chapitre">
        <select
          className="input disabled:opacity-50"
          value={chapterId ?? ''}
          disabled={chapters.length === 0}
          onChange={(event) => onChange({ subjectId, chapterId: event.target.value || null })}
        >
          <option value="">{filter ? 'Tous' : 'Aucun'}</option>
          {chapters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
      </Field>
    </FieldRow>
  )
}

export function SubjectField({ value, emptyLabel = 'Aucune', onChange }: { value: string | null; emptyLabel?: string; onChange: (id: string | null) => void }) {
  const { ws } = useWorkspace()
  return (
    <Field label="Matière">
      <select className="input" value={value ?? ''} onChange={(event) => onChange(event.target.value || null)}>
        <option value="">{emptyLabel}</option>
        {ws.subjects.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </Field>
  )
}

/** Cases à cocher pour un choix multiple. */
export function CheckList({ legend, options, value, onChange }: { legend: string; options: { id: string; label: string }[]; value: string[]; onChange: (value: string[]) => void }) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium text-muted">{legend}</legend>
      <div className="max-h-72 divide-y divide-line overflow-y-auto rounded-xl bg-bg px-3">
        {options.map(({ id, label }) => (
          <label key={id} className="flex min-h-11 items-center gap-3 py-2 text-[15px] leading-snug">
            <input
              type="checkbox"
              className="size-5 shrink-0 accent-accent"
              checked={value.includes(id)}
              onChange={() => onChange(value.includes(id) ? value.filter((other) => other !== id) : [...value, id])}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/** Matière, chapitres et origine d'un document. */
export function DocumentLinkFields({ value, onChange }: { value: DocumentLinks; onChange: (patch: Partial<DocumentLinks>) => void }) {
  const { ws, subject, chapter } = useWorkspace()
  // Un chapitre d'une autre matière déjà rattaché reste visible, donc modifiable.
  const options = ws.chapters
    .filter((c) => c.subjectId === value.subjectId || value.chapterIds.includes(c.id))
    .map((c) => ({ id: c.id, label: c.subjectId === value.subjectId ? c.title : `${c.title} (${subject(c.subjectId)?.name})` }))
  return (
    <>
      <FieldRow>
        <SubjectField
          value={value.subjectId}
          onChange={(subjectId) => onChange({ subjectId, chapterIds: value.chapterIds.filter((id) => chapter(id)?.subjectId !== value.subjectId) })}
        />
        <Field label="Origine">
          <select className="input" value={value.origin ?? ''} onChange={(event) => onChange({ origin: (event.target.value || null) as DocumentLinks['origin'] })}>
            <option value="">À préciser</option>
            {Object.entries(documentOriginLabels).map(([key, text]) => (
              <option key={key} value={key}>{text}</option>
            ))}
          </select>
        </Field>
      </FieldRow>
      {options.length > 0 && <CheckList legend="Chapitres" options={options} value={value.chapterIds} onChange={(chapterIds) => onChange({ chapterIds })} />}
    </>
  )
}
