/**
 * Recherche d'une nouvelle version. Le navigateur ne la cherche qu'au démarrage complet de l'application : sur iPhone,
 * une application installée est reprise là où elle était, parfois des jours, et resterait ancienne sans le dire.
 */

/** Entre deux recherches. */
export const CHECK_EVERY_MS = 60_000
/** Si rien ne signale que la nouvelle version a pris la main, la page est rechargée quand même. */
const RELOAD_AFTER_MS = 4000

type Checked = Pick<ServiceWorkerRegistration, 'update'>

/** Cherche une nouvelle version à chaque retour dans l'application, et au retour du réseau. Rend la fonction qui arrête. */
export function watchForUpdates(registration: Checked): () => void {
  let last = Date.now()
  const check = () => {
    if (document.visibilityState !== 'visible' || Date.now() - last < CHECK_EVERY_MS) return
    last = Date.now()
    // Hors ligne ou serveur indisponible : la version installée continue de servir.
    registration.update().catch(() => undefined)
  }
  document.addEventListener('visibilitychange', check)
  window.addEventListener('online', check)
  return () => {
    document.removeEventListener('visibilitychange', check)
    window.removeEventListener('online', check)
  }
}

/** Recharge dès que la nouvelle version a pris la main : plus tôt, l'ancienne se rouvrirait. */
export function reloadOnTakeover(reload = () => window.location.reload()): void {
  let done = false
  const once = () => {
    if (done) return
    done = true
    reload()
  }
  navigator.serviceWorker?.addEventListener('controllerchange', once)
  setTimeout(once, RELOAD_AFTER_MS)
}
