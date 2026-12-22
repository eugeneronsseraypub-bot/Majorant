import { useRegisterSW } from 'virtual:pwa-register/react'

const RELOAD_AFTER_MS = 1500

/** Propose la nouvelle version sans jamais recharger la page d'office. */
export function PwaUpdate() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW()
  if (!needRefresh) return null
  const reload = () => {
    void updateServiceWorker(true)
    // Première visite : la nouvelle version est déjà active et rien ne déclenche le rechargement.
    setTimeout(() => window.location.reload(), RELOAD_AFTER_MS)
  }
  return (
    <div role="status" className="fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] z-30 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl bg-ink py-1 pr-2 pl-4 text-[15px] text-bg md:bottom-6">
      Nouvelle version disponible
      <button type="button" onClick={reload} className="min-h-11 px-3 font-semibold">
        Recharger
      </button>
    </div>
  )
}
