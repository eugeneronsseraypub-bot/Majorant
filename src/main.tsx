import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './ui/App'
import { PwaUpdate } from './ui/PwaUpdate'
import './ui/styles.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <PwaUpdate />
  </StrictMode>,
)
