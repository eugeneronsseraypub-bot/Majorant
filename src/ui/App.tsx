import { BookOpen, CalendarDays, ChartNoAxesColumn, House, Settings, type LucideIcon } from 'lucide-react'
import { MascotIcon } from './components/Mascot'
import { Shield } from './components/Shield'
import { lazy, Suspense, useEffect } from 'react'
import { HashRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { clearDemo } from '../data/demo'
import { useMascotPrefs } from '../data/jarvis-store'
import { useLastSide } from '../data/chat-store'
import { useUnreadThreads } from '../data/relay-db'
import { processLibrary } from '../documents/extraction-service'
import { applyAppearance } from './appearance'
import { useWorkTime } from './work-time'
import { AnalysisScreen } from './screens/AnalysisScreen'
import { AssistantScreen, JarvisScreen } from './screens/AssistantScreen'
import { ChallengesScreen } from './screens/ChallengesScreen'
import { ChapterScreen } from './screens/ChapterScreen'
import { DocumentsScreen, DocumentViewer } from './screens/DocumentScreens'
import { ErrorsScreen } from './screens/ErrorsScreen'
import { ExercisesScreen } from './screens/ExercisesScreen'
import { FocusScreen } from './screens/FocusScreen'
import { ListScreen } from './screens/ListScreen'
import { PersonalizeScreen } from './screens/PersonalizeScreen'
import { ProgressScreen } from './screens/ProgressScreen'
import { ProposalScreen } from './screens/ProposalScreen'
import { LaunchScreen, NotificationEntry } from './screens/LaunchScreen'
import { RecallScreen } from './screens/RecallScreen'
import { ReviewScreen } from './screens/ReviewScreen'
import { SessionScreen } from './screens/SessionScreen'
import { SettingsScreen } from './screens/SettingsScreen'
import { SkillsScreen, SubjectScreen, SubjectsScreen } from './screens/SubjectScreens'
import { TodayScreen } from './screens/TodayScreen'
import { WeekScreen } from './screens/WeekScreen'
import { DeadlinesScreen, TasksScreen } from './screens/WorkScreens'
import { sidePath, sideToOpen } from '../relay/threads'
import { useRelaySync } from './relay-panels'
import { useDossierSync, useVoiceSync } from './jarvis'
import { usePortraitSync, useReceivedSync } from './jarvis-portrait'
import { useReminderSync } from './reminder-panel'
import { useWorkspace, WorkspaceProvider } from './workspace'

// Le jeu ne pèse rien tant qu'il n'est pas ouvert.
const CityScreen = lazy(() => import('./screens/CityScreen'))

interface Tab {
  to: string
  label: string
  icon: LucideIcon | typeof MascotIcon
  /** Débuts d'adresse rattachés à cet onglet, en plus du sien. */
  also?: string[]
}

const tabs: Tab[] = [
  { to: '/', label: 'Accueil', icon: House, also: ['/liste', '/exercices', '/bilan', '/recitation'] },
  { to: '/semaine', label: 'Planning', icon: CalendarDays, also: ['/travail'] },
  { to: '/jarvis', label: 'Jarvis', icon: MascotIcon, also: ['/assistant'] },
  { to: '/progression', label: 'Progression', icon: ChartNoAxesColumn, also: ['/seance/'] },
  { to: '/matieres', label: 'Cours', icon: BookOpen, also: ['/matiere/', '/chapitre/', '/documents', '/document/', '/analyse'] },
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
    // Travail se place lui-même sur le dernier message. Tout le reste s'ouvre en haut, Jarvis compris.
    if (!pathname.startsWith('/assistant')) void window.scrollTo(0, 0)
  }, [pathname])
  // Notification touchée alors que l'application est déjà ouverte.
  const navigate = useNavigate()
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const arrive = (event: MessageEvent) => {
      if (event.data === 'notification') void navigate('/notification')
    }
    navigator.serviceWorker.addEventListener('message', arrive)
    return () => navigator.serviceWorker.removeEventListener('message', arrive)
  }, [navigate])
  useRelaySync()
  useReminderSync()
  useDossierSync()
  useVoiceSync()
  usePortraitSync()
  useReceivedSync()
  useWorkTime(pathname)
  const { animations } = useMascotPrefs()
  useEffect(() => applyAppearance(animations), [animations])
  // Lecture des PDF en arrière-plan : au démarrage, puis à chaque document ajouté.
  const { ws } = useWorkspace()
  const library = ws.documents.map((d) => d.id).sort().join()
  useEffect(() => {
    if (library) void processLibrary().catch(() => undefined)
  }, [library])
  // Rien autour de la mission en cours : ni onglets, ni menu.
  const focused = pathname === '/focus' || pathname === '/depart' || pathname === '/ville'
  return (
    <div className={focused ? 'flex h-dvh flex-col' : 'min-h-dvh md:pl-56'}>
      <div className="status-bar" aria-hidden />
      {!focused && <Navigation />}
      <DemoBanner />
      <Shield path={pathname}>
      <Routes>
        <Route path="/" element={<TodayScreen />} />
        <Route path="/focus" element={<FocusScreen />} />
        <Route path="/depart" element={<LaunchScreen />} />
        <Route path="/notification" element={<NotificationEntry />} />
        <Route path="/bilan" element={<ReviewScreen />} />
        <Route path="/travail" element={<TasksScreen />} />
        <Route path="/travail/echeances" element={<DeadlinesScreen />} />
        <Route path="/semaine" element={<WeekScreen />} />
        <Route path="/matieres" element={<SubjectsScreen />} />
        <Route path="/progression" element={<ProgressScreen />} />
        <Route path="/progression/competences" element={<SkillsScreen />} />
        <Route path="/ville" element={<Suspense fallback={<div className="ville flex-1" />}><CityScreen /></Suspense>} />
        <Route path="/progression/erreurs" element={<ErrorsScreen />} />
        <Route path="/progression/defis" element={<ChallengesScreen />} />
        {/* Anciennes adresses. */}
        <Route path="/matieres/competences" element={<Navigate to="/progression/competences" replace />} />
        <Route path="/matieres/erreurs" element={<Navigate to="/progression/erreurs" replace />} />
        <Route path="/matiere/:id" element={<SubjectScreen />} />
        <Route path="/chapitre/:id" element={<ChapterScreen />} />
        <Route path="/seance/:id" element={<SessionScreen />} />
        <Route path="/liste" element={<ListScreen />} />
        <Route path="/exercices" element={<ExercisesScreen />} />
        <Route path="/recitation" element={<RecallScreen />} />
        <Route path="/documents" element={<DocumentsScreen />} />
        <Route path="/document/:id" element={<DocumentViewer />} />
        <Route path="/jarvis" element={<JarvisScreen />} />
        <Route path="/assistant" element={<AssistantScreen />} />
        <Route path="/assistant/:thread" element={<AssistantScreen />} />
        <Route path="/analyse" element={<AnalysisScreen />} />
        <Route path="/proposition/:id" element={<ProposalScreen />} />
        <Route path="/reglages" element={<SettingsScreen />} />
        <Route path="/personnalisation" element={<PersonalizeScreen />} />
        <Route path="*" element={<TodayScreen />} />
      </Routes>
      </Shield>
    </div>
  )
}

function Navigation() {
  const { pathname } = useLocation()
  const unread = useUnreadThreads().map((t) => t.thread)
  const chat = sidePath(sideToOpen(unread, useLastSide()))
  const isActive = (tab: Tab) =>
    (tab.to === '/' ? pathname === '/' : pathname.startsWith(tab.to)) || (tab.also?.some((prefix) => pathname.startsWith(prefix)) ?? false)

  return (
    <nav
      aria-label="Navigation principale"
      className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-bg pb-[env(safe-area-inset-bottom)] md:inset-y-0 md:right-auto md:w-56 md:border-t-0 md:border-r md:px-3 md:py-6"
    >
      <p className="mb-5 hidden px-3 text-xl font-bold tracking-tight md:block">Majorant</p>
      <div className="mx-auto grid max-w-lg grid-cols-5 md:grid-cols-1 md:gap-1">
        {tabs.map((tab) => (
          <TabLink key={tab.to} tab={tab} to={tab.to === '/jarvis' ? chat : tab.to} active={isActive(tab)} dot={tab.to === '/jarvis' && unread.length > 0} />
        ))}
        <TabLink tab={{ to: '/reglages', label: 'Réglages', icon: Settings }} active={pathname === '/reglages' || pathname === '/personnalisation'} desktopOnly />
      </div>
    </nav>
  )
}

function TabLink({ tab, to = tab.to, active, dot, desktopOnly }: { tab: Tab; to?: string; active: boolean; /** Une réponse attend d'être lue. */ dot?: boolean; desktopOnly?: boolean }) {
  const Icon = tab.icon
  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      className={`min-h-[54px] flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors duration-150 md:min-h-11 md:flex-row md:justify-start md:gap-3 md:rounded-xl md:px-3 md:text-[15px] ${desktopOnly ? 'hidden md:flex' : 'flex'} ${active ? 'text-accent md:bg-accent-soft' : 'text-muted'}`}
    >
      <span className="relative grid h-6 place-items-center">
        <Icon size={tab.to === '/jarvis' ? 26 : 22} strokeWidth={active ? 2.3 : 1.8} aria-hidden />
        {dot && <span aria-hidden className="absolute -top-0.5 -right-1.5 size-2.5 rounded-full bg-accent ring-2 ring-bg" />}
      </span>
      <span>{tab.label}{dot && <span className="sr-only">, nouvelle réponse</span>}</span>
    </Link>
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
