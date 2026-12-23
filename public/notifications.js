/* Chargé par le service worker (importScripts, voir vite.config.ts) : affiche la notification du soir. */

// Garde l'heure et la phrase d'un message arrivé, pour que Jarvis sache plus tard s'il a servi.
// Rien ne part : l'application le range à sa prochaine ouverture, ou l'efface si l'étudiant ne veut pas (src/data/signals.ts).
async function noteReceived({ slot, said }) {
  if (!slot) return
  const createdAt = new Date().toISOString()
  const box = await caches.open('majorant-recus')
  await box.put(self.registration.scope + 'recu/' + createdAt.replace(/\W/g, ''), new Response(JSON.stringify({ slot, text: said || '', createdAt })))
}

self.addEventListener('push', (event) => {
  let message = {}
  try {
    message = event.data ? event.data.json() : {}
  } catch {
    // Message illisible : la notification reste affichée, iOS l'exige.
  }
  // La notification d'abord, et quoi qu'il arrive : iOS retire l'autorisation à qui ne l'affiche pas.
  event.waitUntil(
    self.registration.showNotification(message.title || 'Majorant', {
      body: message.text || 'Ouvre Majorant pour voir ton programme.',
      icon: 'icons/jarvis-192.png',
      lang: 'fr',
      // Un nouveau message remplace le précédent au lieu de s'empiler.
      tag: 'programme',
    }).then(() => noteReceived(message).catch(() => undefined)),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => client.url.startsWith(self.registration.scope))
      // L'application choisit où aller : le départ en cinq minutes le soir, l'accueil sinon.
      if (!open) return self.clients.openWindow(self.registration.scope + '#/notification')
      open.postMessage('notification')
      return open.focus()
    }),
  )
})
