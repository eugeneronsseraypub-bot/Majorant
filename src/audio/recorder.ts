/**
 * Micro. L'appli posée sur l'écran d'accueil de l'iPhone n'a pas droit à la reconnaissance vocale de Safari :
 * on enregistre donc ici, et le relais transcrit. Le micro n'est ouvert que pendant un enregistrement.
 */
import { loudness, resample } from './wav'

export class MicError extends Error {}

export interface Recording {
  /** Ferme le micro et rend la voix à 16 kHz. */
  stop(): Promise<Float32Array>
  /** Ferme le micro et oublie tout. */
  cancel(): void
}

const PROCESSOR = `registerProcessor('micro', class extends AudioWorkletProcessor {
  constructor() { super(); this.block = new Float32Array(2048); this.size = 0 }
  process([[channel]]) {
    if (channel) for (const sample of channel) {
      this.block[this.size++] = sample
      if (this.size === this.block.length) { this.port.postMessage(this.block.slice()); this.size = 0 }
    }
    return true
  }
})`

export const canRecord = (): boolean =>
  typeof window !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && 'AudioContext' in window && 'AudioWorkletNode' in window

let context: AudioContext | null = null
let ready: Promise<void> | null = null

/** À appeler dans l'appui lui-même : l'iPhone refuse d'ouvrir le son plus tard. */
export function openAudio(): void {
  if (!context || context.state === 'closed') {
    context = new AudioContext()
    ready = null
  }
  void context.resume().catch(() => undefined)
}

/** Safari baisse le son tant qu'il se croit au téléphone : on lui dit ce qu'on fait. Sans effet ailleurs. */
export function audioMode(type: 'play-and-record' | 'playback'): void {
  const session = (navigator as { audioSession?: { type: string } }).audioSession
  try {
    if (session) session.type = type
  } catch {
    // Réglage facultatif.
  }
}

function micError(cause: unknown): MicError {
  const name = cause instanceof Error ? cause.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return new MicError('Majorant n’a pas accès au micro. Ferme l’application, rouvre-la et touche « Autoriser ».')
  if (name === 'NotFoundError') return new MicError('Aucun micro trouvé sur cet appareil.')
  return new MicError('Le micro ne répond pas. Réessaie.')
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export async function record(onLevel: (level: number) => void): Promise<Recording> {
  openAudio()
  audioMode('play-and-record')
  const audio = context!
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  } catch (cause) {
    throw micError(cause)
  }
  const startedAt = performance.now()
  const blocks: Float32Array[] = []
  const nodes: AudioNode[] = []
  // Second enregistrement, au cas où l'iPhone ne livrerait pas le son brut : il ne sert qu'à défaut.
  const spare = startSpare(stream)
  let closed = false
  try {
    // Sans appui récent, l'iPhone peut laisser cette promesse en suspens.
    await Promise.race([audio.resume(), wait(1500)])
    ready ??= loadProcessor(audio)
    await ready
    if (!closed) {
      const source = audio.createMediaStreamSource(stream)
      const tap = new AudioWorkletNode(audio, 'micro')
      // Relié à la sortie, muet : sans cela, certains navigateurs n'appellent pas le traitement.
      const mute = audio.createGain()
      mute.gain.value = 0
      source.connect(tap).connect(mute).connect(audio.destination)
      nodes.push(source, tap, mute)
      tap.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        if (closed) return
        blocks.push(data)
        onLevel(loudness(data))
      }
    }
  } catch {
    ready = null
    if (!spare) {
      for (const track of stream.getTracks()) track.stop()
      throw new MicError('Le micro ne répond pas. Réessaie.')
    }
  }
  const close = () => {
    closed = true
    for (const node of nodes) node.disconnect()
  }
  const release = () => {
    for (const track of stream.getTracks()) track.stop()
    void audio.suspend().catch(() => undefined)
  }
  return {
    async stop() {
      const expected = ((performance.now() - startedAt) / 1000) * audio.sampleRate
      close()
      const copy = await Promise.race([spare?.stop(), wait(2000)])
      release()
      const raw = new Float32Array(blocks.reduce((n, b) => n + b.length, 0))
      let at = 0
      for (const block of blocks) {
        raw.set(block, at)
        at += block.length
      }
      if (raw.length < expected / 2 && copy && copy.size > 0) {
        const decoded = await audio.decodeAudioData(await copy.arrayBuffer()).catch(() => null)
        if (decoded) return resample(decoded.getChannelData(0), decoded.sampleRate)
      }
      return resample(raw, audio.sampleRate)
    },
    cancel() {
      close()
      void spare?.stop()
      release()
    },
  }
}

async function loadProcessor(audio: AudioContext): Promise<void> {
  const url = URL.createObjectURL(new Blob([PROCESSOR], { type: 'text/javascript' }))
  try {
    await audio.audioWorklet.addModule(url)
  } finally {
    URL.revokeObjectURL(url)
  }
}

function startSpare(stream: MediaStream): { stop(): Promise<Blob> } | null {
  if (!('MediaRecorder' in window)) return null
  try {
    const recorder = new MediaRecorder(stream)
    const chunks: Blob[] = []
    recorder.ondataavailable = ({ data }) => chunks.push(data)
    recorder.start()
    return {
      stop: () =>
        new Promise((resolve) => {
          const done = () => resolve(new Blob(chunks, { type: recorder.mimeType }))
          if (recorder.state === 'inactive') return done()
          recorder.onstop = done
          recorder.stop()
        }),
    }
  } catch {
    return null
  }
}
