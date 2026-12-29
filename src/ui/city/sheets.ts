/** Feuilles d'images de la ville, peintes d'avance par `npm run ville` : où se trouve chaque image, et comment la charger. */
import list from './feuilles/feuilles.json'

export interface Sprite {
  sheet: number
  /** Taille, et origine du monde dans l'image, en pixels de la feuille. */
  w: number
  h: number
  ax: number
  ay: number
  /** Pixels par unité de la ville. */
  scale: number
  /** Place sur la feuille, de 0 à 1. */
  u0: number
  v0: number
  u1: number
  v1: number
}

const files: Record<string, string> = import.meta.glob('./feuilles/*.webp', { eager: true, query: '?url', import: 'default' })
export const urlOf = (name: string): string => files[`./feuilles/${name}.webp`] ?? ''

export const sheets: readonly { name: string; w: number; h: number }[] = list.sheets
const places: Record<string, number[]> = list.sprites
const known = new Map<string, Sprite>()
/** Une image par son nom. Un nom inconnu est une faute du programme : les tests les vérifient tous. */
export function spriteOf(key: string): Sprite {
  const found = known.get(key)
  if (found) return found
  const place = places[key]
  if (!place) throw new Error(`Image de la ville inconnue : ${key}`)
  const [sheet, x, y, w, h, ax, ay, scale] = place as [number, number, number, number, number, number, number, number]
  const { w: wide, h: high } = sheets[sheet]!
  const made = { sheet, w, h, ax, ay, scale, u0: x / wide, v0: y / high, u1: (x + w) / wide, v1: (y + h) / high }
  known.set(key, made)
  return made
}

export interface Panel {
  columns: number
  rows: number
  keys: string[]
}
export const panels: Record<string, Panel> = list.panels

export type Picture = ImageBitmap | HTMLImageElement
/** Décode une image hors du fil principal : l'écran ne se fige pas. */
export async function fetchPicture(name: string): Promise<Picture> {
  const url = urlOf(name)
  if (typeof createImageBitmap === 'function') {
    const answer = await fetch(url)
    if (!answer.ok) throw new Error(`Image introuvable : ${name}`)
    return createImageBitmap(await answer.blob(), { premultiplyAlpha: 'premultiply' })
  }
  const image = new Image()
  image.src = url
  await image.decode()
  return image
}
