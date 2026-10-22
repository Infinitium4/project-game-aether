import type { Aabb } from './collision';

export type Surface =
  | 'asphalt'
  | 'concrete'
  | 'wood'
  | 'containerBlue'
  | 'containerRust'
  | 'containerGreen'
  | 'containerGrey'
  | 'glass'
  | 'facade'
  | 'tile'
  | 'wallWhite'
  | 'carpet'
  | 'dark'
  | 'grass'
  | 'hedge'
  | 'leaf'
  | 'line'
  | 'water'
  | 'stone'
  | 'cobble'
  | 'basin'
  | 'rampart'
  | 'slate';

export interface ArenaBlock {
  box: Aabb;
  surface: Surface;
  /** `false` = décor : rendu mais ni collision ni obstacle au joueur (défaut : plein). */
  solid?: boolean;
}

/** Pieds d'une cible d'entraînement : [x, y, z]. */
export type TargetSpot = readonly [number, number, number];

export type MapId = 'depot' | 'epsi-nantes' | 'nantes-chateau' | 'battle-royale' | 'range' | 'net-arena';

export interface MapDef {
  id: MapId;
  name: string;
  description: string;
  /** demi-dimensions de la zone de jeu (emprise de l'ombre du soleil) */
  halfX: number;
  halfZ: number;
  blocks: readonly ArenaBlock[];
  targets: readonly TargetSpot[];
  /** yaw 0 = regarde vers -Z */
  spawn: { x: number; y: number; z: number };
  /** tables d'armes : `y` = plan de pose des armes */
  weaponRacks?: readonly { x: number; y: number; z: number }[];
  /** renfort de lumière ambiante (cartes avec intérieurs) */
  ambientBoost?: number;
}

export function solidBoxes(map: MapDef): Aabb[] {
  return map.blocks.filter((b) => b.solid !== false).map((b) => b.box);
}
