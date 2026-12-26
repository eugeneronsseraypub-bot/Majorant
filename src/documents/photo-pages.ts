/**
 * Un cours sur papier devient un PDF de la bibliothèque : une photo par page, gardée telle qu'elle a été prise.
 * Tout ce qui existe pour les PDF marche alors aussi pour lui : lecture hors ligne, sauvegarde, renvoi à la page, analyse.
 */

export interface PhotoPage {
  jpeg: Uint8Array
  width: number
  height: number
}

/** Au-delà, l'iPhone peine et l'analyse s'envoie de toute façon en plusieurs fois. */
export const MAX_PHOTO_PAGES = 40
/** Un peu plus que ce que Claude voit d'une page : ni flou, ni fichier démesuré. */
const PAGE_SIDE = 2400
const PAGE_QUALITY = 0.85
const CAMERA_SIDE = 2600
const THUMB_SIDE = 240
/** En dessous, les indices et les exposants d'une page A4 manuscrite ne se lisent plus bien. */
const SHARP_SIDE = 1500
const A4 = { short: 595, long: 842 }

const bytes = (text: string) => Uint8Array.from(text, (character) => character.charCodeAt(0))

/** PDF minimal : chaque page porte une image JPEG, recopiée sans être recompressée. */
export function buildPhotoPdf(pages: PhotoPage[]): Uint8Array<ArrayBuffer>[] {
  if (pages.length === 0) throw new Error('Choisis au moins une photo.')
  const parts: Uint8Array<ArrayBuffer>[] = []
  const offsets: number[] = []
  let length = 0
  const push = (part: Uint8Array | string) => {
    const data = typeof part === 'string' ? bytes(part) : new Uint8Array(part)
    parts.push(data)
    length += data.length
  }
  const object = (...content: (Uint8Array | string)[]) => {
    offsets.push(length)
    push(`${offsets.length} 0 obj\n`)
    content.forEach(push)
    push('\nendobj\n')
  }
  push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')
  object('<</Type/Catalog/Pages 2 0 R>>')
  object(`<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`)
  pages.forEach(({ jpeg, width, height }, i) => {
    const first = 3 + i * 3
    // La page a les proportions de la photo : rien n'est rogné ni étiré.
    const scale = Math.min(A4.long / Math.max(width, height), A4.short / Math.min(width, height))
    const [w, h] = [(width * scale).toFixed(2), (height * scale).toFixed(2)]
    const draw = `q ${w} 0 0 ${h} 0 0 cm /Im Do Q`
    object(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]/Resources<</XObject<</Im ${first + 2} 0 R>>>>/Contents ${first + 1} 0 R>>`)
    object(`<</Length ${draw.length}>>stream\n${draw}\nendstream`)
    object(`<</Type/XObject/Subtype/Image/Width ${width}/Height ${height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpeg.length}>>stream\n`, jpeg, '\nendstream')
  })
  const xref = length
  push(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`)
  push(`trailer<</Size ${offsets.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`)
  return parts
}

/** Quarts de tour vers la droite : une page couchée se lit mal. */
export type Turn = 0 | 1 | 2 | 3

/** Photo choisie, pas encore enregistrée. Seule la vignette est en mémoire : une photo entière prend 50 Mo une fois ouverte. */
export interface PickedPhoto {
  id: string
  file: Blob
  thumb: string
  turn: Turn
  /** Trop petite pour lire sûrement une écriture manuscrite, par exemple une photo reçue par message. */
  small: boolean
}

/** Redessine une photo. Cela retire aussi le lieu et la date que l'iPhone y inscrit. */
async function draw<T>(file: Blob, side: number, turn: Turn, read: (canvas: HTMLCanvasElement, original: number) => T): Promise<Awaited<T>> {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const canvas = document.createElement('canvas')
  try {
    const original = Math.max(image.width, image.height)
    const scale = Math.min(1, side / original)
    const [w, h] = [Math.round(image.width * scale), Math.round(image.height * scale)]
    canvas.width = turn % 2 ? h : w
    canvas.height = turn % 2 ? w : h
    const context = canvas.getContext('2d')!
    context.imageSmoothingQuality = 'high'
    context.translate(canvas.width / 2, canvas.height / 2)
    context.rotate((turn * Math.PI) / 2)
    context.drawImage(image, -w / 2, -h / 2, w, h)
    return await read(canvas, original)
  } finally {
    image.close()
    canvas.width = 0 // Libère la mémoire tout de suite, limitée sur iPhone.
  }
}

/** Photo prise dans l'application, 12 millions de points : ramenée un peu au-dessus de ce qu'une page garde. */
export async function lightenPhoto(file: Blob): Promise<File> {
  return draw(file, CAMERA_SIDE, 0, async (canvas) => {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
    if (!blob) throw new Error('La photo n’a pas pu être préparée.')
    return new File([blob], 'photo.jpg', { type: 'image/jpeg' })
  })
}

export async function pickPhoto(file: Blob): Promise<PickedPhoto> {
  return draw(file, THUMB_SIDE, 0, (canvas, original) => ({ id: crypto.randomUUID(), file, thumb: canvas.toDataURL('image/jpeg', 0.7), turn: 0, small: original < SHARP_SIDE }))
}

async function toPage({ file, turn }: PickedPhoto): Promise<PhotoPage> {
  return draw(file, PAGE_SIDE, turn, async (canvas) => {
    const { width, height } = canvas
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', PAGE_QUALITY))
    if (!blob) throw new Error('Une photo n’a pas pu être préparée.')
    return { jpeg: new Uint8Array(await blob.arrayBuffer()), width, height }
  })
}

/** Réunit les photos dans l'ordre. Une à la fois, pour ménager la mémoire de l'iPhone. */
export async function photosToPdf(photos: PickedPhoto[], name: string, onPage: (done: number) => void): Promise<File> {
  const pages: PhotoPage[] = []
  for (const photo of photos) {
    pages.push(await toPage(photo))
    onPage(pages.length)
  }
  return new File(buildPhotoPdf(pages), `${name}.pdf`, { type: 'application/pdf' })
}
