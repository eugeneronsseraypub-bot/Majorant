/**
 * Décisions du jour : une situation, deux ou trois réponses, et le prix de chacune annoncé d'avance.
 * Rien n'arrive si l'étudiant ne répond pas. Fonctions pures.
 */
import type { ISODate } from '../domain/dates'
import type { CityState, ModEffect } from '../domain/schema'
import { randomFrom } from './city-random'

export interface Effect {
  coins?: number
  metal?: number
  vivres?: number
  people?: number
  trust?: number
  /** Usure ajoutée à toutes les machines ; négative si elles sont soignées. */
  wear?: number
  mod?: { effect: ModEffect; factor: number; days: number }
}
interface Option {
  label: string
  effect: Effect
}
export interface Card {
  id: string
  title: string
  text: string
  options: Option[]
}
interface Draft extends Omit<Card, 'options'> {
  /** Absent : possible à tout moment. */
  when?: (s: CityState) => boolean
  /** Les pièces, le métal et les vivres suivent la taille de la ville. */
  options: Option[]
}

const has = (kind: CityState['plots'][number]['kind']) => (s: CityState) => s.plots.some((p) => p.kind === kind)
const mod = (effect: ModEffect, factor: number, days: number) => ({ effect, factor, days })

const drafts: Draft[] = [
  { id: 'cirque', title: 'Un cirque mécanique', text: 'Une troupe d’automates demande la grande place pour trois jours.', options: [
    { label: 'Les accueillir', effect: { coins: -120, trust: 6 } },
    { label: 'Leur louer la place', effect: { coins: 160, trust: -2 } },
  ] },
  { id: 'inventeur', title: 'L’inventeur du grenier', text: 'Il jure que son régulateur tirera plus de vapeur du même charbon. Il lui faut du métal.', options: [
    { label: 'Financer l’essai', effect: { metal: -15, mod: mod('vapeur', 1.2, 4) } },
    { label: 'Racheter son plan', effect: { coins: -150, mod: mod('metal', 1.2, 3) } },
    { label: 'Refuser', effect: {} },
  ] },
  { id: 'cadences', title: 'Une grosse commande', text: 'Un acheteur paie d’avance si les fonderies forcent l’allure cette semaine.', when: has('fonderie'), options: [
    { label: 'Forcer l’allure', effect: { mod: mod('metal', 1.4, 3), wear: 15, trust: -3 } },
    { label: 'Garder le rythme', effect: { trust: 3 } },
  ] },
  { id: 'greve', title: 'Les ouvriers posent leurs outils', text: 'Ils demandent une meilleure paie, et la foule écoute.', when: (s) => s.trust < 50, options: [
    { label: 'Augmenter la paie', effect: { coins: -260, trust: 10 } },
    { label: 'Offrir un banquet', effect: { vivres: -20, trust: 6 } },
    { label: 'Tenir bon', effect: { trust: -5, mod: mod('metal', 0.7, 2) } },
  ] },
  { id: 'voyageurs', title: 'Des voyageurs sans toit', text: 'Une famille d’horlogers est bloquée ici. Elle propose de rester.', options: [
    { label: 'Les loger', effect: { people: 4, vivres: -8 } },
    { label: 'Payer leur billet', effect: { coins: -80, trust: 3 } },
    { label: 'Les laisser repartir', effect: { trust: -2 } },
  ] },
  { id: 'brouillard', title: 'Brouillard sur les rails', text: 'Le chef de gare propose d’allumer des feux le long de la voie.', when: has('gare'), options: [
    { label: 'Allumer les feux', effect: { coins: -100, trust: 3 } },
    { label: 'Ralentir les trains', effect: { mod: mod('arrivees', 0.5, 3) } },
  ] },
  { id: 'recolte', title: 'Une récolte trop grosse', text: 'L’étable a plus de lait et de grain que de bras.', when: has('etable'), options: [
    { label: 'Payer des renforts', effect: { coins: -90, vivres: 35 } },
    { label: 'Vendre sur pied', effect: { coins: 130 } },
    { label: 'Tout distribuer', effect: { trust: 6 } },
  ] },
  { id: 'rats', title: 'Des rats au grenier', text: 'Une partie des réserves est menacée. Il faut agir ce soir.', when: (s) => s.vivres > 40, options: [
    { label: 'Payer le dératiseur', effect: { coins: -110 } },
    { label: 'Sacrifier un sac', effect: { vivres: -25 } },
    { label: 'Lâcher les chats', effect: { trust: -4 } },
  ] },
  { id: 'journal', title: 'La gazette veut une promesse', text: 'Tu peux annoncer un grand chantier, ou rester prudent.', options: [
    { label: 'Annoncer en grand', effect: { trust: 7, coins: -140 } },
    { label: 'Rester prudent', effect: { trust: 1 } },
  ] },
  { id: 'fuite', title: 'Une conduite qui siffle', text: 'La vapeur s’échappe sous la grande rue.', options: [
    { label: 'Souder ce soir', effect: { metal: -10 } },
    { label: 'Couper la conduite', effect: { mod: mod('vapeur', 0.85, 2) } },
  ] },
  { id: 'concours', title: 'Le concours des machines', text: 'La ville voisine organise un concours. Le vainqueur attire du monde.', when: has('fonderie'), options: [
    { label: 'Envoyer une machine', effect: { metal: -20, trust: 4, mod: mod('arrivees', 2, 3) } },
    { label: 'Regarder de loin', effect: {} },
  ] },
  { id: 'impot', title: 'Les caisses ou le cœur', text: 'Le trésorier veut une taxe d’un soir. Les habitants, une nuit de fête.', options: [
    { label: 'Lever la taxe', effect: { coins: 240, trust: -6 } },
    { label: 'Donner la fête', effect: { coins: -130, trust: 7 } },
  ] },
  { id: 'ferraille', title: 'Une épave à vendre', text: 'Une vieille locomotive rouille à l’entrée de la ville.', options: [
    { label: 'La fondre', effect: { coins: -100, metal: 25 } },
    { label: 'La restaurer', effect: { coins: -180, trust: 8 } },
    { label: 'La laisser', effect: {} },
  ] },
  { id: 'revision', title: 'La grande révision', text: 'La cheffe d’atelier demande une journée pour tout resserrer.', when: (s) => s.plots.some((p) => p.wear > 45), options: [
    { label: 'Lui donner la journée', effect: { wear: -25, mod: mod('metal', 0.6, 1) } },
    { label: 'Payer des heures de nuit', effect: { coins: -200, wear: -25 } },
    { label: 'Plus tard', effect: {} },
  ] },
  { id: 'orphelins', title: 'L’école des mécaniciens', text: 'Des jeunes veulent apprendre le métier. Il faut des bancs et des outils.', options: [
    { label: 'Ouvrir l’école', effect: { coins: -160, metal: -8, mod: mod('metal', 1.15, 7) } },
    { label: 'Les placer aux champs', effect: { mod: mod('vivres', 1.2, 3) } },
  ] },
  { id: 'marchand', title: 'Un marchand pressé', text: 'Il part à l’aube et prend tout le métal que tu veux bien céder.', when: (s) => s.metal > 35, options: [
    { label: 'Lui vendre 30 barres', effect: { metal: -30, coins: 620 } },
    { label: 'Garder le métal', effect: {} },
  ] },
  { id: 'chomage', title: 'Des bras sans emploi', text: 'Trop d’habitants attendent devant les ateliers fermés.', when: (s) => s.people > 24 && s.trust < 65, options: [
    { label: 'Lancer un chantier', effect: { coins: -170, trust: 8 } },
    { label: 'Les laisser partir', effect: { people: -4, trust: -1 } },
  ] },
  { id: 'gel', title: 'Nuit de gel', text: 'Le froid mord les tuyaux. On peut chauffer plus, ou protéger les machines.', options: [
    { label: 'Chauffer les maisons', effect: { coins: -90, trust: 5 } },
    { label: 'Protéger les machines', effect: { wear: -8, trust: -2 } },
  ] },
  { id: 'dirigeable', title: 'Un dirigeable en détresse', text: 'Il peut se poser ici, si tu lui donnes de quoi repartir.', options: [
    { label: 'Le réparer', effect: { metal: -12, coins: 220 } },
    { label: 'Offrir la réparation', effect: { metal: -12, trust: 6, people: 2 } },
    { label: 'Le guider ailleurs', effect: { trust: -2 } },
  ] },
  { id: 'horloge', title: 'L’horloge retarde', text: 'Toute la ville vit avec sept minutes de retard. Certains s’y sont habitués.', options: [
    { label: 'La remettre à l’heure', effect: { coins: -70, mod: mod('pieces', 1.15, 3) } },
    { label: 'Garder les sept minutes', effect: { trust: 3 } },
  ] },
  { id: 'fumee', title: 'Un voile sur le linge', text: 'Les habitants se plaignent de la suie. Les fonderies peuvent ralentir.', when: has('fonderie'), options: [
    { label: 'Ralentir deux jours', effect: { trust: 6, mod: mod('metal', 0.75, 2) } },
    { label: 'Poser des filtres', effect: { metal: -14, trust: 5 } },
    { label: 'Continuer', effect: { trust: -4 } },
  ] },
  { id: 'theatre', title: 'Le théâtre à vapeur', text: 'La scène tournante est prête. Il manque un mécène.', options: [
    { label: 'Payer la première', effect: { coins: -190, trust: 8 } },
    { label: 'Vendre des places chères', effect: { coins: 140, trust: -2 } },
  ] },
  { id: 'foire', title: 'La foire aux engrenages', text: 'Elle remplit la ville, et vide les réserves.', options: [
    { label: 'Ouvrir la foire', effect: { vivres: -22, coins: 280 } },
    { label: 'La reporter', effect: { trust: -1 } },
  ] },
  { id: 'medecin', title: 'Une doctoresse de passage', text: 'Elle accepte de soigner la ville contre un logement et des vivres.', options: [
    { label: 'L’installer', effect: { vivres: -15, trust: 6, people: 1 } },
    { label: 'La payer à la visite', effect: { coins: -130, trust: 5 } },
    { label: 'Décliner', effect: { trust: -2 } },
  ] },
  { id: 'mine', title: 'Un filon sous la colline', text: 'Il faut choisir entre creuser vite et creuser bien.', options: [
    { label: 'Creuser vite', effect: { metal: 28, trust: -5 } },
    { label: 'Creuser bien', effect: { coins: -140, metal: 24 } },
  ] },
  { id: 'charbon', title: 'Le charbon baisse', text: 'Un convoi peut livrer ce soir, au prix fort.', options: [
    { label: 'Payer le convoi', effect: { coins: -150, mod: mod('vapeur', 1.15, 3) } },
    { label: 'Brûler du bois', effect: { trust: -2 } },
  ] },
  { id: 'lettre', title: 'Une lettre anonyme', text: '« Le trésorier compte mal. » Les livres semblent justes, à première vue.', options: [
    { label: 'Vérifier les comptes', effect: { trust: 3, mod: mod('pieces', 0.9, 1) } },
    { label: 'Lui faire confiance', effect: { coins: 60 } },
  ] },
  { id: 'course', title: 'La course des locomotives', text: 'Les mécaniciens rêvent d’un départ à minuit.', when: has('gare'), options: [
    { label: 'Donner le départ', effect: { trust: 7, wear: 8 } },
    { label: 'Vendre les paris', effect: { coins: 200, trust: 1, wear: 8 } },
    { label: 'Interdire la course', effect: { trust: -3 } },
  ] },
  { id: 'architecte', title: 'Une architecte sans chantier', text: 'Elle dessine des façades pour presque rien, tant qu’on la laisse faire.', options: [
    { label: 'Lui donner une rue', effect: { coins: -100, trust: 5 } },
    { label: 'Lui faire dessiner des étals', effect: { coins: -60, mod: mod('pieces', 1.1, 4) } },
    { label: 'Pas cette année', effect: {} },
  ] },
  { id: 'incendie', title: 'Une étincelle de trop', text: 'Un feu a pris près des réserves. Les pompes ne suffiront pas pour tout.', when: (s) => s.metal > 20 && s.vivres > 20, options: [
    { label: 'Sauver les vivres', effect: { metal: -14, trust: 4 } },
    { label: 'Sauver le métal', effect: { vivres: -20 } },
  ] },
  { id: 'ambassade', title: 'Une ville veut s’allier', text: 'Elle offre du grain contre du métal, ou l’inverse.', options: [
    { label: 'Donner du métal', effect: { metal: -18, vivres: 45 } },
    { label: 'Donner du grain', effect: { vivres: -35, metal: 22 } },
    { label: 'Signer sans échange', effect: { trust: 2 } },
  ] },
  { id: 'penurie', title: 'Les étals se vident', text: 'On murmure que les vivres ne tiendront pas la semaine.', when: (s) => s.vivres < s.people * 1.5, options: [
    { label: 'Acheter en urgence', effect: { coins: -220, vivres: 40 } },
    { label: 'Rationner', effect: { trust: -5, vivres: 12 } },
  ] },
  { id: 'elan', title: 'La ville chante', text: 'On te porte en triomphe. C’est le moment de demander un effort, ou de dire merci.', when: (s) => s.trust > 78, options: [
    { label: 'Demander un effort', effect: { trust: -6, mod: mod('metal', 1.35, 3) } },
    { label: 'Ouvrir les portes', effect: { mod: mod('arrivees', 2, 4) } },
    { label: 'Dire merci', effect: { trust: 3 } },
  ] },
]

const round = (n: number, step: number) => Math.round(n / step) * step
/** Une grande ville joue avec de plus grands nombres. */
function scaled(effect: Effect, people: number): Effect {
  const k = 1 + people / 60
  return {
    ...effect,
    ...(effect.coins && { coins: round(effect.coins * k, 10) }),
    ...(effect.metal && { metal: Math.round(effect.metal * k) }),
    ...(effect.vivres && { vivres: Math.round(effect.vivres * k) }),
    ...(effect.people && { people: Math.round(effect.people * k) }),
  }
}

/** Avant de revoir une carte, il en passe au moins autant d'autres. */
export const CARD_MEMORY = 16

/** Carte du jour, choisie parmi celles qui collent à l'état de la ville. */
export function drawCard(date: ISODate, state: CityState): string | null {
  const possible = drafts.filter((c) => !state.seen.includes(c.id) && (c.when?.(state) ?? true))
  if (possible.length === 0) return null
  const random = randomFrom(`decision:${date}`)
  // Une situation qui parle de la ville passe devant une histoire générale, deux fois sur trois.
  const apt = possible.filter((c) => c.when)
  const pool = apt.length > 0 && random() < 0.66 ? apt : possible
  return pool[Math.floor(random() * pool.length)]!.id
}

export function cardOf(id: string, people: number): Card | null {
  const draft = drafts.find((c) => c.id === id)
  return draft ? { id, title: draft.title, text: draft.text, options: draft.options.map((o) => ({ label: o.label, effect: scaled(o.effect, people) })) } : null
}
export const cardCount = drafts.length
