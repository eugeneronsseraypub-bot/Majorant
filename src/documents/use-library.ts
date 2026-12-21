/** Accès réactif de l'interface à l'état de lecture des documents. */
import { useLiveQuery } from 'dexie-react-hooks'
import { countPageStatuses, pagesToCheck } from './search'

/** Pages lues par document ; undefined pendant le premier chargement. */
export const usePageCounts = () => useLiveQuery(countPageStatuses, [])

export const usePagesToCheck = (documentId: string) => useLiveQuery(() => pagesToCheck(documentId), [documentId])
