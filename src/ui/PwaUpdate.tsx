import { useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { reloadOnTakeover, watchForUpdates } from './app-update'

/** Propose la nouvelle version sans jamais recharger la page d'office. */
export function PwaUpdate() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({ onRegisteredSW: (_url, registration) => void (registration && watchForUpdates(registration)) })
  const [loading, setLoading] = useState(false)
  if (!needRefresh) return null
  const reload = () => {
    setLoading(true)
    reloadOnTakeover()
    void updateServiceWorker(true)
  }
  return (
    <div role="status" className="fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] z-30 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl bg-ink py-1 pr-2 pl-4 text-[15px] text-bg md:bottom-6">
      Nouvelle version disponible
      <button type="button" onClick={reload} disabled={loading} className="min-h-11 px-3 font-semibold">
        {loading ? 'Un instant…' : 'Recharger'}
      </button>
    </div>
  )
}
