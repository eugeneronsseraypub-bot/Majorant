/**
 * ZIP lu et écrit fichier par fichier : la mémoire nécessaire dépend du plus gros PDF,
 * pas de la taille de la bibliothèque.
 */
import { inflateSync, Zip, ZipDeflate, ZipPassThrough } from 'fflate'

/** Limite du format ZIP classique, sans extension ZIP64. */
export const MAX_ZIP_BYTES = 4_000_000_000
const MAX_ZIP_ENTRIES = 65_000
const CHUNK = 4_000_000

export class ZipWriter {
  private readonly parts: Blob[] = []
  private pending: Uint8Array<ArrayBuffer>[] = []
  private failure: Error | null = null
  private readonly zip = new Zip((error, chunk) => {
    if (error) this.failure = error
    else this.pending.push(chunk as Uint8Array<ArrayBuffer>)
  })

  /** `compress` ne sert qu'au texte : un PDF est déjà compressé et doit rester récupérable tel quel. */
  add(name: string, data: Uint8Array, { compress = false } = {}): void {
    const entry = compress ? new ZipDeflate(name) : new ZipPassThrough(name)
    this.zip.add(entry)
    let at = 0
    do {
      const next = Math.min(data.length, at + CHUNK)
      entry.push(data.subarray(at, next), next === data.length)
      at = next
    } while (at < data.length)
    this.flush()
  }

  finish(): Blob[] {
    this.zip.end()
    this.flush()
    return this.parts
  }

  /** Un Blob est conservé par le navigateur hors de la mémoire JavaScript. */
  private flush(): void {
    if (this.failure) throw this.failure
    if (this.pending.length > 0) this.parts.push(new Blob(this.pending))
    this.pending = []
  }
}

export type ZipEntries = Map<string, () => Promise<Uint8Array<ArrayBuffer>>>

const bytesOf = async (blob: Blob, start: number, end: number) => new Uint8Array(await blob.slice(start, end).arrayBuffer())
const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

/** Lit le sommaire ; chaque fichier n'est chargé qu'à l'appel de sa fonction. Lève une erreur si le ZIP est abîmé. */
export async function openZip(blob: Blob): Promise<ZipEntries> {
  const tail = await bytesOf(blob, Math.max(0, blob.size - 65_557), blob.size)
  const tailView = viewOf(tail)
  let end = tail.length - 22
  while (end >= 0 && tailView.getUint32(end, true) !== 0x06054b50) end -= 1
  if (end < 0) throw new Error('Sommaire du ZIP introuvable.')
  const count = tailView.getUint16(end + 10, true)
  const directorySize = tailView.getUint32(end + 12, true)
  const directoryStart = tailView.getUint32(end + 16, true)
  if (count > MAX_ZIP_ENTRIES || directoryStart + directorySize > blob.size) throw new Error('ZIP tronqué ou trop grand.')

  const directory = await bytesOf(blob, directoryStart, directoryStart + directorySize)
  const view = viewOf(directory)
  const entries: ZipEntries = new Map()
  let at = 0
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('Sommaire du ZIP illisible.')
    const method = view.getUint16(at + 10, true)
    const packedSize = view.getUint32(at + 20, true)
    const size = view.getUint32(at + 24, true)
    const nameLength = view.getUint16(at + 28, true)
    const headerStart = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(directory.subarray(at + 46, at + 46 + nameLength))
    entries.set(name, async () => {
      const header = viewOf(await bytesOf(blob, headerStart, headerStart + 30))
      if (header.byteLength < 30 || header.getUint32(0, true) !== 0x04034b50) throw new Error(`Fichier illisible : ${name}`)
      const start = headerStart + 30 + header.getUint16(26, true) + header.getUint16(28, true)
      const packed = await bytesOf(blob, start, start + packedSize)
      if (method !== 0 && method !== 8) throw new Error(`Compression inconnue : ${name}`)
      const data = method === 0 ? packed : (inflateSync(packed) as Uint8Array<ArrayBuffer>)
      if (data.length !== size) throw new Error(`Fichier incomplet : ${name}`)
      return data
    })
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  return entries
}
