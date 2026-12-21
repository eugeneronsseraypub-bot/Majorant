/** Jarvis dans l'application : envoi du dossier, souvenirs. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { loadMemory, rateTone, saveMemory, savePrefs, useMascotPrefs } from '../data/jarvis-store'
import { accessoriesOf, acknowledge, earnedBadges, mascotReaction, recapLine, weeklyChallenge, weekRecap, type MascotPrefs, type Place, type Reaction } from '../pedagogy/mascot'
import { Mascot } from './components/Mascot'
import { useRelayLink } from '../data/relay-db'
import { formatMinutes } from '../domain/dates'
import { buildDayPlan } from '../planning/engine'
import { sendQuestion } from '../relay/chat-service'
import { JARVIS, JARVIS_CONTEXT } from '../relay/threads'
import { forgetMemory, loadMemories, syncDossier, type Memory } from '../relay/dossier-service'
import { ButtonLink, Card, ConfirmButton, FoldedSection, List, Meta, Notice, Segmented } from './components/primitives'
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

const REFRESH_MOOD_MS = 5 * 60_000

/**
 * Réaction du moment, calculée sur l'appareil à partir des données : aucun appel à l'IA.
 * Elle reste affichée jusqu'au prochain changement ; la mémoire retient aussitôt ce qui a été fêté.
 */
export function useMascot(place: Place) {
  const { ws } = useWorkspace()
  const prefs = useMascotPrefs()
  const sessionStart = useRelayLink()?.reminder?.time ?? null
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), REFRESH_MOOD_MS)
    return () => clearInterval(timer)
  }, [])
  // tick : l'heure change la réaction (matin, séance, soirée).
  const reaction = useMemo<Reaction>(() => mascotReaction({ ws, now: new Date(), memory: loadMemory(), prefs, place, sessionStart }), [ws, prefs, place, sessionStart, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => saveMemory(acknowledge(loadMemory(), ws, reaction, new Date())), [reaction]) // eslint-disable-line react-hooks/exhaustive-deps
  const accessories = useMemo(() => accessoriesOf(earnedBadges(ws, '')), [ws])
  return { reaction, accessories, prefs }
}

/** Jarvis en une ligne, sur l'accueil et pendant une séance. */
export function MascotLine({ place }: { place: Place }) {
  const { reaction, accessories, prefs } = useMascot(place)
  if (place === 'seance' && !reaction.line) {
    return (
      <div className="float-right -mt-1 ml-3">
        <Mascot mood={reaction.mood} size={44} accessories={accessories} animate={prefs.animations} />
      </div>
    )
  }
  return (
    <div className="mb-4 flex items-center gap-3" aria-live="polite">
      <Mascot mood={reaction.mood} size={place === 'seance' ? 52 : 60} big={reaction.big} greeting={reaction.situation === 'matin'} accessories={accessories} animate={prefs.animations} />
      {reaction.line && <p className="min-w-0 flex-1 rounded-2xl rounded-bl-md bg-surface px-3.5 py-2.5 text-[15px] leading-snug">{reaction.line}</p>}
    </div>
  )
}

/** Haut de l'onglet Jarvis : la mascotte, le conseil du moment calculé par l'application, des questions en un geste. */
export function JarvisHeader() {
  const { ws } = useWorkspace()
  const connected = Boolean(useRelayLink())
  const plan = useMemo(() => buildDayPlan(ws, new Date()), [ws])
  const first = plan.today[0] ?? plan.later[0]
  const { reaction, accessories, prefs } = useMascot('jarvis')
  const [rated, setRated] = useState<string | null>(null)
  return (
    <>
      <section aria-label="Jarvis" className="mb-5 flex flex-col items-center text-center">
        <Mascot mood={reaction.mood} size={132} big={reaction.big} greeting={reaction.situation === 'matin'} accessories={accessories} animate={prefs.animations} />
        {reaction.line && <p className="mt-3 max-w-sm rounded-2xl bg-surface px-4 py-3 text-[16px] leading-snug" aria-live="polite">{reaction.line}</p>}
        {reaction.line && rated !== reaction.line && (
          <div className="mt-1 flex gap-1 text-sm">
            <button type="button" className="min-h-11 px-3 font-medium text-accent" onClick={() => { rateTone(reaction.tone, 1); setRated(reaction.line) }}>Ça m’aide</button>
            <button type="button" className="min-h-11 px-3 font-medium text-muted" onClick={() => { rateTone(reaction.tone, -1); setRated(reaction.line) }}>Pas pour moi</button>
          </div>
        )}
        {rated === reaction.line && <p className="mt-1 min-h-11 text-sm text-muted">Noté. J’ajuste mon ton.</p>}
      </section>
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
            <button key={text} type="button" className="min-h-11 rounded-full bg-surface px-4 text-[15px] font-medium" onClick={() => void sendQuestion({ text, photos: [], subject: null, thread: { id: JARVIS, title: 'Jarvis', context: JARVIS_CONTEXT } })}>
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

/** Semaine, défi et récompenses : la régularité et l'effort comptent autant que les réussites. */
export function JarvisProgress() {
  const { ws, today } = useWorkspace()
  const prefs = useMascotPrefs()
  const recap = useMemo(() => weekRecap(ws, today), [ws, today])
  const challenge = useMemo(() => weeklyChallenge(ws, today), [ws, today])
  const badges = useMemo(() => earnedBadges(ws, today), [ws, today])
  const said = recapLine(recap)
  const done = Math.min(challenge.done, challenge.goal)
  return (
    <>
      <section aria-label="Ta semaine" className="mb-5 rounded-2xl bg-surface p-4">
        <div className="flex items-center gap-3">
          <Mascot mood={said.mood} size={48} animate={false} />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-accent">Ta semaine</p>
            <p className="text-[15px] leading-snug">{said.text}</p>
          </div>
        </div>
        <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
          {[
            ['Jours actifs', `${recap.activeDays}/7`],
            ['Réussis seul', String(recap.alone)],
            ['Compétences en progrès', String(recap.skillsUp)],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl bg-sunken px-2 py-2">
              <dd className="text-[20px] font-bold">{value}</dd>
              <dt className="text-xs leading-tight text-muted">{label}</dt>
            </div>
          ))}
        </dl>
        <div className="mt-4">
          <p className="text-[15px] font-medium">Défi : {challenge.title}</p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-valuemin={0} aria-valuemax={challenge.goal} aria-valuenow={done} aria-label="Avancement du défi">
            <div className="h-full rounded-full bg-accent" style={{ width: `${(done / challenge.goal) * 100}%` }} />
          </div>
          <p className="mt-1 text-sm text-muted">{done >= challenge.goal ? 'Défi relevé. Jarvis est fier, et il le dira.' : `${done} sur ${challenge.goal}, d’ici dimanche.`}</p>
        </div>
      </section>
      <FoldedSection title={`Récompenses (${badges.length})`}>
        {badges.length === 0 ? (
          <p className="px-1 text-[15px] text-muted">Note ton premier essai : Jarvis tient les comptes, et certaines récompenses changent son allure.</p>
        ) : (
          <List>
            {badges.map((b) => (
              <li key={b.id} className="px-4 py-3">
                <p className="font-medium">{b.title}</p>
                <p className="text-[15px] text-muted">{b.detail}</p>
              </li>
            ))}
          </List>
        )}
        {prefs.animations && badges.length > 0 && <p className="mt-2 px-1 text-sm text-muted">Les accessoires se gagnent : régularité, exercice difficile seul, compétence maîtrisée.</p>}
      </FoldedSection>
    </>
  )
}

/** Réglages de la mascotte, propres à cet appareil. */
export function MascotSettings() {
  const prefs = useMascotPrefs()
  const set = (change: Partial<MascotPrefs>) => savePrefs({ ...prefs, ...change })
  const preview = prefs.frequency === 'silencieux' ? 'neutre' : prefs.humor === 2 ? 'content' : prefs.demand === 3 ? 'determine' : 'neutre'
  return (
    <Card className="space-y-4">
      <div className="flex items-center gap-3">
        <Mascot mood={preview} size={56} animate={prefs.animations} />
        <p className="text-[15px] text-muted">Ces réglages restent sur cet appareil. Jarvis apprend aussi de tes « Ça m’aide » et « Pas pour moi ».</p>
      </div>
      <div>
        <p className="mb-1.5 text-sm font-medium text-muted">Personnalité</p>
        <Segmented label="Personnalité" value={prefs.intensity} onChange={(intensity) => set({ intensity })} options={[{ value: 1, label: 'Sobre' }, { value: 2, label: 'Normale' }, { value: 3, label: 'Expansive' }]} />
      </div>
      <div>
        <p className="mb-1.5 text-sm font-medium text-muted">Humour</p>
        <Segmented label="Humour" value={prefs.humor} onChange={(humor) => set({ humor })} options={[{ value: 0, label: 'Aucun' }, { value: 1, label: 'Léger' }, { value: 2, label: 'Taquin' }]} />
      </div>
      <div>
        <p className="mb-1.5 text-sm font-medium text-muted">Exigence</p>
        <Segmented label="Exigence" value={prefs.demand} onChange={(demand) => set({ demand })} options={[{ value: 1, label: 'Douce' }, { value: 2, label: 'Normale' }, { value: 3, label: 'Haute' }]} />
      </div>
      <div>
        <p className="mb-1.5 text-sm font-medium text-muted">Interventions</p>
        <Segmented label="Interventions" value={prefs.frequency} onChange={(frequency) => set({ frequency })} options={[{ value: 'souvent', label: 'Souvent' }, { value: 'important', label: 'L’important' }, { value: 'silencieux', label: 'Silence' }]} />
      </div>
      <label className="flex min-h-11 items-center gap-3 text-[15px]">
        <input type="checkbox" className="size-5 shrink-0 accent-accent" checked={prefs.animations} onChange={() => set({ animations: !prefs.animations })} />
        Animations
      </label>
      <label className="flex min-h-11 items-center gap-3 text-[15px]">
        <input type="checkbox" className="size-5 shrink-0 accent-accent" checked={prefs.discreetInClass} onChange={() => set({ discreetInClass: !prefs.discreetInClass })} />
        Discret pendant les cours de l’emploi du temps
      </label>
    </Card>
  )
}
