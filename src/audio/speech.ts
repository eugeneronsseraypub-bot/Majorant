/** Lecture à voix haute par la voix de l'appareil : rien n'est envoyé. */
import { audioMode } from './recorder'

export const canSpeak = (): boolean => typeof window !== 'undefined' && 'speechSynthesis' in window

/** Au-delà, certains navigateurs coupent la voix en route. */
const MAX_CHUNK = 220
/** Rien n'est sorti : l'appareil a refusé de parler, ou sa file est bloquée. */
const START_MS = 3000
/** Aucune phrase ne se dit si vite : une « fin » sans début veut dire que rien n'est sorti. */
const SPOKEN_MS = 300
const MS_PER_CHAR = 110

/** Phrases à dire l'une après l'autre. */
export function sentences(text: string): string[] {
  const chunks: string[] = []
  for (const sentence of text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?…:;])\s+/)) {
    let rest = sentence
    while (rest.length > MAX_CHUNK) {
      const space = rest.lastIndexOf(' ', MAX_CHUNK)
      const cut = space > 0 ? space : MAX_CHUNK
      chunks.push(rest.slice(0, cut))
      rest = rest.slice(cut).trim()
    }
    if (/[\p{L}\p{N}]/u.test(rest)) chunks.push(rest)
  }
  return chunks
}

/** Voix gadgets de l'iPhone : elles parlent français, mais on ne les écoute pas longtemps. */
const NOVELTY = /^(?:eddy|flo|grand(?:ma|pa)|reed|rocko|sandy|shelley|jacques)\b/i

/** La meilleure voix française installée. Une voix « en ligne » enverrait le texte à son éditeur : jamais. */
export function chooseVoice<V extends Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'localService'>>(voices: V[]): V | undefined {
  const score = ({ name, lang }: V) => (/premium/i.test(name) ? 8 : /enhanced|améliorée|siri/i.test(name) ? 6 : 0) + (/^fr[-_]FR/i.test(lang) ? 2 : 0) - (NOVELTY.test(name) ? 5 : 0)
  return voices.filter((v) => v.localService && /^fr/i.test(v.lang)).sort((a, b) => score(b) - score(a))[0]
}

function utterance(text: string): SpeechSynthesisUtterance {
  const speech = new SpeechSynthesisUtterance(text)
  speech.lang = 'fr-FR'
  const voice = chooseVoice(speechSynthesis.getVoices())
  if (voice) speech.voice = voice
  return speech
}

/** À appeler dans un appui : l'iPhone accepte ensuite que l'application parle d'elle-même. */
export function unlockSpeech(): void {
  if (!canSpeak()) return
  const silent = new SpeechSynthesisUtterance(' ')
  silent.volume = 0
  speechSynthesis.cancel()
  speechSynthesis.speak(silent)
}

/** Dit le texte. Rend de quoi l'interrompre ; `onEnd` n'est alors pas appelé. `onBlocked` : l'appareil n'a pas voulu parler. */
export function say(text: string, onEnd: () => void, onBlocked: () => void): () => void {
  const queue = sentences(text)
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const finish = (action: () => void) => {
    if (stopped) return
    stopped = true
    clearTimeout(timer)
    speechSynthesis.cancel()
    action()
  }
  const next = (first: boolean) => {
    const sentence = queue.shift()
    if (stopped) return
    if (sentence === undefined) return finish(onEnd)
    const speech = utterance(sentence)
    let over = false
    let started = false
    const asked = Date.now()
    const go = () => {
      if (over) return
      over = true
      clearTimeout(timer)
      next(false)
    }
    speech.onstart = () => {
      started = true
      if (stopped || over) return
      clearTimeout(timer)
      // Si la fin n'est jamais signalée, la suite part quand même.
      timer = setTimeout(go, sentence.length * MS_PER_CHAR + 4000)
    }
    speech.onend = () => (first && !started && Date.now() - asked < SPOKEN_MS ? finish(onBlocked) : go())
    speech.onerror = () => (first ? finish(onBlocked) : go())
    timer = setTimeout(() => (first ? finish(onBlocked) : go()), START_MS)
    speechSynthesis.speak(speech)
  }
  audioMode('playback')
  if (!canSpeak()) onBlocked()
  else {
    speechSynthesis.cancel()
    next(true)
  }
  return () => finish(() => undefined)
}
