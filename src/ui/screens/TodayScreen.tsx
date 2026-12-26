/** Accueil : une seule réponse à « que dois-je faire maintenant ? », puis le repos quand la journée est finie. */
import { ChevronRight, Play, Rocket, Settings, Target } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { daysWithoutBackup } from '../../backup/reminder'
import { addPcsiSubjects, chooseSubject } from '../../data/commands'
import { loadDemo } from '../../data/demo'
import { useFocus } from '../../data/focus-store'
import { launchedOn, useLaunches } from '../../data/launch-store'
import { noteSignal } from '../../data/signals'
import { useVoiceState } from '../../data/voice-store'
import { useRelayLink } from '../../data/relay-db'
import { bindPunctuation, daysBetween, formatLongDate, formatMinutes, isLate, minutesOfDay } from '../../domain/dates'
import { slotKindLabels } from '../../domain/labels'
import type { Slot } from '../../domain/schema'
import { aboutOf, classesOn } from '../../pedagogy/acquaintance'
import { masteryHistory } from '../../pedagogy/history'
import { doneToday, subjectChoices } from '../../planning/day-list'
import { tomorrowOf } from '../../planning/day-review'
import { effortOn, type Effort } from '../../planning/drive'
import { buildDayPlan, focusOf, type DayPlan, type WorkItem } from '../../planning/engine'
import { isUnplaced, pathwayOf } from '../../planning/pathway'
import { currentAndNext } from '../../planning/timetable'
import { dailyWord, type DailyWord } from '../../planning/welcome'
import { Mascot } from '../components/Mascot'
import { AddButton, bigButton, Button, ButtonLink, Empty, FoldedSection, Gauge, Meta, Notice, Page, Section } from '../components/primitives'
import { Sparkline } from '../components/progress-charts'
import { Scene } from '../components/Scene'
import { Speech } from '../components/Speech'
import { DoneSection, SubjectChips } from '../day-list'
import { useMascot } from '../jarvis'
import { DailyPoint, QuestionCard } from '../jarvis-word'
import { ChatLink, startLabel, useMission, WorkList } from '../mission'
import { RelayNotice } from '../relay-panels'
import { ReminderInvite } from '../reminder-panel'
import { useWorkspace } from '../workspace'

const SHOWN_NEXT = 3

export function TodayScreen() {
  const { ws, now, today } = useWorkspace()
  const connected = Boolean(useRelayLink())
  const running = useFocus()
  const mission = useMission()
  const jarvis = useMascot('accueil')
  const unsavedDays = daysWithoutBackup(ws, today)
  /** « Autre chose » : la suite du programme, sans rien changer au programme lui-même. */
  const [skipped, setSkipped] = useState<string[]>([])
  const [awake, setAwake] = useState(false)

  const plan = useMemo(() => buildDayPlan(ws, now), [ws, now])
  const isEmpty = ws.subjects.length === 0 && ws.tasks.length === 0 && ws.deadlines.length === 0
  /** Matières dont les chapitres sont prêts, mais dont Jarvis ignore le point de départ. */
  const unplaced = useMemo(() => ws.subjects.filter((s) => isUnplaced(pathwayOf(ws, s, today), ws)), [ws, today])
  const queue = [...plan.today, ...plan.later]
  const waiting = queue.filter((i) => !skipped.includes(i.key))
  const first = waiting[0] ?? queue[0]
  const next = plan.today.filter((i) => i !== first)
  /** Un exercice choisi, par l'étudiant ou par Jarvis, n'est jamais caché dans la partie repliée. */
  const shown = next.filter((i, rank) => rank < SHOWN_NEXT || i.picked)
  const hidden = next.filter((i) => !shown.includes(i))
  const later = plan.later.filter((i) => i !== first)
  const choices = useMemo(() => subjectChoices(ws, plan, today), [ws, plan, today])
  const overloaded = plan.plannedMinutes > plan.capacityMinutes
  const { current, next: coming } = currentAndNext(classesOn(ws, today), minutesOfDay(now))
  const done = useMemo(() => doneToday(ws, today), [ws, today])
  // Tant que rien n'est commencé, le premier bouton lance cinq minutes : c'est le pas le plus dur.
  const launched = launchedOn(today, useLaunches())
  const cold = !launched && plan.doneMinutes === 0
  const { voice } = useVoiceState()
  const word = useMemo(() => dailyWord(ws, now, first, launched, jarvis.prefs.humor, voice, jarvis.prefs.demand), [ws, now, first, launched, jarvis.prefs.humor, jarvis.prefs.demand, voice])
  const effort = useMemo(() => effortOn(ws, today, jarvis.prefs.demand), [ws, today, jarvis.prefs.demand])
  const talks = jarvis.prefs.frequency === 'souvent' && !(current && jarvis.prefs.discreetInClass)
  const resting = !isEmpty && !awake && !running && (isLate(now) || (plan.today.length === 0 && plan.doneMinutes > 0 && !(effort.short && first)))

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
      {/* Premier contact : Jarvis se présente avant de faire le point. */}
      {!resting && !isEmpty && (aboutOf(ws).name === '' && aboutOf(ws).skipped.length === 0 ? <QuestionCard /> : <DailyPoint word={word} />)}
      <div className="mb-4 space-y-3 empty:hidden">
        <RelayNotice />
      </div>

      {!isEmpty && !resting && choices.length > 1 && (
        <div className="mb-3">
          <SubjectChips label="Matière à travailler maintenant" subjects={choices} value={focusOf(ws, today)} onChange={(id) => { setSkipped([]); void chooseSubject(id, today) }} />
        </div>
      )}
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
        <MissionHero
          key={first.key}
          item={first}
          label={first === plan.today[0] ? 'En priorité' : plan.today.length === 0 && first === plan.later[0] ? (effort.short ? 'Pour aller au bout' : 'Si tu veux avancer') : 'Une autre mission'}
          onOpen={() => mission.open(first)}
          onStart={() => mission.start(first)}
          onLaunch={running?.launch || (cold && !running) ? () => mission.launch(first) : undefined}
          onComplete={first.source === 'task' ? () => mission.complete(first) : undefined}
          onSkip={queue.length > 1 ? () => {
            setSkipped(waiting.length > 1 ? [...skipped, first.key] : [])
            const subject = ws.subjects.find((s) => s.id === first.subjectId)
            if (subject) noteSignal({ kind: 'evite', text: subject.name.slice(0, 300) })
          } : undefined}
          connected={connected}
        />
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
      ) : (
        <div className="mb-4">
          {ws.skills.length > 0 && ws.chapters.every((c) => c.status === 'a_venir') ? (
            <Empty title="Où en es-tu ?" action={<><ButtonLink to={unplaced[0] ? `/matiere/${unplaced[0].id}` : '/matieres'} variant="primary">Dire où j’en suis</ButtonLink><Button onClick={mission.addTask}>Ajouter une tâche</Button></>}>
              Tes chapitres sont tous « à venir ». Dis ce que tu connais déjà et je prépare la suite.
            </Empty>
          ) : (
            <Empty title="Rien à faire pour l’instant" action={<Button variant="primary" onClick={mission.addTask}>Ajouter une tâche</Button>}>
              Aucune tâche, révision ou échéance proche.
            </Empty>
          )}
        </div>
      )}

      {!resting && (first || ws.exercises.length > 0) && !isEmpty && (
        <Section title="Ma liste" aside={plan.today.length > 0 && `${plan.today.length} à faire, ${formatMinutes(plan.plannedMinutes)}`}>
          {shown.length > 0 && <WorkList items={shown} connected={connected} onOpen={mission.open} onComplete={mission.complete} />}
          {ws.exercises.length > 0 && <ButtonLink to="/exercices" className="mt-2 w-full">Choisir un exercice</ButtonLink>}
          <div className="mt-2 -mb-4 empty:hidden">
            {hidden.length > 0 && (
              <FoldedSection title={`Encore ${hidden.length} aujourd’hui`}>
                <WorkList items={hidden} connected={connected} onOpen={mission.open} onComplete={mission.complete} />
              </FoldedSection>
            )}
            {later.length > 0 && (
              <FoldedSection title={`Peut attendre (${later.length})`}>
                <WorkList items={later} connected={connected} onOpen={mission.open} onComplete={mission.complete} />
              </FoldedSection>
            )}
          </div>
        </Section>
      )}
      <DoneSection done={done} onOpen={mission.openExercise} />

      {!isEmpty && !resting && (aboutOf(ws).name !== '' || aboutOf(ws).skipped.length > 0) && <QuestionCard />}
      {!isEmpty && !resting && <ProgressCard />}
      {!isEmpty && <Glance plan={plan} effort={effort} overloaded={overloaded} resting={resting} untimed={plan.doneMinutes === 0 ? done.exercises.length : 0} />}
      <div className="mb-7 empty:hidden"><ReminderInvite /></div>
      {!resting && first && unplaced.length > 0 && (
        <div className="mb-7">
          <Notice>
            <Link to={`/matiere/${unplaced[0]!.id}`} className="flex min-h-6 items-center justify-between gap-3">
              <span className="min-w-0 break-words">{bindPunctuation(`${unplaced[0]!.name} : dis-moi où tu en es, sinon je n’y propose rien.`)}</span><span className="shrink-0 px-2 font-semibold text-accent">Régler</span>
            </Link>
          </Notice>
        </div>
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
        <Mascot mood={stern ?? reaction.mood} posture={reaction.big || reaction.situation === 'matin' ? 'debout' : 'lecture'} size={146} big={reaction.big} greeting={reaction.situation === 'matin'} accessories={accessories} animate={prefs.animations} />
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

/** La mission du jour : une carte claire à lire, un bouton pour la lancer. */
function MissionHero({ item, label, connected, onOpen, onStart, onLaunch, onComplete, onSkip }: {
  item: WorkItem
  label: string
  connected: boolean
  onOpen: () => void
  onStart: () => void
  onLaunch?: () => void
  onComplete?: () => void
  onSkip?: () => void
}) {
  const { subject } = useWorkspace()
  const timer = useFocus()
  const running = timer?.key === `task:${item.refId}` && !timer.launch
  const late = item.mandatory && item.reason.startsWith('En retard')
  return (
    <section aria-label={label} className="rise mb-5">
      <div className="paper relative flex items-start gap-3.5 rounded-2xl p-4">
        <span aria-hidden className="fill mt-0.5 grid size-11 shrink-0 place-items-center rounded-xl"><Target size={24} /></span>
        <div className="min-w-0 flex-1">
          <p className={`text-sm font-semibold ${late ? 'text-danger' : 'text-accent'}`}>{item.reason}</p>
          <h2 className={`mt-0.5 font-semibold tracking-[-0.015em] break-words ${item.title.length > 60 ? 'text-[18px] leading-snug' : 'text-[21px] leading-[1.2]'}`}>{bindPunctuation(item.title)}</h2>
          {item.detail && <p className="mt-1 text-[15px] leading-snug break-words">{item.detail}</p>}
          <Meta subject={subject(item.subjectId)} items={[formatMinutes(item.minutes), label !== 'En priorité' && label]} />
          <p className="mt-1.5 text-[15px] leading-snug text-muted">{item.method}</p>
        </div>
        <ChevronRight size={22} aria-hidden className="mt-3 -mr-1 shrink-0 text-muted" />
        <button type="button" aria-label={`Détails : ${item.title}`} onClick={onOpen} className="absolute inset-0 rounded-2xl" />
      </div>
      {onLaunch && (
        <Button variant="primary" className={`mt-3 ${bigButton}`} onClick={onLaunch}>
          {timer?.launch ? 'Reprendre mes 5 minutes' : 'Je m’y mets : 5 minutes'}
          <Rocket size={19} aria-hidden />
        </Button>
      )}
      <Button variant={onLaunch ? 'secondary' : 'primary'} className={onLaunch ? 'mt-2 w-full' : `mt-3 ${bigButton}`} onClick={onStart}>
        {running ? 'Reprendre' : startLabel(item)}
        {!onLaunch && <Play size={17} fill="currentColor" aria-hidden />}
      </Button>
      <div className="mt-2 flex gap-2">
        {onComplete && <Button className="flex-1" onClick={onComplete}>C’est fait</Button>}
        {onSkip && <Button className="flex-1" onClick={onSkip}>Autre chose</Button>}
        {connected && <ChatLink item={item} className="rounded-full bg-sunken" />}
      </div>
    </section>
  )
}

const signed = (delta: number) => `${delta > 0 ? '+' : '−'}${Math.abs(delta)} point${Math.abs(delta) > 1 ? 's' : ''}`

/** Maîtrise prouvée par les essais, et ce qu'elle a gagné en une semaine. */
function ProgressCard() {
  const { ws, today } = useWorkspace()
  const { points, value, delta } = useMemo(() => masteryHistory(ws, today, 'semaine'), [ws, today])
  const change = delta === null ? 0 : Math.round(delta * 100)
  const percent = value === null ? null : Math.round(value * 100)
  return (
    <Link to="/progression" className="mb-2.5 block rounded-2xl bg-surface p-4">
      <span className="flex items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-[15px] font-medium">Ma progression</span>
          <span className="mt-1 flex flex-wrap items-baseline gap-x-2.5">
            <span className="text-[28px] leading-none font-semibold tracking-[-0.02em] tabular-nums">{percent === null ? '–' : `${percent} %`}</span>
            <span className={`text-sm ${change > 0 ? 'font-semibold text-gain' : 'text-muted'}`}>
              {percent === null ? 'Commence par un premier essai' : change === 0 ? 'de maîtrise' : `${signed(change)} en 7 jours`}
            </span>
          </span>
        </span>
        <Sparkline points={points} className="w-28 shrink-0" />
      </span>
      {percent !== null && <span className="mt-3 block"><Gauge done={percent} goal={100} label={`Maîtrise : ${percent} %`} /></span>}
    </Link>
  )
}

/** Deux repères seulement : la prochaine épreuve et la journée. */
function Glance({ plan, effort, overloaded, resting, untimed }: { plan: DayPlan; effort: Effort; overloaded: boolean; resting: boolean; /** Exercices faits aujourd'hui sans aucune durée notée. */ untimed: number }) {
  const { ws, today } = useWorkspace()
  const [exam, following] = ws.deadlines.filter((d) => d.date >= today)
  const days = exam ? daysBetween(today, exam.date) : 0
  // Exigeant, il compte jusqu'à l'objectif ; sinon, jusqu'au bout du programme.
  const total = Math.max(effort.goal, plan.doneMinutes + plan.plannedMinutes)
  const tile = 'flex min-h-28 flex-col justify-between rounded-2xl bg-surface p-4'
  return (
    <div className="mb-7">
      <div className="grid grid-cols-2 gap-2.5">
        <Link to="/travail/echeances" className={tile}>
          {exam ? (
            <>
              <span className={`text-[24px] leading-none font-semibold tracking-[-0.02em] tabular-nums ${days <= 2 ? 'text-danger' : ''}`}>{days === 0 ? 'Aujourd’hui' : `J−${days}`}</span>
              <span className="mt-3">
                <span className="block text-[15px] leading-snug font-medium break-words">{exam.title}</span>
                <span className="text-sm text-muted">{following ? `puis ${following.title}` : formatLongDate(exam.date)}</span>
              </span>
            </>
          ) : (
            <>
              <span className="text-[15px] font-medium">Aucune échéance</span>
              <span className="text-sm text-muted">Ajoute tes DS et tes khôlles</span>
            </>
          )}
        </Link>
        <Link to="/bilan" className={tile}>
          <span>
            <span className="block text-[24px] leading-none font-semibold tracking-[-0.02em] tabular-nums">{plan.doneMinutes > 0 ? formatMinutes(plan.doneMinutes) : untimed || 'Rien'}</span>
            <span className="mt-1 block text-sm text-muted">{plan.doneMinutes > 0 ? 'notées aujourd’hui' : untimed > 0 ? `exercice${untimed > 1 ? 's faits' : ' fait'}, sans durée notée` : 'de noté aujourd’hui'}</span>
          </span>
          <span className="mt-3 block">
            {total > 0 && <Gauge done={plan.doneMinutes} goal={total} label="Avancement de la journée" />}
            <span className="mt-1.5 block text-sm text-muted">{effort.held ? 'Objectif tenu' : effort.goal > 0 && !resting ? `Objectif : ${formatMinutes(effort.goal)}` : plan.plannedMinutes > 0 && !resting ? `Reste ${formatMinutes(plan.plannedMinutes)}` : 'Voir le bilan'}</span>
          </span>
        </Link>
      </div>
      {overloaded && !resting && (
        <p className="mt-2.5 px-1 text-[15px] text-danger">
          {plan.capacityMinutes > 0 ? `Journée surchargée : ${formatMinutes(plan.capacityMinutes)} disponibles.` : 'Au-delà du temps prévu aujourd’hui.'}
        </p>
      )}
    </div>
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
