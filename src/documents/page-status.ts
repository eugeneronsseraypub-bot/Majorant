import type { DocumentPage } from '../domain/schema'
import { cleanText, unreadableShare } from './text'

/** Ce que PDF.js trouve sur une page. */
export interface PageContent {
  text: string
  /** Part de la page couverte par des images, entre 0 et 1. */
  imageCoverage: number
  /** Images ou tracés visibles. */
  hasGraphics: boolean
}

/** En dessous, une page couverte par une image est tenue pour un scan (en-tête ou numéro ajoutés). */
export const FEW_CHARACTERS = 200
/** En dessous, une page illustrée n'a pas de texte exploitable. */
const ALMOST_NOTHING = 25
const FULL_PAGE_IMAGE = 0.5
/** Les grandes parenthèses des matrices montent à 8 % dans de vrais cours. */
const MOSTLY_UNREADABLE = 0.3

/** Le classement décrit ce qui a été trouvé : il ne garantit pas que rien ne manque sur la page. */
export function readPage(content: PageContent): Pick<DocumentPage, 'status' | 'text'> {
  const text = cleanText(content.text)
  const visible = text.replace(/\s/g, '').length
  const status = (): DocumentPage['status'] => {
    if (unreadableShare(content.text) > MOSTLY_UNREADABLE) return 'a_verifier'
    if (visible < FEW_CHARACTERS && content.imageCoverage >= FULL_PAGE_IMAGE) return 'scan'
    if (visible < ALMOST_NOTHING && content.hasGraphics) return 'a_verifier'
    return visible > 0 ? 'texte' : 'vide'
  }
  return { status: status(), text }
}
