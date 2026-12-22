/* Chargé par le service worker (importScripts, voir vite.config.ts) : affiche la notification du soir. */
self.addEventListener('push', (event) => {
  let message = {}
  try {
    message = event.data ? event.data.json() : {}
  } catch {
    // Message illisible : la notification reste affichée, iOS l'exige.
  }
  event.waitUntil(
    self.registration.showNotification(message.title || 'Majorant', {
      body: message.text || 'Ouvre Majorant pour voir ton programme.',
      icon: 'icons/jarvis-192.png',
      lang: 'fr',
      // Un nouveau message remplace le précédent au lieu de s'empiler.
      tag: 'programme',
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => client.url.startsWith(self.registration.scope))
      return open ? open.focus() : self.clients.openWindow(self.registration.scope)
    }),
  )
})
