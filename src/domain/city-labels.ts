/** Noms affichés de la ville. Le jeu lui-même est dans planning/city*.ts. */
import type { BuildingId, ContractKind, DayGrade, DecorId, GoodId, ModEffect, SteamMode, WorkId } from './schema'

export const buildingLabels: Record<BuildingId, { name: string; plural: string; role: string }> = {
  immeuble: { name: 'Immeuble', plural: 'immeubles', role: 'Loge des habitants. Ils paient, ils travaillent, ils mangent.' },
  etable: { name: 'Étable', plural: 'étables', role: 'Produit les vivres : un par habitant et par jour.' },
  fonderie: { name: 'Fonderie', plural: 'fonderies', role: 'Coule le métal. Sa fumée gêne les immeubles du quartier.' },
  gare: { name: 'Gare', plural: 'gares', role: 'Achète et vend du métal et des vivres. Attire des habitants.' },
  chaudiere: { name: 'Chaufferie', plural: 'chaufferies', role: 'Tire plus de vapeur de chaque minute de travail. Elle fume.' },
  entrepot: { name: 'Entrepôt', plural: 'entrepôts', role: 'Garde plus de réserves et accélère les machines du quartier.' },
  parc: { name: 'Parc', plural: 'parcs', role: 'Avale la fumée du quartier et rend la ville agréable.' },
  atelier: { name: 'Atelier', plural: 'ateliers', role: 'Répare chaque nuit les machines les plus usées.' },
  marche: { name: 'Marché', plural: 'marchés', role: 'Rapporte des pièces, s’il y a assez d’habitants.' },
}
export const workLabels: Record<WorkId, { name: string; role: string }> = {
  rues: { name: 'Pavés', role: 'Des rues plus belles, partout.' },
  lampes: { name: 'Lampadaires', role: 'La ville s’éclaire la nuit.' },
  arbres: { name: 'Arbres', role: 'Un peu de vert entre les machines.' },
  train: { name: 'Train', role: 'Un train plus long : la gare échange davantage.' },
  monument: { name: 'Tour de l’horloge', role: 'Plus de pièces chaque jour. Chaque niveau la rend plus haute.' },
}
/** Un nom tous les trois niveaux de la ville. */
const rankNames = ['Hameau', 'Village', 'Bourg', 'Petite ville', 'Ville', 'Grande ville', 'Cité', 'Métropole', 'Capitale'] as const
export const rankName = (rank: number) => rankNames[Math.min(rankNames.length - 1, Math.floor((rank - 1) / 3))]!
export const decorLabels: Record<DecorId, string> = {
  banc: 'Bancs de cuivre', fanion: 'Fanions', parterre: 'Parterres', horloge: 'Horloge de rue', haie: 'Haies taillées', etal: 'Étals',
  fontaine: 'Fontaine', kiosque: 'Kiosque à musique', automate: 'Automate', bassin: 'Bassin', verger: 'Verger', oiseaux: 'Oiseaux mécaniques',
  dirigeable: 'Dirigeable', feux: 'Feux d’artifice', neige: 'Neige', aurore: 'Aurore',
}
export const goodLabels: Record<GoodId, string> = { metal: 'Métal', vivres: 'Vivres' }
export const modeLabels: Record<SteamMode, string> = { priorite: 'D’abord', normal: 'Normal', arret: 'Arrêt' }
export const contractLabels: Record<ContractKind, (target: number) => string> = {
  metal: (n) => `Produire ${n} de métal`,
  vivres: (n) => `Produire ${n} vivres`,
  habitants: (n) => `Accueillir ${n} habitants`,
  quotas: (n) => (n > 1 ? `Tenir ${n} quotas` : 'Tenir un quota'),
  chantiers: (n) => `Finir ${n} chantiers`,
}
export const tierLabels = ['Prudent', 'Solide', 'Ambitieux'] as const
export const modLabels: Record<ModEffect, string> = { vapeur: 'vapeur', metal: 'métal', vivres: 'vivres', pieces: 'pièces', arrivees: 'arrivées' }
export const gradeLabels: Record<DayGrade, string> = { bonne: 'Bonne journée', faible: 'Journée trop courte', vide: 'Aucun travail noté', calme: 'Journée calme' }
