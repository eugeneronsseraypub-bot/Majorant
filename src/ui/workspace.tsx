import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLiveWorkspace } from '../data/use-live-workspace'
import { toISODate, type ISODate } from '../domain/dates'
import type { Chapter, Subject, Workspace } from '../domain/schema'

interface WorkspaceContext {
  ws: Workspace
  now: Date
  today: ISODate
  subject: (id: string | null) => Subject | undefined
  chapter: (id: string | null) => Chapter | undefined
}

const Context = createContext<WorkspaceContext | null>(null)

/** Heure courante, rafraîchie chaque minute et au retour dans l'app (iOS suspend les PWA). */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const refresh = () => setNow(new Date())
    const timer = setInterval(refresh, 60_000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  return now
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const ws = useLiveWorkspace()
  const now = useNow()
  const value = useMemo(() => {
    if (!ws) return null
    const subjects = new Map(ws.subjects.map((s) => [s.id, s]))
    const chapters = new Map(ws.chapters.map((c) => [c.id, c]))
    return {
      ws,
      now,
      today: toISODate(now),
      subject: (id: string | null) => (id ? subjects.get(id) : undefined),
      chapter: (id: string | null) => (id ? chapters.get(id) : undefined),
    }
  }, [ws, now])
  return value ? <Context.Provider value={value}>{children}</Context.Provider> : null
}

export function useWorkspace(): WorkspaceContext {
  const value = useContext(Context)
  if (!value) throw new Error('useWorkspace doit être utilisé dans WorkspaceProvider')
  return value
}
