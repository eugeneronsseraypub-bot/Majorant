/** Où l'étudiant en est dans une matière : ce qu'il connaît, ce qu'il apprend, ce qui attend. */
import { useState } from 'react'
import type { Subject } from '../domain/schema'
import { setPathway } from '../pedagogy/review-service'
import { isUnplaced, pathwayChanges, pathwayOf } from '../planning/pathway'
import { SelectField } from './components/fields'
import { Button, Card } from './components/primitives'
import { FormSheet } from './components/Sheet'
import { useWorkspace } from './workspace'

const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`
/** Valeur du menu quand il ne reste rien à apprendre. */
const NOTHING = 'rien'

/** Résumé d'une ligne pour la liste des matières. */
export function pathwaySummary(ws: ReturnType<typeof useWorkspace>['ws'], subject: Subject, today: string): string {
  const pathway = pathwayOf(ws, subject, today)
  const { known, open, waiting, ahead } = pathway
  const learning = open.length + waiting.length
  const count = known.length + learning + ahead.length
  if (count === 0) return 'Aucun chapitre'
  if (isUnplaced(pathway, ws)) return `${plural(count, 'chapitre', 'chapitres')}, dis où tu en es`
  if (known.length === 0) return plural(count, 'chapitre', 'chapitres')
  return `${plural(known.length, 'chapitre connu', 'chapitres connus')}, ${learning > 0 ? `${learning} à apprendre` : 'rien à apprendre'}`
}

export function PathwayCard({ subject }: { subject: Subject }) {
  const { ws, today } = useWorkspace()
  const [editing, setEditing] = useState(false)
  const pathway = pathwayOf(ws, subject, today)
  const { known, open, waiting, ahead } = pathway
  if (known.length + open.length + waiting.length + ahead.length < 2) return null
  const unplaced = isUnplaced(pathway, ws)
  const line = (label: string, titles: string[]) => titles.length > 0 && (
    <div>
      <dt className="text-sm text-muted">{label}</dt>
      {titles.map((title) => <dd key={title} className="mt-0.5 leading-snug break-words">{title}</dd>)}
    </div>
  )
  return (
    <Card className="mb-7">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[17px] font-semibold tracking-[-0.01em]">Où j’en suis</h2>
        {!unplaced && <Button onClick={() => setEditing(true)}>Changer</Button>}
      </div>
      {unplaced ? (
        <>
          <p className="mt-1 text-[15px] text-muted">Jarvis ne propose rien ici tant qu’il ne sait pas où tu en es.</p>
          <Button variant="primary" className="mt-3 w-full" onClick={() => setEditing(true)}>Dire où j’en suis</Button>
        </>
      ) : (
        <dl className="mt-2 space-y-2.5 text-[15px]">
          {known.length > 0 && line('Connus', [`${plural(known.length, 'chapitre', 'chapitres')}, jusqu’à : ${known.at(-1)!.title}`])}
          {line('Au programme maintenant', open.map((c) => c.title))}
          {line('Ensuite', waiting.map((c) => c.title))}
        </dl>
      )}
      {editing && <PathwaySheet subject={subject} onClose={() => setEditing(false)} />}
    </Card>
  )
}

function PathwaySheet({ subject, onClose }: { subject: Subject; onClose: () => void }) {
  const { ws, today } = useWorkspace()
  const chapters = ws.chapters.filter((c) => c.subjectId === subject.id).sort((a, b) => a.order - b.order)
  const started = chapters.filter((c) => c.status !== 'a_venir')
  const [from, setFrom] = useState(() => (started.find((c) => c.status !== 'connu') ?? (started.length > 0 ? null : chapters[0]))?.id ?? NOTHING)
  const [to, setTo] = useState((started.at(-1) ?? chapters.at(-1))!.id)
  const start = from === NOTHING ? 0 : chapters.findIndex((c) => c.id === from)
  const seen = chapters.slice(start)
  const last = seen.some((c) => c.id === to) ? to : seen.at(-1)!.id
  const range = { from: from === NOTHING ? null : from, to: last }

  const changes = new Map(pathwayChanges(chapters, range).map(({ chapter, status }) => [chapter.id, status]))
  const after = chapters.map((c) => changes.get(c.id) ?? c.status)
  const known = after.filter((s) => s === 'connu').length
  const learning = after.filter((s) => s === 'en_cours').length
  return (
    <FormSheet title="Où j’en suis" onClose={onClose} onSubmit={async () => { await setPathway(subject.id, range, today) }}>
      <SelectField label="J’apprends à partir de" value={from} labels={{ ...Object.fromEntries(chapters.map((c) => [c.id, c.title])), [NOTHING]: 'Rien : je connais tout ce qui a été vu' }} onChange={setFrom} />
      <SelectField label="Dernier chapitre vu en classe" value={last} labels={Object.fromEntries(seen.map((c) => [c.id, c.title]))} onChange={setTo} />
      <ul className="list-disc space-y-1.5 pl-5 text-[15px] text-muted">
        {known > 0 && <li>{plural(known, 'chapitre connu', 'chapitres connus')} : rien à réapprendre, un exercice difficile y revient de temps en temps.</li>}
        {learning > 0 && <li>{learning} à apprendre, dans l’ordre{learning > 2 ? ', deux à la fois' : ''}.</li>}
        <li>Tes niveaux ne changent pas : seuls tes exercices les font bouger.</li>
      </ul>
    </FormSheet>
  )
}
