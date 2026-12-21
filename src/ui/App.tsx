import { FileText, House, Layers, ListTodo, MessageCircle, Settings, type LucideIcon } from 'lucide-react'
import { MascotIcon } from './components/Mascot'
import { useEffect } from 'react'
import { HashRouter, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { clearDemo } from '../data/demo'
import { useRelayLink } from '../data/relay-db'
import { processLibrary } from '../documents/extraction-service'
import { AnalysisScreen } from './screens/AnalysisScreen'
import { AssistantScreen, JarvisScreen } from './screens/AssistantScreen'
import { ChapterScreen } from './screens/ChapterScreen'
import { DocumentsScreen, DocumentViewer } from './screens/DocumentScreens'
import { ErrorsScreen } from './screens/ErrorsScreen'
import { ProposalScreen } from './screens/ProposalScreen'
import { RecallScreen } from './screens/RecallScreen'
import { SessionScreen } from './screens/SessionScreen'
import { SettingsScreen } from './screens/SettingsScreen'
import { SkillsScreen, SubjectScreen, SubjectsScreen } from './screens/SubjectScreens'
import { TodayScreen } from './screens/TodayScreen'
import { WeekScreen } from './screens/WeekScreen'
import { DeadlinesScreen, TasksScreen } from './screens/WorkScreens'
import { useRelaySync } from './relay-panels'
import { useDossierSync } from './jarvis'
import { useReminderSync } from './reminder-panel'
import { useWorkspace, WorkspaceProvider } from './workspace'

interface Tab {
  to: string
  label: string
  icon: LucideIcon | typeof MascotIcon
  /** Autres préfixes d'URL rattachés à cet onglet. */
  also?: string
}

const tabs: Tab[] = [
  { to: '/', label: 'Aujourd’hui', icon: House },
  { to: '/travail', label: 'Travail', icon: ListTodo, also: '/semaine' },
  { to: '/jarvis', label: 'Jarvis', icon: MascotIcon },
  { to: '/matieres', label: 'Matières', icon: Layers, also: '/matiere/ /chapitre/ /seance/' },
  { to: '/documents', label: 'Documents', icon: FileText, also: '/document/' },
]

// HashRouter : aucune règle de réécriture à configurer chez l'hébergeur.
export function App() {
  return (
    <HashRouter>
      <WorkspaceProvider>
        <Shell />
      </WorkspaceProvider>
    </HashRouter>
  )
}

function Shell() {
  const { pathname } = useLocation()
  useEffect(() => {
    // Accolades nécessaires : scrollTo renvoie une promesse dans les navigateurs récents.
    void window.scrollTo(0, 0)
  }, [pathname])
  useRelaySync()
  useReminderSync()
  useDossierSync()
  // Lecture des PDF en arrière-plan : au démarrage, puis à chaque document ajouté.
  const { ws } = useWorkspace()
  const library = ws.documents.map((d) => d.id).sort().join()
  useEffect(() => {
    if (library) void processLibrary().catch(() => undefined)
  }, [library])
  return (
    <div className="min-h-dvh md:pl-56">
      <Navigation />
      <DemoBanner />
      <Routes>
        <Route path="/" element={<TodayScreen />} />
        <Route path="/travail" element={<TasksScreen />} />
        <Route path="/travail/echeances" element={<DeadlinesScreen />} />
        <Route path="/semaine" element={<WeekScreen />} />
        <Route path="/matieres" element={<SubjectsScreen />} />
        <Route path="/matieres/competences" element={<SkillsScreen />} />
        <Route path="/matieres/erreurs" element={<ErrorsScreen />} />
        <Route path="/matiere/:id" element={<SubjectScreen />} />
        <Route path="/chapitre/:id" element={<ChapterScreen />} />
        <Route path="/seance/:id" element={<SessionScreen />} />
        <Route path="/recitation" element={<RecallScreen />} />
        <Route path="/documents" element={<DocumentsScreen />} />
        <Route path="/document/:id" element={<DocumentViewer />} />
        <Route path="/jarvis" element={<JarvisScreen />} />
        <Route path="/assistant" element={<AssistantScreen />} />
        <Route path="/assistant/:thread" element={<AssistantScreen />} />
        <Route path="/analyse" element={<AnalysisScreen />} />
        <Route path="/proposition/:id" element={<ProposalScreen />} />
        <Route path="/reglages" element={<SettingsScreen />} />
        <Route path="*" element={<TodayScreen />} />
      </Routes>
    </div>
  )
}

function Navigation() {
  const connected = Boolean(useRelayLink())
  const { pathname } = useLocation()
  const isActive = (tab: Tab) =>
    tab.to === '/' ? pathname === '/' : pathname.startsWith(tab.to) || (tab.also?.split(' ').some((prefix) => pathname.startsWith(prefix)) ?? false)

  return (
    <nav
      aria-label="Navigation principale"
      className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:inset-y-0 md:right-auto md:w-56 md:border-t-0 md:border-r md:px-3 md:py-6"
    >
      <p className="mb-5 hidden px-3 text-xl font-bold tracking-tight md:block">Majorant</p>
      <div className="mx-auto grid max-w-lg grid-cols-5 md:grid-cols-1 md:gap-1">
        {tabs.map((tab) => (
          <TabLink key={tab.to} tab={tab} active={isActive(tab)} />
        ))}
        {connected && <TabLink tab={{ to: '/assistant', label: 'Claude', icon: MessageCircle }} active={pathname.startsWith('/assistant')} desktopOnly />}
        <TabLink tab={{ to: '/reglages', label: 'Réglages', icon: Settings }} active={pathname === '/reglages'} desktopOnly />
      </div>
    </nav>
  )
}

function TabLink({ tab, active, desktopOnly }: { tab: Tab; active: boolean; desktopOnly?: boolean }) {
  const Icon = tab.icon
  return (
    <NavLink
      to={tab.to}
      aria-current={active ? 'page' : undefined}
      className={`min-h-[52px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium md:min-h-11 md:flex-row md:justify-start md:gap-3 md:rounded-xl md:px-3 md:text-[15px] ${desktopOnly ? 'hidden md:flex' : 'flex'} ${active ? 'text-accent md:bg-accent-soft' : 'text-muted'}`}
    >
      <Icon size={22} strokeWidth={active ? 2.3 : 1.8} aria-hidden />
      {tab.label}
    </NavLink>
  )
}

function DemoBanner() {
  const { ws } = useWorkspace()
  const { pathname } = useLocation()
  const hasDemo = [ws.subjects, ws.tasks, ws.deadlines, ws.slots, ws.errors].some((list) => list.some((r) => r.demo))
  if (!hasDemo || pathname.startsWith('/document/')) return null
  return (
    <div className="demo-banner flex items-center justify-between gap-3 bg-accent-soft px-4 pt-[env(safe-area-inset-top)] text-sm md:px-8">
      <p>Données de démonstration</p>
      <button type="button" onClick={() => void clearDemo()} className="min-h-11 font-semibold text-accent">
        Effacer
      </button>
    </div>
  )
}
