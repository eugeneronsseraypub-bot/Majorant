/** Jarvis dans l'application : envoi du dossier, souvenirs. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRelayLink } from '../data/relay-db'
import { formatMinutes } from '../domain/dates'
import { buildDayPlan } from '../planning/engine'
import { sendQuestion } from '../relay/chat-service'
import { forgetMemory, loadMemories, syncDossier, type Memory } from '../relay/dossier-service'
import { ButtonLink, ConfirmButton, FoldedSection, List, Meta, Notice } from './components/primitives'
import { useWorkspace } from './workspace'

const UPLOAD_DELAY_MS = 2000
const REFRESH_MS = 30 * 60_000

/** Tient le dossier de Jarvis à jour tant que l'application est ouverte et connectée. */
export function useDossierSync() {
  const { ws, today } = useWorkspace()
  const connected = Boolean(useRelayLink())
  useEffect(() => {
    if (!connected) return
    const sync = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) void syncDossier(ws, new Date(), today).catch(() => undefined)
    }
    const timer = setTimeout(sync, UPLOAD_DELAY_MS)
    const refresh = setInterval(sync, REFRESH_MS)
    window.addEventListener('online', sync)
    return () => {
      clearTimeout(timer)
      clearInterval(refresh)
      window.removeEventListener('online', sync)
    }
  }, [ws, today, connected])
}

const QUICK_QUESTIONS = ['Qu’est-ce que je dois faire maintenant ?', 'Fais le point sur ma semaine.', 'Je n’ai pas envie de travailler.']

/** Haut de l'onglet Jarvis : le conseil du moment, calculé par l'application, et des questions en un geste. */
export function JarvisHeader() {
  const { ws } = useWorkspace()
  const connected = Boolean(useRelayLink())
  const plan = useMemo(() => buildDayPlan(ws, new Date()), [ws])
  const first = plan.today[0] ?? plan.later[0]
  return (
    <>
      {first && (
        <section aria-label="Maintenant" className="mb-5 rounded-2xl bg-surface p-4">
          <p className="text-sm font-semibold text-accent">Maintenant</p>
          <p className="mt-1 text-[17px] leading-snug font-semibold break-words">{first.title}</p>
          <Meta items={[first.reason, formatMinutes(first.minutes)]} />
          <ButtonLink to="/" className="mt-3 w-full">Commencer depuis l’accueil</ButtonLink>
        </section>
      )}
      {connected && (
        <div className="mb-5 flex flex-wrap gap-2" aria-label="Questions rapides">
          {QUICK_QUESTIONS.map((text) => (
            <button key={text} type="button" className="min-h-11 rounded-full bg-surface px-4 text-[15px] font-medium" onClick={() => void sendQuestion({ text, photos: [], subject: null })}>
              {text}
            </button>
          ))}
        </div>
      )}
    </>
  )
}

const memorySubjects: Record<Memory['subject'], string> = {
  objectif: 'Objectif', habitude: 'Habitude', difficulte: 'Difficulté', reussite: 'Réussite', preference: 'Préférence', resultat: 'Résultat', autre: 'Note',
}

/** Ce que Claude a retenu : tout est visible, et chaque souvenir peut être effacé. */
export function MemoryList() {
  const [memories, setMemories] = useState<Memory[] | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => {
    loadMemories().then(setMemories, () => setError('Souvenirs injoignables : vérifie ta connexion.'))
  }, [])
  useEffect(load, [load])
  return (
    <FoldedSection title={`Ce que Jarvis sait de toi${memories ? ` (${memories.length})` : ''}`}>
      {error && <Notice tone="danger">{error}</Notice>}
      {memories?.length === 0 && <p className="px-1 text-[15px] text-muted">Rien pour l’instant. Dis-lui tes objectifs ou ce qui te bloque : il s’en souviendra et tu pourras l’effacer ici.</p>}
      {memories && memories.length > 0 && (
        <List>
          {memories.map((m) => (
            <li key={m.id} className="px-4 py-3">
              <p className="text-sm font-semibold text-muted">{memorySubjects[m.subject]}</p>
              <p className="text-[15px] break-words">{m.text}</p>
              <ConfirmButton className="mt-2" label="Oublier" confirmLabel="Effacer ce souvenir ?" onConfirm={() => void forgetMemory(m.id).then(load, () => setError('Effacement impossible : réessaie.'))} />
            </li>
          ))}
        </List>
      )}
    </FoldedSection>
  )
}
