import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useRelayLink, useUnreadThreads } from '../data/relay-db'
import { receiveAnswers } from '../relay/chat-service'
import { disconnectDevice } from '../relay/reminder-service'
import { connectRelay, markRelaySeen, RelayError, syncRelay } from '../relay/relay-service'
import { threadPath } from '../relay/threads'
import { TextField } from './components/fields'
import { Button, Card, ConfirmButton, Notice } from './components/primitives'

const SYNC_EVERY_MS = 60_000

/** Reçoit les tâches et les réponses de Claude à l'ouverture, au retour dans l'app, puis chaque minute. */
export function useRelaySync() {
  const connected = Boolean(useRelayLink())
  useEffect(() => {
    if (!connected) return
    // Hors ligne ou relais en panne : on réessaiera ; l'état s'affiche dans Réglages.
    const sync = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) void Promise.allSettled([syncRelay(), receiveAnswers()])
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
  const answered = useUnreadThreads()
  if (unseen.length === 0 && answered.length === 0) return null
  return (
    <div className="space-y-3">
      {answered.map(({ thread, title }) => (
        <Notice key={thread}>
          <Link to={threadPath(thread)} className="flex min-h-6 items-center justify-between gap-3 font-semibold">
            <span className="min-w-0 break-words">{title ? `Claude a répondu : ${title}` : 'Claude a répondu à ta question.'}</span><span className="shrink-0 px-2 text-accent">Lire</span>
          </Link>
        </Notice>
      ))}
      {unseen.length > 0 && <TasksNotice unseen={unseen} />}
    </div>
  )
}

function TasksNotice({ unseen }: { unseen: string[] }) {
  return (
    <Notice>
      <div className="flex items-center justify-between gap-3">
        <p>
          <span className="font-semibold">Ajouté par Claude :</span> {unseen.slice(0, 3).join(', ')}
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
              {link.lastSyncAt ? `Dernier échange : ${new Date(link.lastSyncAt).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}.` : 'Pas encore d’échange.'} Claude peut ajouter des tâches et répondre à tes questions. Il ne reçoit que ce que tu lui envoies.
            </span>
          </p>
          {message && <Notice tone={message.tone}>{message.text}</Notice>}
          <Button className="w-full" disabled={busy} onClick={() => void run(syncRelay, 'À jour.')}>{busy ? 'Un instant…' : 'Vérifier maintenant'}</Button>
          <ConfirmButton className="w-full" label="Déconnecter cet appareil" confirmLabel="Confirmer la déconnexion ?" onConfirm={() => void disconnectDevice()} />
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
            <span className="block text-sm text-muted">Majorant fonctionne entièrement sans elle. Connecte ton relais pour que Claude puisse répondre à tes questions et ajouter des tâches.</span>
          </p>
          {message && <Notice tone={message.tone}>{message.text}</Notice>}
          <TextField label="Code de connexion" value={code} onChange={setCode} required placeholder="https://…" />
          <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Connexion…' : 'Connecter'}</Button>
        </form>
      )}
    </Card>
  )
}
