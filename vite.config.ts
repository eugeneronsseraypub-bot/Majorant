import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'

/** KaTeX propose chaque police en trois formats ; tous les navigateurs visés lisent le premier. */
const katexWoff2Only = {
  name: 'katex-woff2-only',
  enforce: 'pre' as const,
  transform(code: string, id: string) {
    if (/katex.*\.css/.test(id)) return code.replace(/,\s*url\([^)]*\.(?:woff|ttf)\)\s*format\([^)]*\)/g, '')
  },
}

export default defineConfig({
  // Chemins relatifs : le build fonctionne à la racine d'un domaine comme dans un sous-dossier.
  base: './',
  // Envoyée avec le dossier : on sait quelle version tourne vraiment sur chaque appareil.
  define: { __APP_VERSION__: JSON.stringify(process.env.GITHUB_SHA?.slice(0, 7) ?? 'locale') },
  plugins: [
    react(),
    katexWoff2Only,
    tailwindcss(),
    VitePWA({
      // « prompt » : jamais de rechargement automatique pendant une saisie.
      registerType: 'prompt',
      includeAssets: ['icons/*.png'],
      manifest: {
        name: 'Majorant',
        short_name: 'Majorant',
        description: 'Pilotage de prépa PCSI',
        lang: 'fr',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#1a0f0c',
        theme_color: '#1a0f0c',
        icons: [
          { src: 'icons/courbe-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/courbe-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/courbe-pleine-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Tout est mis en cache, ressources PDF.js comprises : l'app doit marcher hors ligne.
        globPatterns: ['**/*.{js,mjs,css,html,png,webp,wasm,bcmap,pfb,ttf,woff2,icc}'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        // Notification du soir : gestionnaires ajoutés au service worker, voir public/notifications.js.
        importScripts: ['notifications.js'],
        globIgnores: ['notifications.js'],
      },
    }),
  ],
  build: { target: 'safari16.4' },
  test: {
    environment: 'node',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}'],
  },
})
