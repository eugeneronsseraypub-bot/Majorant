import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BackupError, createBackup, deleteAllData, documentsWithoutFile, markBackupDone, readBackup, restoreBackup, type Backup, type RestoreMode } from '../../backup/backup-service'
import { clearDemo, loadDemo } from '../../data/demo'
import { loadWorkspace, updateSettings } from '../../data/repositories'
import { formatSize, requestPersistence, storageStatus, type StorageStatus } from '../../documents/document-service'
import { processLibrary } from '../../documents/extraction-service'
import { addDays, formatLongDate, formatMinutes, mondayOf, toISODate, weekLetter } from '../../domain/dates'
import { sortedShare } from '../../pedagogy/priority'
import { clearChat } from '../../relay/chat-service'
import { Field, FieldRow } from '../components/fields'
import { Mascot } from '../components/Mascot'
import { Button, Card, ConfirmButton, FoldedSection, Notice, Page, RowChevron, Section, Segmented } from '../components/primitives'
import { Sheet } from '../components/Sheet'
import { ReminderPanel } from '../reminder-panel'
import { RelayPanel } from '../relay-panels'
import { WidgetPanel } from '../widget-panel'
import { GuardPanel } from '../guard-panel'
import { useWorkspace } from '../workspace'

const targets = [0, 30, 60, 90, 120, 150, 180, 210, 240, 300, 360, 420, 480]

export function SettingsScreen() {
  const { ws, today } = useWorkspace()
  const { settings } = ws
  const hasDemo = [ws.subjects, ws.chapters, ws.tasks, ws.deadlines, ws.slots, ws.skills, ws.errors].some((list) => list.some((r) => r.demo))
  const letter = weekLetter(today, settings.weekAReference)

  const target = (label: string, value: number, key: 'weekdayMinutes' | 'weekendMinutes') => (
    <Field label={label}>
      <select className="input" value={value} onChange={(e) => void updateSettings({ [key]: Number(e.target.value) })}>
        {targets.map((m) => (
          <option key={m} value={m}>{formatMinutes(m)}</option>
        ))}
      </select>
    </Field>
  )

  return (
    <Page back={{ to: '/', label: 'Aujourd’hui' }} title="Réglages">
      <Link to="/personnalisation" className="mb-7 flex min-h-16 items-center gap-3 rounded-2xl bg-surface px-4 py-3">
        <Mascot mood="content" size={44} animate={false} />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">Personnalisation</span>
          <span className="text-sm text-muted">Jarvis, thème, animations</span>
        </span>
        <RowChevron />
      </Link>
      <Section title="Sauvegarde">
        <BackupPanel />
      </Section>

      <Section title="Temps de travail personnel">
        <Card>
          <FieldRow>
            {target('Jour de semaine', settings.weekdayMinutes, 'weekdayMinutes')}
            {target('Week-end, par jour', settings.weekendMinutes, 'weekendMinutes')}
          </FieldRow>
          <p className="mt-3 text-sm text-muted">Tes créneaux de travail personnel passent avant.</p>
        </Card>
      </Section>

      <Section title="Notification du soir">
        <ReminderPanel />
      </Section>

      <Section title="Assistant IA">
        <RelayPanel />
      </Section>

      {/* Ce qui se règle une fois : replié. */}
      <FoldedSection title="Alternance des semaines">
        <Card>
          <Segmented
            label="Semaine actuelle"
            value={letter ?? 'aucune'}
            options={[{ value: 'aucune', label: 'Aucune' }, { value: 'A', label: 'Semaine A' }, { value: 'B', label: 'Semaine B' }]}
            onChange={(choice) =>
              void updateSettings({ weekAReference: choice === 'aucune' ? null : choice === 'A' ? mondayOf(today) : addDays(mondayOf(today), -7) })
            }
          />
          <p className="mt-3 text-sm text-muted">Choisis la semaine en cours.</p>
        </Card>
      </FoldedSection>

      <FoldedSection title="Bloquer l’iPhone pendant un exercice">
        <Card><GuardPanel /></Card>
      </FoldedSection>

      <FoldedSection title="Widgets de l’iPhone">
        <WidgetPanel />
      </FoldedSection>

      <FoldedSection title="Données">
        <Card className="space-y-3">
          <StorageLine />
          {hasDemo ? (
            <Button className="w-full" onClick={() => void clearDemo()}>Effacer les données de démonstration</Button>
          ) : (
            ws.subjects.length === 0 && <Button className="w-full" onClick={() => void loadDemo(today)}>Charger des données de démonstration</Button>
          )}
          <ConfirmButton className="w-full" label="Tout effacer sur cet appareil" confirmLabel="Effacer définitivement toutes les données ?" onConfirm={() => void Promise.all([deleteAllData(), clearChat()])} />
        </Card>
      </FoldedSection>
    </Page>
  )
}

function StorageLine() {
  const { ws } = useWorkspace()
  const [status, setStatus] = useState<StorageStatus | null>(null)
  useEffect(() => {
    void storageStatus().then(setStatus)
  }, [ws])
  if (!status) return null
  return (
    <div className="flex items-center justify-between gap-3">
      <p className="text-[15px]">
        {formatSize(status.usedBytes)} utilisés sur cet appareil.
        <span className="block text-sm text-muted">
          {status.persisted ? 'Stockage protégé contre le nettoyage automatique.' : 'Le navigateur peut effacer ces données si l’espace manque.'}
        </span>
      </p>
      {!status.persisted && <Button onClick={() => void requestPersistence().then(storageStatus).then(setStatus)}>Protéger</Button>}
    </div>
  )
}

function BackupPanel() {
  const { ws } = useWorkspace()
  const [includeDocuments, setIncludeDocuments] = useState(true)
  const [ready, setReady] = useState<File | null>(null)
  const [candidate, setCandidate] = useState<Backup | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'neutral' | 'danger'; text: ReactNode } | null>(null)

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setMessage(null)
    try {
      await action()
    } catch (cause) {
      setMessage({ tone: 'danger', text: cause instanceof BackupError ? cause.message : 'L’opération a échoué. Tes données n’ont pas été modifiées.' })
    } finally {
      setBusy(false)
    }
  }
  const save = (file: File) =>
    run(async () => {
      if (!(await saveFile(file))) return
      await markBackupDone()
      setReady(null)
      setMessage({ tone: 'neutral', text: `${file.name} : garde ce fichier hors de cet appareil (iCloud Drive, clé USB…).` })
    })
  const restore = (mode: RestoreMode) =>
    run(async () => {
      const backup = candidate
      setCandidate(null)
      if (!backup) return
      await restoreBackup(backup, mode)
      void processLibrary().catch(() => undefined)
      const { sorted, total } = sortedShare(await loadWorkspace())
      setMessage({ tone: 'neutral', text: `${mode === 'remplacer' ? 'Sauvegarde restaurée.' : 'Sauvegarde fusionnée.'}${sorted > 0 ? ` Chapitres triés : ${sorted} sur ${total}.` : ''}` })
    })

  const create = () =>
    run(async () => {
      const missing = includeDocuments ? await documentsWithoutFile() : []
      setReady(await createBackup({ includeDocuments }))
      if (missing.length > 0) setMessage({ tone: 'danger', text: `PDF absents de cet appareil, donc de la sauvegarde : ${missing.map((d) => `« ${d.name} »`).join(', ')}.` })
    })

  return (
    <Card className="space-y-3">
      <p className="text-[15px]">
        {ws.settings.lastBackupAt ? `Dernière sauvegarde : ${formatLongDate(toISODate(new Date(ws.settings.lastBackupAt))).toLowerCase()}.` : 'Aucune sauvegarde pour l’instant.'}
        <span className="block text-sm text-muted">Tes données n’existent que sur cet appareil : sauvegarde-les chaque semaine.</span>
      </p>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {ready ? (
        <>
          <Button variant="primary" className="w-full" disabled={busy} onClick={() => void save(ready)}>Enregistrer le fichier ({formatSize(ready.size)})</Button>
          <Button className="w-full" onClick={() => setReady(null)}>Annuler</Button>
        </>
      ) : (
        <>
          {ws.documents.length > 0 && (
            <label className="flex min-h-11 items-center gap-3 text-[15px]">
              <input type="checkbox" className="size-5 accent-accent" checked={includeDocuments} onChange={(e) => setIncludeDocuments(e.target.checked)} />
              Inclure les PDF ({formatSize(ws.documents.reduce((sum, d) => sum + d.size, 0))})
            </label>
          )}
          <Button variant="primary" className="w-full" disabled={busy} onClick={() => void create()}>
            {busy ? 'Un instant…' : 'Créer une sauvegarde'}
          </Button>
          <label className="relative flex min-h-11 items-center justify-center rounded-xl bg-sunken px-4 text-[15px] font-semibold focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent">
            <input
              type="file"
              accept=".zip,application/zip"
              aria-label="Restaurer une sauvegarde"
              className="absolute inset-0 size-full cursor-pointer opacity-0"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void run(async () => setCandidate(await readBackup(file)))
              }}
            />
            Restaurer une sauvegarde
          </label>
        </>
      )}
      {candidate && <RestoreSheet backup={candidate} onClose={() => setCandidate(null)} onRestore={(mode) => void restore(mode)} />}
    </Card>
  )
}

function RestoreSheet({ backup, onClose, onRestore }: { backup: Backup; onClose: () => void; onRestore: (mode: RestoreMode) => void }) {
  const { data, manifest } = backup
  const counts: [number, string][] = [
    [data.subjects.length, 'matière'],
    [data.chapters.length, 'chapitre'],
    [data.knowledge.length, 'connaissance'],
    [data.exercises.length, 'exercice'],
    [data.tasks.length, 'tâche'],
    [data.deadlines.length, 'échéance'],
    [data.errors.length, 'erreur'],
    [data.documents.length, 'document'],
  ]
  const content = counts.map(([count, label]) => `${count} ${label}${count > 1 ? 's' : ''}`)
  return (
    <Sheet title="Restaurer" onClose={onClose}>
      <p className="font-medium">Sauvegarde du {formatLongDate(toISODate(new Date(manifest.exportedAt))).toLowerCase()}</p>
      <p className="mt-1 mb-5 text-[15px] text-muted">
        {content.join(', ')}.{!manifest.includesDocuments && ' Les PDF n’y figurent pas : ceux de cet appareil seront conservés.'}
      </p>
      <Button variant="primary" className="w-full" onClick={() => onRestore('fusionner')}>Fusionner avec cet appareil</Button>
      <p className="mt-1.5 mb-5 text-sm text-muted">Ajoute ce qui manque et garde la version la plus récente de chaque élément. Matières et chapitres de même nom sont réunis, un PDF déjà présent n’est pas recopié. Un élément supprimé ici peut réapparaître.</p>
      <ConfirmButton className="w-full" label="Remplacer les données de cet appareil" confirmLabel="Remplacer définitivement ?" onConfirm={() => onRestore('remplacer')} />
      <p className="mt-1.5 text-sm text-muted">Les données actuelles sont perdues si elles ne figurent pas dans la sauvegarde.</p>
    </Sheet>
  )
}

/** Feuille de partage sur iPhone, téléchargement ailleurs. Renvoie false si l'utilisateur annule. */
async function saveFile(file: File): Promise<boolean> {
  const touch = window.matchMedia('(pointer: coarse)').matches
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return true
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return false
      // Partage refusé par le système : on se rabat sur le téléchargement.
    }
  }
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return true
}
