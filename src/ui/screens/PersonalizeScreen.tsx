/** Personnalisation : ce que Jarvis sait de l'étudiant, son caractère et l'apparence, avec un aperçu immédiat. */
import { useLocation } from 'react-router-dom'
import { savePrefs, useMascotPrefs } from '../../data/jarvis-store'
import { useChat, useRelayLink } from '../../data/relay-db'
import { clearChat } from '../../relay/chat-service'
import { JARVIS } from '../../relay/threads'
import { saveTheme, useTheme } from '../appearance'
import { ComposerNote } from '../chat-composer'
import { Mascot } from '../components/Mascot'
import { ConfirmButton, Page, Section, Segmented } from '../components/primitives'
import { Scene } from '../components/Scene'
import { Speech } from '../components/Speech'
import { MascotSettings, MemoryList, useMascot } from '../jarvis'
import { PortraitSection } from '../jarvis-portrait'
import { AboutList, QuestionCard } from '../jarvis-word'

const looks = [{ value: 'robot', label: 'Robot' }, { value: 'pi', label: 'Pi' }] as const

export function PersonalizeScreen() {
  const theme = useTheme()
  const prefs = useMascotPrefs()
  const { reaction, accessories } = useMascot('jarvis')
  const connected = Boolean(useRelayLink())
  const talked = (useChat(JARVIS)?.length ?? 0) > 0
  const fromChat = (useLocation().state as { from?: string } | null)?.from === '/jarvis'
  return (
    <Page back={fromChat ? { to: '/jarvis', label: 'Jarvis' } : { to: '/reglages', label: 'Réglages' }} scene={<Scene kind="nuit" />} title="Personnalisation">
      <section aria-label="Aperçu" className="mb-6">
        <Mascot mood={reaction.mood} size={158} big={reaction.big} accessories={accessories} animate={prefs.animations} className="mx-auto -mt-3" />
        <Speech from="top" className="mx-auto mt-4 max-w-sm text-center"><p aria-live="polite">{reaction.line ?? 'Jarvis se tait : seul son visage réagit.'}</p></Speech>
      </section>
      <Section title="Ce qu’il sait de toi">
        <QuestionCard onDemand />
        <PortraitSection />
        <AboutList />
        {connected && <MemoryList />}
        {connected && <ComposerNote />}
        {talked && <ConfirmButton quiet className="mt-1" label="Effacer la conversation" confirmLabel="Effacer de cet appareil ?" onConfirm={() => void clearChat(JARVIS)} />}
      </Section>
      <Section title="Son caractère">
        <MascotSettings />
      </Section>
      <Section title="Son allure">
        <div role="group" aria-label="Allure de Jarvis" className="grid grid-cols-2 gap-2.5">
          {looks.map(({ value, label }) => (
            <button key={value} type="button" aria-label={label} aria-pressed={prefs.look === value} onClick={() => savePrefs({ ...prefs, look: value })} className={`flex flex-col items-center gap-2 rounded-2xl bg-surface p-4 font-medium ${prefs.look === value ? 'ring-2 ring-accent' : ''}`}>
              <Mascot look={value} mood="content" size={92} animate={false} />
              {label}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Thème">
        <Segmented label="Thème" value={theme} onChange={saveTheme} options={[{ value: 'sombre', label: 'Sombre' }, { value: 'clair', label: 'Clair' }, { value: 'auto', label: 'Auto' }]} />
      </Section>
    </Page>
  )
}
