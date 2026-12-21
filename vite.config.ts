import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Chemins relatifs : le build fonctionne à la racine d'un domaine comme dans un sous-dossier.
  base: './',
  plugins: [
    react(),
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
        background_color: '#f4f4f2',
        theme_color: '#f4f4f2',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Tout est mis en cache, ressources PDF.js comprises : l'app doit marcher hors ligne.
        globPatterns: ['**/*.{js,mjs,css,html,png,wasm,bcmap,pfb,ttf,icc}'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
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
