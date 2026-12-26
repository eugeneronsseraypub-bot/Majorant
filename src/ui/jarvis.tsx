/** Jarvis dans l'application : envoi du dossier, souvenirs. */
import { ClipboardCheck, Timer, Zap } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { launchedOn, useLaunches } from '../data/launch-store'
import { loadMemory, rateTone, resetJarvis, saveMemory, savePrefs, useMascotPrefs } from '../data/jarvis-store'
import { accessoriesOf, acknowledge, earnedBadges, mascotReaction, type MascotPrefs, type Place, type Reaction } from '../pedagogy/mascot'
import { Mascot } from './components/Mascot'
import { useRelayLink } from '../data/relay-db'
import { emptyVoice, saveVoiceState, useVoiceState } from '../data/voice-store'
import { daysBetween, formatMinutes, formatShortDate } from '../domain/dates'
import { aboutOf } from '../pedagogy/acquaintance'
import { buildDayPlan } from '../planning/engine'
import { basisOf } from '../planning/voice'
import { dailyWord } from '../planning/welcome'
import { sendQuestion } from '../relay/chat-service'
import { syncVoice } from '../relay/voice-service'
import { JARVIS, JARVIS_CONTEXT } from '../relay/threads'
import { forgetMemory, loadMemories, syncDossier, type Memory } from '../relay/dossier-service'
import { bigButton, Button, ButtonLink, Card, ConfirmButton, FoldedSection, List, Notice } from './components/primitives'
import { DailyPoint } from './jarvis-word'
import { useMission } from './mission'
import { useWorkspace } from './workspace'

const UPLOAD_DELAY_MS = 2000
const REFRESH_MS = 30 * 60_000

/** Tient le dossier de Jarvis à jour tant que l'application est ouverte et connectée. */
export function useDossierSync() {
  const { ws, today } = useWorkspace()
  const connected = Boolean(useRelayLink())
  const { voice } = useVoiceState()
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
  }, [ws, today, connected, voice])
}

/** L'étudiant répond souvent à plusieurs questions de suite : une seule demande pour toutes. */
const VOICE_DELAY_MS = 45_000
const VOICE_FIRST_DELAY_MS = 4000
const VOICE_CHECK_MS = 15_000

/** Fait écrire par Claude les mots de Jarvis pour les prochains jours, et relève sa réponse. */
export function useVoiceSync() {
  const { ws, today } = useWorkspace()
  const connected = Boolean(useRelayLink())
  const { ownWords, demand } = useMascotPrefs()
  const wanted = ownWords !== false
  const { pending, date } = useVoiceState()
  const waiting = pending !== null
  const basis = basisOf(ws, today, demand)
  const latest = useRef(ws)
  useEffect(() => {
    latest.current = ws
  })
  useEffect(() => {
    // Rien à écrire pour une application encore vide.
    if (!connected || !wanted || !aboutOf(latest.current).name) return
    const sync = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) void syncVoice(latest.current, new Date(), today).catch(() => undefined)
    }
    const timer = setTimeout(sync, date === today && !waiting ? VOICE_DELAY_MS : VOICE_FIRST_DELAY_MS)
    const check = setInterval(sync, waiting ? VOICE_CHECK_MS : REFRESH_MS)
    return () => {
      clearTimeout(timer)
      clearInterval(check)
    }
  }, [basis, today, connected, wanted, waiting, date])
}

const QUICK_QUESTIONS = ['Qu’est-ce que je dois faire maintenant ?', 'Fais le point sur ma semaine.', 'Je n’ai pas envie de travailler.']

const REFRESH_MOOD_MS = 5 * 60_000

/**
 * Réaction du moment, calculée sur l'appareil à partir des données : aucun appel à l'IA.
 * Elle reste affichée jusqu'au prochain changement ; la mémoire retient aussitôt ce qui a été fêté.
 */
export function useMascot(place: Place) {
  const { ws, today } = useWorkspace()
  const prefs = useMascotPrefs()
  const launched = launchedOn(today, useLaunches())
  const sessionStart = useRelayLink()?.reminder?.time ?? null
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), REFRESH_MOOD_MS)
    return () => clearInterval(timer)
  }, [])
  // tick : l'heure change la réaction (matin, séance, soirée).
  const reaction = useMemo<Reaction>(() => mascotReaction({ ws, now: new Date(), memory: loadMemory(), prefs, place, sessionStart, launched }), [ws, prefs, place, sessionStart, launched, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => saveMemory(acknowledge(loadMemory(), ws, reaction, new Date())), [reaction]) // eslint-disable-line react-hooks/exhaustive-deps
  const accessories = useMemo(() => accessoriesOf(earnedBadges(ws)), [ws])
  return { reaction, accessories, prefs }
}

/** Une mission courte vaut mieux que rien : la première du programme qui tient en vingt minutes. */
const SHORT_MINUTES = 20
/** Au-delà, une épreuve n'a pas sa place dans « en ce moment ». */
const SOON_DAYS = 3

/** Haut de l'onglet Jarvis : son mot du moment et ce qu'il peut lancer tout de suite, sans attendre Claude. */
export function JarvisHeader() {
  const { ws, today } = useWorkspace()
  const mission = useMission()
  const plan = useMemo(() => buildDayPlan(ws, new Date()), [ws])
  const queue = [...plan.today, ...plan.later]
  const first = queue[0]
  const short = queue.find((i) => i.minutes <= SHORT_MINUTES && i !== first)
  const { reaction, accessories, prefs } = useMascot('jarvis')
  const { voice } = useVoiceState()
  const launched = launchedOn(today, useLaunches())
  const cold = !launched && plan.doneMinutes === 0
  const word = useMemo(() => dailyWord(ws, new Date(), first, launched, prefs.humor, voice, prefs.demand), [ws, first, launched, prefs.humor, prefs.demand, voice])
  const stern = reaction.big ? null : word.stern
  const event = reaction.line && !stern && !['mission', 'matin', 'libre', 'pas-assez'].includes(reaction.situation)
  const [rated, setRated] = useState<string | null>(null)
  const exams = ws.deadlines.filter((d) => d.date >= today && daysBetween(today, d.date) <= SOON_DAYS && d.kind !== 'autre' && !reaction.line?.includes(d.title))
  const facts = [
    ...exams.map((d) => `${d.title}, ${daysBetween(today, d.date) === 0 ? 'aujourd’hui' : daysBetween(today, d.date) === 1 ? 'demain' : `dans ${daysBetween(today, d.date)} jours`}`),
    plan.today.length > 0 && `${plan.today.length} chose${plan.today.length > 1 ? 's' : ''} dans ta liste, ${formatMinutes(plan.plannedMinutes)}`,
  ].filter(Boolean)
  return (
    <>
      <section aria-label="Jarvis" className="mb-3 flex items-end gap-2.5">
        <Mascot mood={stern ?? reaction.mood} size={104} big={reaction.big} greeting={reaction.situation === 'matin'} accessories={accessories} animate={prefs.animations} className="-ml-2" />
        <div className="min-w-0 flex-1 rounded-3xl rounded-bl-md bg-surface px-4 py-3">
          <p className="text-[16px] leading-snug font-medium" aria-live="polite"><span className="block font-semibold">{word.greeting}</span>{event ? reaction.line : word.cheer}</p>
          {facts.length > 0 && (
            <>
              <p className="mt-2 text-[15px] text-muted">En ce moment, tu as :</p>
              <ul className="mt-0.5 list-disc space-y-0.5 pl-4.5 text-[15px] leading-snug marker:text-accent">
                {facts.map((fact) => <li key={String(fact)}>{fact}</li>)}
              </ul>
            </>
          )}
          {event && reaction.line && rated !== reaction.line && (
            <div className="-mb-2 -ml-2 flex text-sm">
              <button type="button" className="min-h-11 px-2 font-medium text-accent" onClick={() => { rateTone(reaction.tone, 1); setRated(reaction.line) }}>Ça m’aide</button>
              <button type="button" className="min-h-11 px-2 font-medium text-muted" onClick={() => { rateTone(reaction.tone, -1); setRated(reaction.line) }}>Pas pour moi</button>
            </div>
          )}
          {reaction.line && rated === reaction.line && <p className="-mb-2 flex min-h-11 items-center text-sm text-muted">Noté. J’ajuste mon ton.</p>}
        </div>
      </section>
      <DailyPoint word={word} />
      <section aria-label="Tout de suite" className="mb-6">
        {first && (
          <Button variant="primary" className={`${bigButton} px-5`} onClick={() => (cold ? mission.launch(first) : mission.start(first))}>
            <span className="min-w-0">
              <span className="block">{cold ? 'Je m’y mets : 5 minutes' : 'Lancer ma mission'}</span>
              <span className="block truncate text-sm font-normal">{first.title}, {formatMinutes(first.minutes)}</span>
            </span>
            <Zap size={19} fill="currentColor" aria-hidden className="shrink-0" />
          </Button>
        )}
        <div className="mt-2 flex gap-2">
          {short && <Button className="flex-auto px-3 whitespace-nowrap" title={`${short.title}, ${formatMinutes(short.minutes)}`} onClick={() => mission.start(short)}><Timer size={18} aria-hidden className="shrink-0" />J’ai peu de temps</Button>}
          <ButtonLink to="/bilan" className="flex-auto px-3 whitespace-nowrap"><ClipboardCheck size={18} aria-hidden className="shrink-0" />Bilan du jour</ButtonLink>
        </div>
      </section>
      {mission.sheets}
    </>
  )
}

/** Questions en un geste : celles-là partent vraiment à Claude. */
export function QuickQuestions() {
  return (
    <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]" role="group" aria-label="Questions rapides">
      {QUICK_QUESTIONS.map((text) => (
        <button key={text} type="button" className="min-h-11 shrink-0 rounded-full border border-line px-4 text-[15px] font-medium" onClick={() => void sendQuestion({ text, photos: [], subject: null, thread: { id: JARVIS, title: 'Jarvis', context: JARVIS_CONTEXT } })}>
          {text}
        </button>
      ))}
    </div>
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
    <FoldedSection title={`Ce qu’il retient de vos discussions${memories ? ` (${memories.length})` : ''}`}>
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

/** Curseur à crans : chaque position porte un nom, pas un pourcentage qui ne voudrait rien dire. */
function Slider<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  const index = Math.max(0, options.findIndex((o) => o.value === value))
  const last = options.length - 1
  return (
    <label className="grid grid-cols-[6.6rem_1fr_5.4rem] items-center gap-3 text-[15px]">
      <span className="font-medium">{label}</span>
      <input
        type="range"
        min={0}
        max={last}
        step={1}
        value={index}
        aria-valuetext={options[index]!.label}
        className="slider"
        style={{ '--part': `${(index / last) * 100}%` } as CSSProperties}
        onChange={(event) => onChange(options[Number(event.target.value)]!.value)}
      />
      <span className="text-right text-muted">{options[index]!.label}</span>
    </label>
  )
}

function Switch({ label, detail, disabled, checked, onChange }: { label: string; detail?: string; disabled?: boolean; checked: boolean; onChange: () => void }) {
  return (
    <label className="flex min-h-12 items-center gap-3 py-1.5 text-[15px]">
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{label}</span>
        {detail && <span className="block text-sm text-muted">{detail}</span>}
      </span>
      <input type="checkbox" className="switch" aria-label={label} disabled={disabled} checked={checked} onChange={onChange} />
    </label>
  )
}

/** Réglages de la mascotte, propres à cet appareil. */
export function MascotSettings() {
  const prefs = useMascotPrefs()
  const set = (change: Partial<MascotPrefs>) => savePrefs({ ...prefs, ...change })
  const connected = Boolean(useRelayLink())
  const { voice, pending } = useVoiceState()
  const ownWords = connected && prefs.ownWords !== false
  const writing = !connected ? 'Il faut ton relais. Sans lui, il choisit parmi des phrases préparées.'
    : !ownWords ? 'Il choisit parmi des phrases préparées, sans IA.'
    : pending ? 'Claude est en train d’écrire. D’ici là, des phrases préparées.'
    : voice ? `Écrits le ${formatShortDate(voice.date)}. Une demande par jour en général, trois au plus, sur ton abonnement.`
    : 'Pas encore écrits. D’ici là, des phrases préparées.'
  return (
    <>
      <Card className="mb-3 space-y-1">
        <Slider label="Humour" value={prefs.humor} onChange={(humor) => set({ humor })} options={[{ value: 0, label: 'Aucun' }, { value: 1, label: 'Léger' }, { value: 2, label: 'Taquin' }]} />
        <Slider label="Exigence" value={prefs.demand} onChange={(demand) => set({ demand })} options={[{ value: 1, label: 'Douce' }, { value: 2, label: 'Normale' }, { value: 3, label: 'Haute' }]} />
        <Slider label="Énergie" value={prefs.intensity} onChange={(intensity) => set({ intensity })} options={[{ value: 1, label: 'Sobre' }, { value: 2, label: 'Normale' }, { value: 3, label: 'Expansive' }]} />
        <Slider label="Fréquence" value={prefs.frequency} onChange={(frequency) => set({ frequency })} options={[{ value: 'silencieux', label: 'Silence' }, { value: 'important', label: 'L’important' }, { value: 'souvent', label: 'Souvent' }]} />
        <p className="text-sm text-muted">{prefs.demand === 1 ? 'Exigence douce : il encourage, et te laisse arrêter quand tu veux.' : 'Il réclame le temps de travail fixé dans les réglages, trois heures au moins, et te retient si tu arrêtes avant. Il se calme un jour « À plat » et tard le soir.'}</p>
      </Card>
      <Card className="mb-3 divide-y divide-line py-1.5">
        <Switch label="Ses mots écrits par Claude" detail={writing} disabled={!connected} checked={ownWords} onChange={() => { set({ ownWords: !ownWords }); if (ownWords) saveVoiceState(emptyVoice) }} />
        <Switch label="Apprendre de mes habitudes" detail="Il retient quand tu commences, quand tu arrêtes et ce qui te relance. Dans Majorant seulement." checked={prefs.learn !== false} onChange={() => set({ learn: prefs.learn === false })} />
        <Switch label="Discret en cours" detail="Il se tait pendant ton emploi du temps." checked={prefs.discreetInClass} onChange={() => set({ discreetInClass: !prefs.discreetInClass })} />
        <Switch label="Animations" checked={prefs.animations} onChange={() => set({ animations: !prefs.animations })} />
      </Card>
      <ConfirmButton quiet className="w-full" label="Réinitialiser Jarvis" confirmLabel="Revenir au caractère d’origine ?" onConfirm={resetJarvis} />
      <p className="mt-1 px-1 text-sm text-muted">Ces réglages restent sur cet appareil. Jarvis apprend aussi de tes « Ça m’aide » et « Pas pour moi ».</p>
    </>
  )
}
