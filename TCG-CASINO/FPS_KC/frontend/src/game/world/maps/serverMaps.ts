import type { MapId } from '../mapTypes';

/**
 * Cartes disponibles. Le snapshot fournit la carte choisie ; le calcul par identifiant
 * reste un repli déterministe identique au serveur lorsqu’aucune carte n’est fournie.
 */
export const NET_MAP_IDS = ['epsi-nantes', 'nantes-chateau', 'depot', 'range'] as const satisfies readonly MapId[];

export function netMapId(matchId: string): MapId {
  const n = parseInt(matchId.replace(/-/g, '').slice(0, 8), 16);
  return NET_MAP_IDS[(Number.isFinite(n) ? n : 0) % NET_MAP_IDS.length]!;
}
