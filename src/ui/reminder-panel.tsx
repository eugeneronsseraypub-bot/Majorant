/** Notification du soir : activation, heure, essai, et mise à jour du programme confié au relais. */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useFocus } from '../data/focus-store'
import { useMascotPrefs } from '../data/jarvis-store'
import { launchedOn, useLaunches } from '../data/launch-store'
import { useRelayLink } from '../data/relay-db'
import { useVoiceState } from '../data/voice-store'
import { defaultCoach, type CoachSettings } from '../domain/relay'
import { changeCoach, changeReminderTime, declineReminder, DEFAULT_TIME, disableReminder, enableReminder, eveningsReady, reminderSupport, syncReminder, testReminder } from '../relay/reminder-service'
import { RelayError } from '../relay/relay-service'
import { TimeField } from './components/fields'
import { Button, ButtonLink, Card, ConfirmButton, Notice } from './components/primitives'
import { useWorkspace } from './workspace'

const UPLOAD_DELAY_MS = 1500

/** Le programme change à chaque exercice fait, le ton avec le réglage d'humour : le relais reçoit la dernière version. */
export function useReminderSync() {
  const { ws, today } = useWorkspace()
  const active = Boolean(useRelayLink()?.reminder)
  const humor = useMascotPrefs().humor
  // Un départ mené au bout annule les relances du soir ; un minuteur en marche aussi.
  const launched = launchedOn(today, useLaunches())
  const working = useFocus() !== null
  const { voice } = useVoiceState()
  useEffect(() => {
    if (!active) return
    const sync = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) void syncReminder(ws).catch(() => undefined)
    }
    const timer = setTimeout(sync, UPLOAD_DELAY_MS)
    window.addEventListener('online', sync)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('online', sync)
    }
  }, [active, ws, today, humor, launched, working, voice])
}

export function ReminderPanel() {
  const { ws } = useWorkspace()
  const link = useRelayLink()
  const [time, setTime] = useState(DEFAULT_TIME)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'neutral' | 'danger'; text: string } | null>(null)
  if (link === undefined) return null
  const reminder = link?.reminder
  const support = reminderSupport()
  const empty = reminder !== undefined && eveningsReady(reminder) === 0
  const coach = reminder?.coach ?? defaultCoach
  const setCoach = (next: CoachSettings) => void run(() => changeCoach(ws, next), 'Messages de Jarvis modifiés.')

  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true)
    setMessage(null)
    try {
      await action()
      setMessage({ tone: 'neutral', text: success })
    } catch (cause) {
      setMessage({ tone: 'danger', text: cause instanceof RelayError ? cause.message : 'L’opération a échoué.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="space-y-3">
      <p className="text-[15px]">
        {empty ? `La notification est réglée à ${reminder.time}, mais ton programme est vide.` : reminder ? `Chaque soir à ${reminder.time}, ton programme arrive sur cet appareil.` : 'Reçois chaque soir ce que tu dois travailler, même si Majorant est fermé.'}
        <span className="block text-sm text-muted">
          {empty ? 'Aucune notification n’arrivera tant que Majorant ne sait pas quoi te faire travailler.' : reminder ? 'Rien n’est envoyé les soirs où tout est fait. Ouvre Majorant au moins une fois par semaine pour garder un programme à jour.' : 'Les titres de ton programme des sept prochains soirs sont confiés à ton relais.'}
        </span>
      </p>
      {empty && <ButtonLink to="/analyse" variant="primary" className="w-full">Faire analyser un cours</ButtonLink>}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {!link ? (
        <Notice>Connecte d’abord ton relais, dans la rubrique Assistant IA.</Notice>
      ) : support === 'installer' ? (
        <Notice>Sur iPhone, les notifications n’existent que dans l’application installée. Dans Safari : Partager, puis Sur l’écran d’accueil. Ouvre ensuite Majorant depuis son icône.</Notice>
      ) : support === 'non' ? (
        <Notice>Cet appareil n’accepte pas les notifications.</Notice>
      ) : reminder ? (
        <>
          <TimeField label="Heure" value={reminder.time} onChange={(value) => value && value !== reminder.time && void run(() => changeReminderTime(ws, value), 'Heure modifiée.')} />
          <fieldset className="space-y-3 rounded-xl bg-sunken p-3">
            <legend className="sr-only">Messages de Jarvis</legend>
            <p className="text-[15px] font-semibold">Messages de Jarvis</p>
            <TimeField label="Ta journée, le matin" value={coach.morning} onChange={(morning) => morning !== coach.morning && setCoach({ ...coach, morning })} />
            <label className="flex min-h-11 items-center gap-3 text-[15px]">
              <input type="checkbox" className="size-5 shrink-0 accent-accent" checked={coach.visits !== false} onChange={() => setCoach({ ...coach, visits: coach.visits === false })} />
              <span>Des nouvelles dans la journée<span className="block text-sm text-muted">Après les cours, ou à 10:30 et 15:00 les jours sans cours</span></span>
            </label>
            <label className="flex min-h-11 items-center gap-3 text-[15px]">
              <input type="checkbox" className="size-5 shrink-0 accent-accent" checked={coach.nudge} onChange={() => setCoach({ ...coach, nudge: !coach.nudge })} />
              Relance si rien n’est commencé
            </label>
            {coach.nudge && (
              <label className="flex min-h-11 items-center gap-3 text-[15px]">
                <input type="checkbox" className="size-5 shrink-0 accent-accent" checked={coach.strong !== false} onChange={() => setCoach({ ...coach, strong: coach.strong === false })} />
                <span>À fond : trois relances<span className="block text-sm text-muted">10, 25 et 45 min après le début de séance, au lieu d’une à 30 min</span></span>
              </label>
            )}
            <TimeField label="Bilan du jour" value={coach.review} onChange={(review) => review !== coach.review && setCoach({ ...coach, review })} />
            <p className="text-sm text-muted">Efface une heure pour couper ce message. Jarvis ne sait que ce qui est noté dans Majorant, et seulement si l’application a été ouverte depuis.</p>
          </fieldset>
          <Button className="w-full" disabled={busy} onClick={() => void run(testReminder, 'Envoyée. Elle doit s’afficher dans quelques secondes.')}>{busy ? 'Un instant…' : 'Envoyer un essai maintenant'}</Button>
          <ConfirmButton className="w-full" label="Désactiver" confirmLabel="Confirmer ?" onConfirm={() => void run(disableReminder, 'Notification désactivée.')} />
        </>
      ) : (
        <>
          <TimeField label="Heure" value={time} onChange={(value) => setTime(value ?? DEFAULT_TIME)} />
          <Button variant="primary" className="w-full" disabled={busy} onClick={() => void run(() => enableReminder(ws, time), 'Activée. Envoie un essai pour vérifier.')}>{busy ? 'Un instant…' : 'Activer la notification du soir'}</Button>
        </>
      )}
    </Card>
  )
}

/** Proposition unique sur l'accueil, tant que l'étudiant n'a pas choisi. */
export function ReminderInvite() {
  const link = useRelayLink()
  if (!link || link.reminder || link.reminderDeclined || reminderSupport() !== 'oui') return null
  return (
    <Notice>
      <p>Recevoir ton programme chaque soir par notification ?</p>
      <div className="-mb-1 flex gap-6">
        <Link to="/reglages" className="inline-flex min-h-11 items-center font-semibold text-accent">Choisir l’heure</Link>
        <button type="button" className="min-h-11 font-semibold text-muted" onClick={() => void declineReminder()}>Non merci</button>
      </div>
    </Notice>
  )
}
