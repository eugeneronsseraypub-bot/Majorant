/** Porte d'entrée de la ville. Sans dessin : le jeu n'est chargé qu'à l'ouverture. */
import { Factory } from 'lucide-react'
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useMascotPrefs } from '../../data/jarvis-store'
import { cityOf } from '../../planning/city'
import { alertsOf } from '../../planning/city-view'
import { RowChevron } from '../components/primitives'
import { useWorkspace } from '../workspace'

/** `onlyChest` : ne paraît que s'il y a quelque chose à recevoir. */
export function CityLink({ onlyChest = false }: { onlyChest?: boolean }) {
  const { ws, now } = useWorkspace()
  const { demand } = useMascotPrefs()
  const city = useMemo(() => cityOf(ws, now, demand), [ws, now, demand])
  if (onlyChest && !(city && city.chests.length + city.gifts.length > 0)) return null
  const alert = city && alertsOf(city).find((a) => !onlyChest || a.id === 'coffre' || a.id === 'cadeau')
  return (
    <Link to="/ville" className="mb-7 flex min-h-16 items-center gap-3 rounded-2xl bg-surface px-4 py-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gold-soft text-gold"><Factory size={20} aria-hidden /></span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">Ma ville</span>
        <span className="block text-[15px] text-muted">{alert ? alert.text : city ? `${city.game.state.people} habitants` : 'À fonder'}</span>
      </span>
      <RowChevron />
    </Link>
  )
}
