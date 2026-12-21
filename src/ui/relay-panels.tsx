import { useEffect, useState } from 'react'
import { useRelayLink } from '../data/relay-db'
import { connectRelay, disconnectRelay, markRelaySeen, RelayError, syncRelay } from '../relay/relay-service'
import { TextField } from './components/fields'
import { Button, Card, ConfirmButton, Notice } from './components/primitives'

const SYNC_EVERY_MS = 60_000

/** Reçoit les actions de Claude à l'ouverture, au retour dans l'app, puis chaque minute. */
export function useRelaySync() {
  const connected = Boolean(useRelayLink())
  useEffect(() => {
    if (!connected) return
    // Hors ligne ou relais en panne : on réessaiera ; l'état s'affiche dans Réglages.
    const sync = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) void syncRelay().catch(() => undefined)
    }
    sync()
    const timer = setInterval(sync, SYNC_EVERY_MS)
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('online', sync)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('online', sync)
    }
  }, [connected])
}

/** Ce que Claude vient d'ajouter, jusqu'à ce que l'étudiant l'ait vu. */
export function RelayNotice() {
  const unseen = useRelayLink()?.unseen ?? []
  if (unseen.length === 0) return null
  return (
    <Notice>
      <div className="flex items-center justify-between gap-3">
        <p>
          <span className="font-semibold">Claude a ajouté {unseen.length > 1 ? `${unseen.length} tâches` : 'une tâche'}.</span> {unseen.slice(0, 3).join(', ')}
          {unseen.length > 3 && '…'}
        </p>
        <button type="button" className="min-h-11 shrink-0 px-2 font-semibold text-accent" onClick={() => void markRelaySeen()}>Vu</button>
      </div>
    </Notice>
  )
}

const deviceName = () => (/iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : 'Ordinateur')

export function RelayPanel() {
  const link = useRelayLink()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'neutral' | 'danger'; text: string } | null>(null)
  if (link === undefined) return null

  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true)
    setMessage(null)
    try {
      await action()
      setMessage({ tone: 'neutral', text: success })
    } catch (cause) {
      setMessage({ tone: 'danger', text: cause instanceof RelayError ? cause.message : 'La connexion a échoué.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="space-y-3">
      {link ? (
        <>
          <p className="text-[15px]">
            Relais connecté.
            <span className="block text-sm text-muted">
              {link.lastSyncAt ? `Dernier échange : ${new Date(link.lastSyncAt).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}.` : 'Pas encore d’échange.'} Claude peut ajouter des tâches ici. Tes cours et tes résultats ne lui sont pas transmis.
            </span>
          </p>
          {message && <Notice tone={message.tone}>{message.text}</Notice>}
          <Button className="w-full" disabled={busy} onClick={() => void run(syncRelay, 'À jour.')}>{busy ? 'Un instant…' : 'Vérifier maintenant'}</Button>
          <ConfirmButton className="w-full" label="Déconnecter cet appareil" confirmLabel="Confirmer la déconnexion ?" onConfirm={() => void disconnectRelay()} />
        </>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            void run(async () => {
              await connectRelay(code, deviceName())
              setCode('')
              await syncRelay()
            }, 'Connexion réussie.')
          }}
        >
          <p className="text-[15px]">
            Aucune IA n’est connectée.
            <span className="block text-sm text-muted">Majorant fonctionne entièrement sans elle. Connecte ton relais pour que Claude puisse ajouter des tâches ici.</span>
          </p>
          {message && <Notice tone={message.tone}>{message.text}</Notice>}
          <TextField label="Code de connexion" value={code} onChange={setCode} required placeholder="https://…" />
          <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Connexion…' : 'Connecter'}</Button>
        </form>
      )}
    </Card>
  )
}
