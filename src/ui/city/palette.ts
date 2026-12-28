/** Couleurs de la Cité des machines, et matière de chacune. Elles restent dans la ville : l'application garde les siennes. */
import type { Faces, Roof } from './pen'
import type { Material } from './surfaces'

export const brick: Faces = { g: '#b5653a', d: '#87452a', t: '#cf8152' }
export const copper: Faces = { g: '#d9824f', d: '#a5552e', t: '#efa574' }
export const brass: Faces = { g: '#e2b355', d: '#b07f30', t: '#f5d487' }
export const verdigris: Faces = { g: '#4f7a74', d: '#365853', t: '#6b9a92' }
export const cream: Faces = { g: '#dcb98c', d: '#ad8558', t: '#efd6ae' }
export const iron: Faces = { g: '#4c3425', d: '#33231a', t: '#6b4a34' }
export const wood: Faces = { g: '#94522f', d: '#6c3a22', t: '#b06a40' }
export const stone: Faces = { g: '#8d7a68', d: '#6b5b4d', t: '#ab9884' }
export const glass: Faces = { g: '#bfe0c8', d: '#8fbda4', t: '#d5eddb' }
export const roofs: Record<'vert' | 'brun' | 'verre' | 'rouge', Roof> = {
  vert: { gable: '#b5653a', back: '#365853', front: '#5c8a83', edge: '#e2b355' },
  brun: { gable: '#94522f', back: '#4c3425', front: '#7a4b31', edge: '#e2b355' },
  verre: { gable: '#8fbda4', back: '#8fbda4', front: '#d5eddb', edge: '#e2b355' },
  rouge: { gable: '#dcb98c', back: '#7d2f22', front: '#b34b34', edge: '#e2b355' },
}
export const windowLit = '!#ffd27a'
export const windowDark = '#5a3424'
export const leaf = { dark: '#3f7a4d', light: '#5d9a62', trunk: '#5a3b28' }

const of = (material: Material, ...colors: string[]) => colors.map((c) => [c, material] as const)
/** Matière d'une couleur. Une couleur absente reste lisse : vitres, petits détails. */
export const materials: ReadonlyMap<string, Material> = new Map([
  ...of('brique', brick.g, brick.d, brick.t!),
  ...of('enduit', cream.g, cream.d, cream.t!, '#c79a63', '#b98a55'),
  ...of('metal', copper.g, copper.d, copper.t!, brass.g, brass.d, brass.t!, '#4f7a74'),
  ...of('tuile', '#365853', '#5c8a83', '#6b9a92', '#3f6660', '#7a4b31', '#7d2f22', '#b34b34'),
  ...of('bois', wood.g, wood.d, wood.t!, '#a8452f', '#7a5c42', '#54392a'),
  ...of('pierre', stone.g, stone.d, stone.t!, '#6b4a34', '#4c3425', '#8f7356', '#c7ab86', '#a08160', '#7d8f80', '#b89a78', '#a98b69', '#c2a684'),
  ...of('herbe', '#7f9152', '#8fa35c', '#6f9a5a', '#4c7a4a'),
  ...of('feuille', leaf.dark, leaf.light, '#4c8a5a', '#2f6343'),
  ...of('terre', '#a78862', '#b39670', '#7d6750', '#d3b98c', '#9a7d60'),
  ...of('pave', '#a68a6b', '#ab8f70', '#b39877'),
  ...of('route', '#5d534c', '#5f5751', '#5a5652', '#504e4c'),
])
/** Verre : on voit au travers, et le ciel s'y reflète. */
export const glazing: ReadonlySet<string> = new Set([glass.g, glass.d, glass.t!, '#cfeed8', '#a5d0b8'])
