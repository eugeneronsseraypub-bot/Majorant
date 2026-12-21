/** Fabrique de vrais PDF minimaux pour les tests : aucun document personnel n'est utilisé. */

export type FakePage =
  | { lines: string[] }
  /** Image couvrant la page, avec éventuellement un numéro imprimé par-dessus. */
  | { scan: true; lines?: string[] }
  /** Petite image et texte. */
  | { figure: true; lines: string[] }
  /** Tracés sans aucun texte, comme des notes manuscrites sur tablette. */
  | { drawing: true }
  | { blank: true }
  /** Page annoncée mais absente du fichier. */
  | { missing: true }

const escape = (text: string) => text.replace(/[\\()]/g, '\\$&')

function content(page: FakePage): string {
  const lines = 'lines' in page ? (page.lines ?? []) : []
  // Un saut de ligne par « Td » : PDF.js le restitue comme une fin de ligne.
  const text = lines.length > 0 ? `BT /F1 12 Tf 60 780 Td ${lines.map((line) => `(${escape(line)}) Tj 0 -16 Td`).join('\n')} ET` : ''
  if ('scan' in page) return `q 595 0 0 842 0 0 cm /Im Do Q\n${text}`
  if ('figure' in page) return `q 60 0 0 60 60 60 cm /Im Do Q\n${text}`
  if ('drawing' in page) return '100 100 m 200 300 l 400 120 l S'
  return text
}

/** Chaque page est décrite par son contenu ; `padding` ajoute des octets incompressibles pour simuler un gros fichier. */
export function makePdf(pages: FakePage[], { padding = 0 } = {}): Uint8Array<ArrayBuffer> {
  const absent = 9_999
  const objects: string[] = [
    '<</Type/Catalog/Pages 2 0 R>>',
    `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((page, i) => `${'missing' in page ? absent : 5 + i * 2} 0 R`).join(' ')}]>>`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>',
    '<</Type/XObject/Subtype/Image/Width 2/Height 2/ColorSpace/DeviceGray/BitsPerComponent 8/Filter/ASCIIHexDecode/Length 9>>stream\n00FF00FF>\nendstream',
  ]
  pages.forEach((page, i) => {
    const stream = content(page)
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>/XObject<</Im 4 0 R>>>>/Contents ${6 + i * 2} 0 R>>`)
    objects.push(`<</Length ${stream.length}>>stream\n${stream}\nendstream`)
  })
  if (padding > 0) {
    let filler = ''
    for (let i = 0, value = 7; i < padding; i++) {
      value = (value * 16_807) % 2_147_483_647
      filler += String.fromCharCode(33 + (value % 90))
    }
    objects.push(`<</Length ${padding}>>stream\n${filler}\nendstream`)
  }
  let out = '%PDF-1.4\n'
  const offsets = objects.map((object, i) => {
    const at = out.length
    out += `${i + 1} 0 obj\n${object}\nendobj\n`
    return at
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`
  // Latin-1 : un caractère par octet, accents compris.
  return Uint8Array.from(out, (character) => character.charCodeAt(0))
}

export const pdfFile = (name: string, pages: FakePage[], options?: { padding?: number }) => new File([makePdf(pages, options)], name, { type: 'application/pdf' })
