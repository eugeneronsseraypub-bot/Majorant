import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { loadPrefs } from './data/jarvis-store'
import { App } from './ui/App'
import { applyAppearance } from './ui/appearance'
import { PwaUpdate } from './ui/PwaUpdate'
import './ui/styles.css'

// Avant le premier affichage : pas d'éclair d'un thème à l'autre.
applyAppearance(loadPrefs().animations)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <PwaUpdate />
  </StrictMode>,
)
