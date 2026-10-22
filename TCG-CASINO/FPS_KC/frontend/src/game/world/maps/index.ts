import type { MapDef, MapId } from '../mapTypes';
import { DEPOT } from './depot';
import { EPSI_NANTES } from './epsiNantes';
import { BATTLE_ROYALE } from './battleRoyale';
import { NANTES_CHATEAU } from './nantesChateau';
import { RANGE } from './range';

export const MAP_LIST: readonly MapDef[] = [EPSI_NANTES, NANTES_CHATEAU, BATTLE_ROYALE, DEPOT, RANGE];

export function getMap(id: MapId): MapDef {
  return MAP_LIST.find((m) => m.id === id) ?? EPSI_NANTES;
}
