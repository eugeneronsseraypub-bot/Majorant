/** Petite image d'un panneau, peinte d'avance : le navigateur la montre comme n'importe quelle image. */
import { panels, urlOf } from './sheets'

export function Picture({ panel, name, size = 64, className = '' }: { panel: string; name: string; size?: number; className?: string }) {
  const { columns, rows, keys } = panels[panel]!
  const n = keys.indexOf(name)
  return (
    <span
      aria-hidden
      className={`block shrink-0 bg-no-repeat ${className}`}
      style={{ width: size, height: size, backgroundImage: `url("${urlOf(panel)}")`, backgroundSize: `${columns * size}px ${rows * size}px`, backgroundPosition: `${-(n % columns) * size}px ${-Math.floor(n / columns) * size}px` }}
    />
  )
}
