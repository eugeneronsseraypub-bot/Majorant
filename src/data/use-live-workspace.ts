import { useLiveQuery } from 'dexie-react-hooks'
import type { Workspace } from '../domain/schema'
import { loadWorkspace } from './repositories'

/** Espace de travail tenu à jour à chaque écriture ; undefined pendant le premier chargement. */
export function useLiveWorkspace(): Workspace | undefined {
  return useLiveQuery(loadWorkspace, [])
}
