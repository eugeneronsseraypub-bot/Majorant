/** Un seul accès au chat, le même partout : même nom, même conversation. Seul le sujet déjà choisi change. */
import { MessageCircle } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { useRelayLink, type ChatMessage } from '../data/relay-db'
import { threadPath } from '../relay/threads'

/** Ce que le chat reçoit de l'écran d'où l'on vient. */
export interface ChatEntry {
  /** Exercice joint à la question. */
  subject?: ChatMessage['subject']
  /** Où ramène « Retour ». */
  from?: string
  /** Question déjà écrite, à envoyer telle quelle ou à changer. */
  draft?: string
  /** L'étudiant a retiré le sujet : question libre. */
  free?: boolean
}

/** Le chat ne ramène pas à lui-même. */
export const entryFrom = (path: string, subject?: ChatMessage['subject']): ChatEntry => ({ ...(!path.startsWith('/assistant') && { from: path }), ...(subject && { subject }) })

/** `about` : ce dont on parle, pour les lecteurs d'écran. */
export function AskClaude({ thread, subject, about, icon = false, className = '' }: { thread: string; subject?: ChatMessage['subject']; about?: string; /** Sans texte, dans une ligne ou une barre. */ icon?: boolean; className?: string }) {
  const connected = Boolean(useRelayLink())
  const { pathname, search } = useLocation()
  if (!connected) return null
  return (
    <Link to={threadPath(thread)} state={entryFrom(pathname + search, subject)} aria-label={about ? `Demander à Claude : ${about}` : 'Demander à Claude'} className={icon ? `grid size-11 shrink-0 place-items-center ${className}` : `flex min-h-11 items-center justify-center gap-2 rounded-full bg-sunken px-4 text-[15px] font-semibold active:opacity-80 ${className}`}>
      <MessageCircle size={icon ? 21 : 19} aria-hidden />
      {!icon && 'Demander à Claude'}
    </Link>
  )
}
