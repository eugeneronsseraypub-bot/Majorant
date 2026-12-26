/** Son de la dictée : une voix, 16 000 échantillons par seconde, en WAV. Tous les navigateurs savent le produire sans codec. Fonctions pures. */
export const SAMPLE_RATE = 16_000
/** Un envoi au relais. La transcription travaille elle-même par tranches de trente secondes. */
export const PIECE_SECONDS = 30
/** On coupe dans un silence, cherché dans la fin du morceau. */
const SEARCH_SECONDS = 8
const FRAME_SECONDS = 0.2

/** Ramène un enregistrement à 16 kHz, en moyennant : les aigus ne se replient pas sur la voix. */
export function resample(input: Float32Array, rate: number): Float32Array {
  if (rate === SAMPLE_RATE) return input
  const step = rate / SAMPLE_RATE
  const output = new Float32Array(Math.floor(input.length / step))
  for (let i = 0; i < output.length; i++) {
    const start = Math.floor(i * step)
    const end = Math.max(start + 1, Math.min(input.length, Math.floor((i + 1) * step)))
    let sum = 0
    for (let j = start; j < end; j++) sum += input[j]!
    output[i] = sum / (end - start)
  }
  return output
}

export function loudness(samples: Float32Array): number {
  let sum = 0
  for (const s of samples) sum += s * s
  return samples.length > 0 ? Math.sqrt(sum / samples.length) : 0
}

/** Morceaux de trente secondes au plus, coupés à l'endroit le plus calme pour ne pas fendre un mot. */
export function splitSpeech(samples: Float32Array): Float32Array[] {
  const max = PIECE_SECONDS * SAMPLE_RATE
  const frame = FRAME_SECONDS * SAMPLE_RATE
  const pieces: Float32Array[] = []
  let start = 0
  while (samples.length - start > max) {
    let cut = start + max
    let calmest = Infinity
    for (let at = start + max - SEARCH_SECONDS * SAMPLE_RATE; at + frame <= start + max; at += frame) {
      const level = loudness(samples.subarray(at, at + frame))
      if (level < calmest) {
        calmest = level
        cut = at + frame / 2
      }
    }
    pieces.push(samples.subarray(start, cut))
    start = cut
  }
  if (samples.length > start) pieces.push(samples.subarray(start))
  return pieces
}

export function toWav(samples: Float32Array): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(44 + samples.length * 2)
  const view = new DataView(bytes.buffer)
  const text = (at: number, value: string) => [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, bytes.length - 8, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // une voie
  view.setUint32(24, SAMPLE_RATE, true)
  view.setUint32(28, SAMPLE_RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, s)) * 32_767), true))
  return bytes
}

export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(binary)
}
