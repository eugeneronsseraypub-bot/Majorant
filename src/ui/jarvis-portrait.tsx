/** Ce que Jarvis a compris de l'étudiant : portrait écrit par Claude, habitudes constatées. Tout se lit, se corrige et s'efface. */
import { useEffect, useRef, useState } from 'react'
import { savePrefs, useMascotPrefs } from '../data/jarvis-store'
import { usePortraitState } from '../data/portrait-store'
import { useRelayLink } from '../data/relay-db'
import { tellJarvis } from '../data/repositories'
import { collectReceived, forgetSignals } from '../data/signals'
import { bindPunctuation, formatShortDate } from '../domain/dates'
import type { Portrait } from '../domain/schema'
import { aboutOf } from '../pedagogy/acquaintance'
import { habitsOf } from '../planning/habits'
import { canRedraw, judged, portraitWait, withoutPortrait } from '../planning/portrait'
import { syncPortrait } from '../relay/portrait-service'
import { Button, ConfirmButton, FoldedSection, List, Notice } from './components/primitives'
import { useWorkspace } from './workspace'

/** Range les notifications arrivées pendant que l'application était fermée. */
export function useReceivedSync() {
  useEffect(() => {
    const collect = () => {
      if (document.visibilityState === 'visible') void collectReceived().catch(() => undefined)
    }
    collect()
    document.addEventListener('visibilitychange', collect)
    return () => document.removeEventListener('visibilitychange', collect)
  }, [])
}

const FIRST_DELAY_MS = 8000
const CHECK_MS = 20_000
const REFRESH_MS = 30 * 60_000
/** Claude répond en une ou deux minutes. Au-delà, inutile d'interroger le relais sans arrêt. */
const PATIENCE_MS = 10 * 60_000

/** Demande un portrait par semaine et relève la réponse, tant que l'application est ouverte. */
export function usePortraitSync() {
  const { ws, today } = useWorkspace()
  const connected = Boolean(useRelayLink())
  const { learn } = useMascotPrefs()
  const { pending } = usePortraitState()
  const latest = useRef(ws)
  useEffect(() => {
    latest.current = ws
  })
  const due = portraitWait(ws, today) === null
  const at = pending?.at ?? null
  useEffect(() => {
    if (!connected || learn === false || (!due && !at)) return
    const sync = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) void syncPortrait(latest.current, new Date(), today).catch(() => undefined)
    }
    const waiting = at !== null && Date.now() - Date.parse(at) < PATIENCE_MS
    const timer = setTimeout(sync, FIRST_DELAY_MS)
    const check = setInterval(sync, waiting ? CHECK_MS : REFRESH_MS)
    return () => {
      clearTimeout(timer)
      clearInterval(check)
    }
  }, [connected, learn, due, at, today])
}

type Trait = Portrait['traits'][number]
const themeLabels: Record<Trait['theme'], string> = { declic: 'Ce qui te lance', frein: 'Ce qui t’arrête', rythme: 'Ton rythme', methode: 'Ta méthode', moral: 'Ton moral', matiere: 'Une matière', ambition: 'Ton ambition' }
const trustLabels: Record<Trait['trust'], string> = { hypothese: 'une hypothèse', probable: 'probable', sur: 'vu plusieurs fois' }

function TraitItem({ trait }: { trait: Trait }) {
  const { today } = useWorkspace()
  const [correcting, setCorrecting] = useState(false)
  const [truth, setTruth] = useState('')
  const judge = (isTrue: boolean) => void tellJarvis((about) => judged(about, trait.text, isTrue, today, truth))
  return (
    <li className="px-4 py-3">
      <p className="text-sm font-semibold text-muted">{themeLabels[trait.theme]}, {trait.confirmed ? 'confirmé par toi' : trustLabels[trait.trust]}</p>
      <p className="mt-0.5 text-[16px] leading-snug break-words">{bindPunctuation(trait.text)}</p>
      <p className="mt-1 text-sm break-words text-muted">D’après : {bindPunctuation(trait.proof)}</p>
      {correcting ? (
        <form onSubmit={(event) => { event.preventDefault(); judge(false) }}>
          <label className="mt-2 block text-[15px] font-medium">
            Et en vrai ?
            <input className="input mt-1 font-normal" value={truth} maxLength={300} placeholder="Facultatif" autoComplete="off" onChange={(event) => setTruth(event.target.value)} />
          </label>
          <div className="mt-2 flex gap-2">
            <Button type="submit" variant="primary" className="flex-1">{truth.trim() ? 'Corriger' : 'Retirer'}</Button>
            <Button onClick={() => setCorrecting(false)}>Annuler</Button>
          </div>
        </form>
      ) : (
        <div className="mt-2 flex gap-2">
          {!trait.confirmed && <Button onClick={() => judge(true)}>C’est vrai</Button>}
          <Button onClick={() => setCorrecting(true)}>C’est faux</Button>
        </div>
      )}
    </li>
  )
}

export function PortraitSection() {
  const { ws, today } = useWorkspace()
  const connected = Boolean(useRelayLink())
  const prefs = useMascotPrefs()
  const { pending, askedOn } = usePortraitState()
  const [error, setError] = useState('')
  const { portrait, refused, path } = aboutOf(ws)
  const learning = prefs.learn !== false
  const habits = habitsOf(ws, today)
  const wait = portraitWait(ws, today)
  const status = !learning ? 'Il n’apprend plus de tes habitudes. Tu peux le réactiver dans ses réglages.'
    : !connected ? 'Le portrait est écrit par Claude : il faut ton relais. Tes habitudes, elles, sont comptées ici.'
    : pending ? 'Claude est en train de l’écrire. Il sera là d’ici quelques minutes.'
    : wait ?? 'Il écrira le prochain dans un instant.'
  const redraw = () => {
    setError('')
    syncPortrait(ws, new Date(), today, true).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Demande impossible : réessaie.'))
  }
  const past = (path ?? []).filter((p) => p.date !== portrait?.date).slice(-6).reverse()
  return (
    <FoldedSection title={`Ce que Jarvis a compris de toi${portrait ? ` (${formatShortDate(portrait.date)})` : ''}`}>
      {portrait && (
        <>
          <p className="mb-2 px-1 text-[15px] text-muted">Écrit par Claude d’après ton travail noté. Il peut se tromper : c’est toi qui tranches, et il en tient compte.</p>
          {portrait.evolution && <p className="mb-3 rounded-2xl bg-surface px-4 py-3 text-[15px] leading-snug"><span className="block text-sm font-semibold text-muted">Ce qui a changé</span>{bindPunctuation(portrait.evolution)}</p>}
          {portrait.traits.length > 0 && <List>{portrait.traits.map((trait) => <TraitItem key={trait.text} trait={trait} />)}</List>}
          <p className="mt-3 rounded-2xl bg-surface px-4 py-3 text-[15px] leading-snug"><span className="block text-sm font-semibold text-muted">Comment il compte te parler</span>{bindPunctuation(portrait.talk)}</p>
        </>
      )}
      <h3 className={`px-1 text-[16px] font-semibold ${portrait ? 'mt-5' : ''}`}>Ce que montrent tes séances</h3>
      {habits.length > 0 ? (
        <ul className="mt-1 divide-y divide-line overflow-hidden rounded-2xl bg-surface">
          {habits.map((h) => (
            <li key={h.id} className="px-4 py-3">
              <p className="text-[16px] leading-snug">{bindPunctuation(h.text)}</p>
              <p className="mt-0.5 text-sm text-muted">{h.basis}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 px-1 text-[15px] text-muted">Je ne sais pas encore. Il me faut au moins cinq jours où tu commences et arrêtes dans Majorant : compte deux à trois semaines.</p>
      )}
      <p aria-live="polite" className="mt-4 px-1 text-[15px]">{status}</p>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="mt-2 flex flex-wrap gap-2">
        {portrait && connected && learning && !pending && askedOn !== today && canRedraw(ws, today) && <Button onClick={redraw}>Refaire le portrait</Button>}
        {(portrait || Boolean(refused?.length)) && <ConfirmButton label="Effacer le portrait" confirmLabel="Effacer pour de bon ?" onConfirm={() => void tellJarvis(withoutPortrait)} />}
        {ws.signals.length > 0 && <ConfirmButton label="Effacer mes habitudes" confirmLabel="Tout effacer ?" onConfirm={() => void forgetSignals()} />}
        {!learning && <Button onClick={() => savePrefs({ ...prefs, learn: true })}>Réactiver</Button>}
      </div>
      {past.length > 0 && (
        <div className="mt-4 px-1">
          <h3 className="text-sm font-semibold text-muted">Avant</h3>
          <ul className="mt-1 space-y-1.5 text-[15px] leading-snug">{past.map((p) => <li key={p.date}><span className="text-muted">{formatShortDate(p.date)} : </span>{bindPunctuation(p.text)}</li>)}</ul>
        </div>
      )}
      <p className="mt-3 px-1 text-sm text-muted">Il ne note que ce que tu fais dans Majorant : départs, arrêts, messages reçus. Rien de ton téléphone. {connected ? 'Claude lit ce résumé par ton relais.' : 'Tout reste sur cet appareil et dans tes sauvegardes.'}</p>
    </FoldedSection>
  )
}
