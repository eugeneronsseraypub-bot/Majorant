/** Widgets de l'iPhone : préparation du script, étapes d'installation, coupure de l'accès. */
import { useEffect, useState, type ReactNode } from 'react'
import { useRelayLink } from '../data/relay-db'
import { RelayError } from '../relay/relay-service'
import { createWidgetScript, stopWidgets, widgetAccess, widgetsOutdated, type WidgetAccess } from '../relay/widget-service'
import { Button, Card, ConfirmButton, Notice } from './components/primitives'

const SCRIPTABLE = 'https://apps.apple.com/fr/app/scriptable/id1405459188'
const moment = (iso: string) => new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })

export function WidgetPanel() {
  const link = useRelayLink()
  const deviceId = link?.deviceId
  const [access, setAccess] = useState<WidgetAccess | null>(null)
  const [script, setScript] = useState<string | null>(null)
  const [byHand, setByHand] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'neutral' | 'danger'; text: string } | null>(null)

  useEffect(() => {
    if (!deviceId) return
    let shown = true
    // Hors ligne : l'état reste inconnu, le reste du panneau sert quand même.
    const refresh = () => void widgetAccess().then((value) => shown && setAccess(value)).catch(() => undefined)
    const back = () => document.visibilityState === 'visible' && refresh()
    refresh()
    document.addEventListener('visibilitychange', back)
    return () => {
      shown = false
      document.removeEventListener('visibilitychange', back)
    }
  }, [deviceId])

  if (link === undefined) return null
  if (!link) return <Card><Notice>Les widgets passent par ton relais : connecte-le d’abord, dans la rubrique Assistant IA.</Notice></Card>

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setMessage(null)
    try {
      await action()
    } catch (cause) {
      setMessage({ tone: 'danger', text: cause instanceof RelayError ? cause.message : 'L’opération a échoué.' })
    } finally {
      setBusy(false)
    }
  }
  const prepare = () =>
    run(async () => {
      setScript(await createWidgetScript())
      setAccess({ createdAt: new Date().toISOString(), readAt: null })
    })
  // Copie séparée de la préparation : l'iPhone n'autorise le presse-papiers que juste après un appui.
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(script!)
      setMessage({ tone: 'neutral', text: 'Script copié. Colle-le dans Scriptable, étape 3.' })
    } catch {
      setByHand(true)
    }
  }
  const stop = () =>
    run(async () => {
      await stopWidgets()
      setAccess(null)
      setScript(null)
      setMessage({ tone: 'neutral', text: 'Accès coupé. Tu peux supprimer les widgets et le script.' })
    })

  return (
    <Card className="space-y-4">
      <p className="text-[15px]">
        Bonjour, mission du jour, progression, échéances, mot de Jarvis : huit widgets, sur ton écran d’accueil ou verrouillé.
        <span className="block text-sm text-muted">
          {access ? (access.readAt ? `Dernière lecture par un widget : ${moment(access.readAt)}.` : 'Script préparé, mais aucun widget ne l’a encore utilisé.') : 'Ils passent par Scriptable, une app gratuite de l’App Store.'}
        </span>
      </p>
      {!/iPhone|iPad/.test(navigator.userAgent) && <Notice>Fais-le depuis ton iPhone : les widgets montrent les données de l’appareil qui prépare le script.</Notice>}
      {access && !script && widgetsOutdated(access) && <Notice>Cinq nouveaux widgets sont arrivés. Refais le script (étape 2), puis colle-le à la place de l’ancien dans Scriptable.</Notice>}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}

      <ol className="space-y-4">
        <Step number={1} title="Installe Scriptable">
          <a href={SCRIPTABLE} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-semibold text-accent">Ouvrir l’App Store</a>
        </Step>
        <Step number={2} title="Copie ton script">
          <div className="mt-2">
            {script ? (
              <Button variant="primary" className="w-full" onClick={() => void copy()}>Copier le script</Button>
            ) : access ? (
              <ConfirmButton className="w-full" label="Refaire le script" confirmLabel="L’ancien ne marchera plus. Continuer ?" onConfirm={() => void prepare()} />
            ) : (
              <Button variant="primary" className="w-full" disabled={busy} onClick={() => void prepare()}>{busy ? 'Un instant…' : 'Préparer le script'}</Button>
            )}
            {byHand && script && (
              <label className="mt-3 block text-sm text-muted">
                La copie est bloquée ici. Appuie dans le cadre, puis Tout sélectionner et Copier.
                <textarea readOnly className="input mt-1 h-28 font-mono" value={script} onFocus={(event) => event.target.select()} />
              </label>
            )}
          </div>
        </Step>
        <Step number={3} title="Colle-le dans Scriptable">
          Appuie sur +, colle, puis renomme le script « Majorant ». S’il existe déjà, ouvre-le, efface tout et colle le nouveau : tes widgets suivront. Le bouton ▶ montre chaque widget : c’est ton essai.
        </Step>
        <Step number={4} title="Pose le widget">
          Appui long sur l’écran d’accueil, Modifier, Ajouter un widget, Scriptable, puis choisis la taille.
        </Step>
        <Step number={5} title="Choisis son contenu">
          Appui long sur le widget, Modifier le widget. Script : Majorant. Parameter : l’un de ces mots. Taille moyenne pour bonjour, mission et citation ; petite pour progression et echeance.
          <span className="mt-2 flex flex-wrap gap-2">
            {['bonjour', 'mission', 'progression', 'echeance', 'citation', 'epreuves', 'regularite', 'maitrise'].map((word) => (
              <code key={word} className="rounded-lg bg-sunken px-2.5 py-1 text-ink">{word}</code>
            ))}
          </span>
        </Step>
      </ol>

      <p className="text-sm text-muted">
        Le script lit ta mission et ton temps de travail du jour, les phrases de Jarvis, tes échéances, tes jours notés, les chiffres de ta semaine, la maîtrise de tes chapitres et ton nombre d’erreurs. Il ne peut rien modifier. Ne le partage pas. Les widgets reprennent ce que Majorant savait à sa dernière ouverture, et prévoient deux jours d’avance. Toucher un widget ouvre Scriptable : iOS ne permet pas d’ouvrir Majorant de là.
      </p>
      {access && <ConfirmButton className="w-full" label="Couper l’accès des widgets" confirmLabel="Confirmer ?" onConfirm={() => void stop()} />}
    </Card>
  )
}

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-sunken text-sm font-semibold">{number}</span>
      <div className="min-w-0 flex-1 text-[15px] text-muted">
        <p className="font-semibold text-ink">{title}</p>
        {children}
      </div>
    </li>
  )
}
