/** Circulation : les voitures gardent leur droite, leurs distances, et attendent que le carrefour ou la voie ferrée soit libre. */
import type { Roads } from './plan'

/** Place d'une voiture sur la route, distance de sécurité comprise. */
const ROOM = 1.25
const TURN = 0.42

export interface Car {
  from: number
  to: number
  next: number
  before: number
  /** Distance parcourue depuis `from`, et vitesse. */
  at: number
  speed: number
  cruise: number
  look: number
  waited: number
}

export class Traffic {
  readonly cars: Car[] = []
  /** Un carrefour ne laisse passer qu'une voiture à la fois. */
  private readonly held = new Map<string, Car>()
  constructor(private readonly roads: Roads, private readonly random: () => number = Math.random) {}

  private long(from: number, to: number) {
    const [a, b] = [this.roads.nodes[from]!, this.roads.nodes[to]!]
    return Math.hypot(b.x - a.x, b.y - a.y)
  }
  private link(from: number, to: number) {
    return this.roads.links[from]!.find((l) => l.to === to)!
  }
  /** Tourner à droite, aller tout droit ou à gauche : au hasard. */
  private choose(from: number, to: number) {
    const list = this.roads.links[to]!.filter((l) => l.to !== from)
    return (list[Math.floor(this.random() * list.length)] ?? this.roads.links[to]![0]!).to
  }
  resize(count: number) {
    const rings = this.roads.nodes.length
    for (let k = 0; this.cars.length < count && k < count * 6; k++) {
      const from = Math.floor(this.random() * rings)
      const to = this.roads.links[from]![0]!.to
      const at = 1.2 + this.random() * (this.long(from, to) - 2.6)
      if (this.cars.some((c) => c.from === from && Math.abs(c.at - at) < ROOM)) continue
      const n = this.cars.length
      this.cars.push({ from, to, next: this.choose(from, to), before: from, at, speed: 0, cruise: 1.15 + this.random() * 0.45, look: n, waited: 0 })
    }
    for (const gone of this.cars.splice(count)) for (const [corner, car] of this.held) if (car === gone) this.held.delete(corner)
  }

  /** `closed` : le train passe ou va passer à cet endroit. */
  step(dt: number, closed: (x: number) => boolean) {
    const { nodes } = this.roads
    for (const car of this.cars) {
      const long = this.long(car.from, car.to)
      const left = long - car.at
      let gap = 9
      for (const other of this.cars) {
        if (other === car) continue
        if (other.from === car.from && other.to === car.to && other.at > car.at) gap = Math.min(gap, other.at - car.at - ROOM)
        else if (other.from === car.to && other.to === car.next) gap = Math.min(gap, left + other.at - ROOM)
      }
      const here = this.link(car.from, car.to)
      const corner = nodes[car.to]!.corner
      // Avant le carrefour : il doit être libre, comme la sortie et la voie ferrée.
      if (!here.crossing && left < 1.6 && this.held.get(corner) !== car) {
        const out = this.link(car.to, car.next)
        const free = !this.held.has(corner) && !(out.rail && closed(nodes[car.to]!.x)) && !this.cars.some((o) => o !== car && o.from === this.exit(car) && o.at < ROOM + 0.2 && !this.link(o.from, o.to).crossing)
        if (free) this.held.set(corner, car)
        else gap = Math.min(gap, left - 0.85)
      }
      const goal = gap <= 0.02 ? 0 : Math.min(car.cruise * (left < 0.9 || here.crossing ? 0.8 : 1), Math.sqrt(3 * gap))
      car.speed += Math.max(-dt * 5, Math.min(dt * 1.6, goal - car.speed))
      if (gap <= 0.02) car.speed = 0
      car.waited = car.speed < 0.05 ? car.waited + dt : 0
      car.at += car.speed * dt
      if (!here.crossing && car.at > 0.7) for (const [k, holder] of this.held) if (holder === car && k !== corner) this.held.delete(k)
      if (car.at < long) continue
      const next = car.next
      Object.assign(car, { before: car.from, from: car.to, to: next, at: car.at - long, next: this.choose(car.to, next) })
    }
  }
  /** Virage d'où la voiture repartira une fois le carrefour passé. */
  private exit(car: Car): number {
    return this.link(car.to, car.next).crossing ? car.next : car.to
  }

  /** Position et direction, virages arrondis. */
  place(car: Car): { x: number; y: number; angle: number } {
    const { nodes } = this.roads
    const [a, b] = [nodes[car.from]!, nodes[car.to]!]
    const long = this.long(car.from, car.to)
    const way = { x: (b.x - a.x) / long, y: (b.y - a.y) / long }
    const bend = (n: number, into: { x: number; y: number }, out: { x: number; y: number }, r: number, t: number) => {
      const node = nodes[n]!
      const [p, q] = [{ x: node.x - into.x * r, y: node.y - into.y * r }, { x: node.x + out.x * r, y: node.y + out.y * r }]
      const [u, v, w] = [(1 - t) ** 2, 2 * t * (1 - t), t * t]
      return { x: u * p.x + v * node.x + w * q.x, y: u * p.y + v * node.y + w * q.y, angle: Math.atan2((1 - t) * (node.y - p.y) + t * (q.y - node.y), (1 - t) * (node.x - p.x) + t * (q.x - node.x)) }
    }
    const toward = (from: number, to: number) => {
      const [p, q, l] = [nodes[from]!, nodes[to]!, this.long(from, to)]
      return { x: (q.x - p.x) / l, y: (q.y - p.y) / l }
    }
    const r1 = Math.min(TURN, long / 2, this.long(car.to, car.next) / 2)
    if (long - car.at < r1) return bend(car.to, way, toward(car.to, car.next), r1, 0.5 - (long - car.at) / r1 / 2)
    if (car.before !== car.from) {
      const r0 = Math.min(TURN, long / 2, this.long(car.before, car.from) / 2)
      if (car.at < r0) return bend(car.from, toward(car.before, car.from), way, r0, 0.5 + car.at / r0 / 2)
    }
    return { x: a.x + way.x * car.at, y: a.y + way.y * car.at, angle: Math.atan2(way.y, way.x) }
  }
}
