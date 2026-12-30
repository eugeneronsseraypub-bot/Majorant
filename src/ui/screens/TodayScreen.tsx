/** Accueil : une chose à faire par matière, et rien d’autre. Le reste est dans « Toute ma liste ». */
import { Check, ChevronRight, Play, Rocket, Settings } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { daysWithoutBackup } from '../../backup/reminder'
import { addPcsiSubjects } from '../../data/commands'
import { loadDemo } from '../../data/demo'
import { useFocus } from '../../data/focus-store'
import { launchedOn, useLaunches } from '../../data/launch-store'
import { noteSignal } from '../../data/signals'
import { useVoiceState } from '../../data/voice-store'
import { useRelayLink } from '../../data/relay-db'
import { bindPunctuation, formatLongDate, formatMinutes, isLate, minutesOfDay } from '../../domain/dates'
import { slotKindLabels } from '../../domain/labels'
import type { Slot } from '../../domain/schema'
import { aboutOf, classesOn } from '../../pedagogy/acquaintance'
import { homeCards, type HomeCard } from '../../planning/day-list'
import { tomorrowOf } from '../../planning/day-review'
import { effortOn, type Effort } from '../../planning/drive'
import { buildDayPlan, type DayPlan, type WorkItem } from '../../planning/engine'
import { isCold } from '../../planning/launch'
import { currentAndNext } from '../../planning/timetable'
import { dailyWord, type DailyWord } from '../../planning/welcome'
import { CheckCircle } from '../components/items'
import { Mascot } from '../components/Mascot'
import { AddButton, bigButton, Button, ButtonLink, Dot, Empty, Notice, Page } from '../components/primitives'
import { Scene } from '../components/Scene'
import { Speech } from '../components/Speech'
import { useMascot } from '../jarvis'
import { QuestionCard } from '../jarvis-word'
import { startLabel, useMission } from '../mission'
import { threadOf } from '../../relay/threads'
import { AskClaude } from '../chat-link'
import { RelayNotice } from '../relay-panels'
import { useWorkspace } from '../workspace'

export function TodayScreen() {
  const { ws, now, today } = useWorkspace()
  const connected = Boolean(useRelayLink())
  const timer = useFocus()
  const mission = useMission()
  const jarvis = useMascot('accueil')
  const unsavedDays = daysWithoutBackup(ws, today)
  const [awake, setAwake] = useState(false)

  const plan = useMemo(() => buildDayPlan(ws, now), [ws, now])
  const cards = useMemo(() => homeCards(ws, now), [ws, now])
  const isEmpty = ws.subjects.length === 0 && ws.tasks.length === 0 && ws.deadlines.length === 0
  const running = (item: WorkItem) => timer !== null && (timer.key === `exercise:${item.exerciseId}` || (item.source === 'task' && timer.key === `task:${item.refId}`))
  const started = cards.find((c) => c.items.some(running))
  /** Ce qui est commencé passe devant, sinon l'ordre de la liste. */
  const shown = started ? [started, ...cards.filter((c) => c !== started)] : cards
  const first = shown[0]?.items[0]
  const { current, next: coming } = currentAndNext(classesOn(ws, today), minutesOfDay(now))
  const launched = launchedOn(today, useLaunches())
  const { voice } = useVoiceState()
  const word = useMemo(() => dailyWord(ws, now, first, launched, jarvis.prefs.humor, voice, jarvis.prefs.demand), [ws, now, first, launched, jarvis.prefs.humor, jarvis.prefs.demand, voice])
  const effort = useMemo(() => effortOn(ws, today, jarvis.prefs.demand), [ws, today, jarvis.prefs.demand])
  const talks = jarvis.prefs.frequency === 'souvent' && !(current && jarvis.prefs.discreetInClass)
  const resting = !isEmpty && !awake && !timer && (isLate(now) || (plan.today.length === 0 && plan.doneMinutes > 0 && !(effort.short && first)))
  const about = aboutOf(ws)

  return (
    <Page
      scene={<Scene kind={resting && isLate(now) ? 'lune' : 'nuit'} />}
      title="Aujourd’hui"
      eyebrow={formatLongDate(today)}
      action={
        <div className="flex gap-2">
          <Link to="/reglages" aria-label="Réglages" className="grid size-11 place-items-center rounded-full bg-sunken/80 md:hidden">
            <Settings size={20} aria-hidden />
          </Link>
          <AddButton label="Ajouter une tâche" onClick={mission.addTask} />
        </div>
      }
    >
      {!resting && <Welcome jarvis={jarvis} word={word} talks={talks} slot={current ?? coming ?? null} current={Boolean(current)} />}
      {/* Premier contact seulement : ensuite, ses questions sont dans l'onglet Jarvis. */}
      {!resting && !isEmpty && about.name === '' && about.skipped.length === 0 && <QuestionCard />}
      <div className="mb-4 space-y-3 empty:hidden">
        <RelayNotice />
      </div>

      {isEmpty ? (
        <Empty
          title="Commence par tes matières"
          action={
            <>
              <Button variant="primary" onClick={() => void addPcsiSubjects()}>Ajouter les matières de PCSI</Button>
              <Button onClick={() => void loadDemo(today)}>Voir avec des données de démonstration</Button>
            </>
          }
        >
          Ajoute ensuite tes échéances et tes tâches : Majorant te dira chaque jour par quoi commencer.
        </Empty>
      ) : resting ? (
        <Resting plan={plan} effort={effort} jarvis={jarvis} onContinue={first && (() => setAwake(true))} />
      ) : first ? (
        <div className="space-y-2.5">
          {timer && !started && <RunningCard title={timer.title} />}
          {shown.map((card, i) => (
            <SubjectCard key={card.subject?.id ?? ''} card={card} lead={i === 0 && !(timer && !started)} running={running} cold={isCold(launched, plan.doneMinutes)} mission={mission} />
          ))}
        </div>
      ) : connected && ws.skills.length === 0 ? (
        <Empty
          title="Ton programme attend tes cours"
          action={
            <>
              <ButtonLink to="/analyse" variant="primary">Faire analyser un cours</ButtonLink>
              <Button onClick={mission.addTask}>Ajouter une tâche</Button>
            </>
          }
        >
          Majorant ne connaît encore aucune compétence à travailler. Un cours et son TD suffisent pour commencer.
        </Empty>
      ) : ws.skills.length > 0 && ws.chapters.every((c) => c.status === 'a_venir') ? (
        <Empty title="Où en es-tu ?" action={<><ButtonLink to={`/matiere/${cards.find((c) => c.unplaced)?.subject?.id ?? ''}`} variant="primary">Dire où j’en suis</ButtonLink><Button onClick={mission.addTask}>Ajouter une tâche</Button></>}>
          Tes chapitres sont tous « à venir ». Dis ce que tu connais déjà et je prépare la suite.
        </Empty>
      ) : (
        <Empty title="Rien à faire pour l’instant" action={<Button variant="primary" onClick={mission.addTask}>Ajouter une tâche</Button>}>
          Aucune tâche, révision ou échéance proche.
        </Empty>
      )}

      {!isEmpty && (
        <Link to="/liste" className="mt-3 flex min-h-12 items-center justify-center gap-1 text-[16px] font-medium text-accent">
          Toute ma liste{plan.today.length > 0 && ` (${plan.today.length})`}
          <ChevronRight size={18} aria-hidden />
        </Link>
      )}

      {unsavedDays !== null && (
        <div className="mt-4">
          <Notice>
            <p>Ton travail n’existe que sur cet appareil, sans copie depuis {unsavedDays} jours.</p>
            <Link to="/reglages" className="-mb-1 inline-flex min-h-11 items-center font-semibold text-accent">Sauvegarder</Link>
          </Notice>
        </div>
      )}
      {mission.sheets}
    </Page>
  )
}

/** Situations sans événement : Jarvis dit alors un mot tiré de la vie de l'étudiant, pas une formule. */
const ORDINARY = ['mission', 'matin', 'libre']
/** Déjà dit à l'accueil par le récapitulatif, le point du jour ou le mot d'ami : la blague garde sa place. */
const RECAPPED = ['examen', 'sans-nouvelles', 'demarrage', 'serie', 'tard', 'pas-assez']

/** Au-delà, la bulle pousserait le bouton de la mission hors de l'écran : la blague laisse la place au mot du jour. */
const BUBBLE_MAX = 150

/** Jarvis et sa bulle : il salue par le prénom, puis réagit à ce qui s'est passé ou encourage. Réglé sur le silence, il se tait. */
function Welcome({ jarvis: { reaction, accessories, prefs }, word, talks, slot, current }: { jarvis: ReturnType<typeof useMascot>; word: DailyWord; /** Réglé sur « Souvent », hors des cours : il plaisante et encourage. */ talks: boolean; slot: Slot | null; current: boolean }) {
  const quiet = prefs.frequency === 'silencieux' || (current && prefs.discreetInClass)
  // Loin de l'objectif, seule une vraie fête passe devant l'exigence.
  const stern = reaction.big ? null : word.stern
  const event = reaction.line && !stern && !ORDINARY.includes(reaction.situation) ? reaction.line : null
  // Le récapitulatif est dans la carte juste dessous. Une réaction à ce qui vient de se passer remplace la blague.
  const joke = word.joke && word.joke.length + word.cheer.length <= BUBBLE_MAX ? word.joke : null
  const said = (talks ? [(RECAPPED.includes(reaction.situation) ? null : event) ?? joke, word.cheer] : [event]).filter((l): l is string => Boolean(l))
  return (
    <div className="-mt-1 mb-3 flex items-center gap-3">
      <Link to="/jarvis" aria-label="Ouvrir Jarvis" className="shrink-0 rounded-3xl">
        <Mascot mood={stern ?? reaction.mood} posture={reaction.big || reaction.situation === 'matin' ? 'debout' : 'lecture'} size={124} big={reaction.big} greeting={reaction.situation === 'matin'} accessories={accessories} animate={prefs.animations} />
      </Link>
      {(said.length > 0 || slot || !quiet) && (
        <Speech className="min-w-0 flex-1">
          {!quiet && <p className="font-semibold">{word.greeting}</p>}
          {said.length > 0 && <div aria-live="polite" className="space-y-1.5">{said.map((line) => <p key={line}>{bindPunctuation(line)}</p>)}</div>}
          {slot && <p className={`text-sm font-normal text-muted ${said.length > 0 || !quiet ? 'mt-1.5' : ''}`}><SlotSentence prefix={current ? 'En ce moment' : 'Prochain créneau'} slot={slot} until={current} /></p>}
        </Speech>
      )}
    </div>
  )
}

/** Une matière, une seule chose à faire. Un appui sur la carte montre les détails. */
function SubjectCard({ card, lead, running, cold, mission }: {
  card: HomeCard
  /** Première de la liste : c'est par là qu'il commence. */
  lead: boolean
  running: (item: WorkItem) => boolean
  /** Rien n'est commencé aujourd'hui : le premier bouton lance cinq minutes, c'est le pas le plus dur. */
  cold: boolean
  mission: ReturnType<typeof useMission>
}) {
  const { chapter } = useWorkspace()
  const timer = useFocus()
  const [skipped, setSkipped] = useState<string[]>([])
  const waiting = card.items.filter((i) => !skipped.includes(i.key))
  const item = card.items.find(running) ?? waiting[0] ?? card.items[0]
  const name = card.subject?.name ?? 'Autre'
  const launch = item && lead && (timer?.launch || (cold && !timer)) ? () => mission.launch(item) : undefined
  const skip = () => {
    if (!item) return
    setSkipped(waiting.length > 1 ? [...skipped, item.key] : [])
    // Ce qu'il laisse de côté : le chapitre, pas la matière, puisque la suite est dans la même.
    const left = chapter(item.chapterId ?? item.refId)?.title ?? card.subject?.name
    if (left) noteSignal({ kind: 'evite', text: left.slice(0, 300) })
  }
  const start = item && (running(item) && !timer?.launch ? 'Reprendre' : startLabel(item))
  const late = item?.mandatory && item.reason.startsWith('En retard')
  return (
    <section aria-label={lead ? 'En priorité' : name} className={`relative rounded-2xl px-4 pt-1 pb-3.5 ${lead ? 'paper' : 'bg-surface'}`}>
      <div className="flex items-center">
        <p className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-[15px] font-semibold">
          <Dot color={card.subject?.color ?? 'gris'} />
          <span className="min-w-0 break-words">{name}</span>
          {card.done > 0 && <span className="flex shrink-0 items-center gap-1 text-sm font-medium text-gain"><Check size={15} strokeWidth={3} aria-hidden />{card.done} fait{card.done > 1 ? 's' : ''}</span>}
        </p>
        {card.items.length > 1 && <button type="button" onClick={skip} className="relative z-1 min-h-11 shrink-0 px-2 text-sm font-medium text-muted active:opacity-80">Autre chose</button>}
        {item && <AskClaude icon thread={threadOf(item)} about={item.title} className="relative z-1 -mr-2.5" />}
      </div>
      {item ? (
        <>
          <button type="button" aria-label={`Détails : ${item.title}`} onClick={() => mission.open(item)} className="absolute inset-0 rounded-2xl" />
          <div className="flex items-center gap-2">
            {item.source === 'task' && <span className="relative z-1 -ml-2.5 shrink-0 self-start"><CheckCircle checked={false} label={`Terminer : ${item.title}`} onToggle={() => mission.complete(item)} /></span>}
            <div className="min-w-0 flex-1">
              <h2 className={`font-semibold tracking-[-0.01em] break-words ${item.title.length > 60 ? 'text-[16px] leading-snug' : 'text-[18px] leading-tight'}`}>{bindPunctuation(item.title)}</h2>
              {lead && item.detail && <p className="mt-0.5 text-[15px] leading-snug break-words">{item.detail}</p>}
              {/* Une seule ligne : le reste se lit dans les détails. */}
              <p className={`mt-0.5 flex gap-3 text-sm ${late ? 'font-medium text-danger' : 'text-muted'}`}><span className="shrink-0">{formatMinutes(item.minutes)}</span><span className="truncate">{item.reason}</span></p>
            </div>
            {(!lead || launch) && (
              <button type="button" aria-label={start} onClick={() => mission.start(item)} className={`relative z-1 -mr-1 grid size-12 shrink-0 place-items-center rounded-full active:opacity-80 ${launch ? 'bg-sunken' : 'fill'}`}>
                <Play size={20} fill="currentColor" aria-hidden className="translate-x-px" />
              </button>
            )}
          </div>
          {launch && (
            <Button variant="primary" className={`relative z-1 mt-3 ${bigButton}`} onClick={launch}>
              {timer?.launch ? 'Reprendre mes 5 minutes' : 'Je m’y mets : 5 minutes'}
              <Rocket size={19} aria-hidden />
            </Button>
          )}
          {lead && !launch && <Button variant="primary" className={`relative z-1 mt-3 ${bigButton}`} onClick={() => mission.start(item)}>{start}</Button>}
        </>
      ) : card.unplaced ? (
        <>
          <p className="text-[15px] leading-snug text-muted">Dis-moi où tu en es, et je prépare la suite.</p>
          <ButtonLink to={`/matiere/${card.subject!.id}`} className="mt-3 w-full">Dire où j’en suis</ButtonLink>
        </>
      ) : (
        <>
          <p className="text-[15px] leading-snug text-muted">Rien de prévu pour l’instant.</p>
          <ButtonLink to={`/exercices?matiere=${card.subject?.id ?? ''}`} className="mt-3 w-full">Choisir un exercice</ButtonLink>
        </>
      )}
    </section>
  )
}

/** Un minuteur tourne pour autre chose que ce qui est affiché. */
function RunningCard({ title }: { title: string }) {
  return (
    <section aria-label="En cours" className="paper rounded-2xl p-4">
      <p className="text-sm font-semibold text-accent">En cours</p>
      <h2 className="mt-0.5 text-[18px] leading-tight font-semibold break-words">{bindPunctuation(title)}</h2>
      <ButtonLink to="/focus" variant="primary" className="mt-3 w-full">Reprendre</ButtonLink>
    </section>
  )
}

/** Repos : la journée est finie, l'accueil ne pousse plus au travail. La nuit venue, Jarvis dort. */
function Resting({ plan, effort, jarvis: { accessories, prefs }, onContinue }: { plan: DayPlan; effort: Effort; jarvis: ReturnType<typeof useMascot>; onContinue?: () => void }) {
  const { ws, now } = useWorkspace()
  const tomorrow = useMemo(() => tomorrowOf(ws, now), [ws, now])
  const night = isLate(now)
  const finished = plan.today.length === 0
  const facts = [
    tomorrow.classes && `cours de ${tomorrow.classes.start} à ${tomorrow.classes.end}`,
    ...tomorrow.exams.map((d) => `${d.title}${d.time ? ` à ${d.time}` : ''}`),
  ].filter(Boolean)
  return (
    <section aria-label="Repos" className={`rise mb-6 text-center ${night ? 'pt-16' : 'pt-1'}`}>
      <Mascot mood={night ? 'fatigue' : effort.short ? 'determine' : 'fier'} posture={night ? 'sommeil' : 'debout'} size={night ? 250 : 168} accessories={accessories} animate={prefs.animations} className="mx-auto" />
      <h2 className="mt-5 text-[28px] leading-[1.15] font-semibold tracking-[-0.02em]">{night ? 'Bonne nuit.' : effort.short ? 'Le programme est vide. Pas ta journée.' : 'C’est tout pour aujourd’hui.'}</h2>
      <p className="mx-auto mt-2 max-w-sm text-[16px] leading-snug text-pretty text-muted">
        {effort.goal > 0 && !effort.held
          ? effort.done > 0 ? `${formatMinutes(effort.done)} notées sur ${formatMinutes(effort.goal)}. ${night ? 'Ce n’est pas assez, et tu le sais. Dors, et demain, commence plus tôt. ' : 'Reprends un exercice raté, ou avance le chapitre suivant. '}` : 'Rien n’est noté. Si tu as travaillé, note-le. Sinon, demain ne se passe pas comme ça. '
          : `${night && !finished ? 'Le reste attendra demain. ' : ''}${effort.held ? 'Objectif tenu. ' : ''}${plan.doneMinutes > 0 ? `${formatMinutes(plan.doneMinutes)} notées. ` : ''}`}
        {facts.length > 0 ? `Demain\u00a0: ${facts.join(', ')}.` : 'Rien d’imposé demain.'}
      </p>
      <Link to="/semaine" state={{ day: tomorrow.date }} className={`mt-5 inline-flex items-center justify-center gap-2 rounded-full fill px-4 font-semibold ${bigButton}`}>
        Voir mon planning de demain
      </Link>
      <div className="mt-2 flex gap-2">
        <ButtonLink to="/bilan" className="flex-auto px-3">Faire le bilan</ButtonLink>
        {onContinue && <Button className="flex-auto px-3" onClick={onContinue}>Continuer quand même</Button>}
      </div>
    </section>
  )
}

function SlotSentence({ prefix, slot, until }: { prefix: string; slot: Slot; until?: boolean }) {
  const { subject } = useWorkspace()
  const name = slot.title || [slotKindLabels[slot.kind], subject(slot.subjectId)?.name].filter(Boolean).join(' de ')
  return (
    <>
      {prefix} : <span className="font-medium text-ink">{slot.subjectId && !slot.title ? `${subject(slot.subjectId)?.name ?? ''} (${slotKindLabels[slot.kind]})` : name}</span>
      {until ? `, jusqu’à ${slot.end}` : ` à\u00a0${slot.start}`}
      {slot.location && `, ${slot.location}`}
    </>
  )
}
