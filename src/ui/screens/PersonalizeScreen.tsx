/** Personnalisation : le caractère de Jarvis et l'apparence, avec un aperçu immédiat. */
import { savePrefs, useMascotPrefs } from '../../data/jarvis-store'
import { saveTheme, useTheme } from '../appearance'
import { Mascot } from '../components/Mascot'
import { Page, Section, Segmented } from '../components/primitives'
import { Scene } from '../components/Scene'
import { Speech } from '../components/Speech'
import { MascotSettings, useMascot } from '../jarvis'

const looks = [{ value: 'robot', label: 'Robot' }, { value: 'pi', label: 'Pi' }] as const

export function PersonalizeScreen() {
  const theme = useTheme()
  const prefs = useMascotPrefs()
  const { reaction, accessories } = useMascot('jarvis')
  return (
    <Page back={{ to: '/reglages', label: 'Réglages' }} scene={<Scene kind="nuit" />} title="Personnalisation">
      <section aria-label="Aperçu" className="mb-6">
        <Mascot mood={reaction.mood} size={158} big={reaction.big} accessories={accessories} animate={prefs.animations} className="mx-auto -mt-3" />
        <Speech from="top" className="mx-auto mt-4 max-w-sm text-center"><p aria-live="polite">{reaction.line ?? 'Jarvis se tait : seul son visage réagit.'}</p></Speech>
      </section>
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
        <p className="mt-2 px-1 text-sm text-muted">Auto suit le réglage clair ou sombre de ton appareil.</p>
      </Section>
    </Page>
  )
}
