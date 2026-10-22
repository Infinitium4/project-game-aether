import { boxFromCenter } from '../collision';
import type { ArenaBlock, MapDef, Surface } from '../mapTypes';

/** Arène du serveur : sol plat, X/Z dans [-50, 50], bases de drapeaux en X = ±35. */
const HALF = 50;

function block(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, surface: Surface, solid = true): ArenaBlock {
  return { box: boxFromCenter(cx, cy, cz, sx, sy, sz), surface, solid };
}

/**
 * Le serveur ne gère ni obstacles ni relief (sol et bords seulement) : le décor reste donc
 * strictement visuel, hors des murs d'enceinte, pour ne jamais mentir sur ce qui bloque.
 */
export const NET_ARENA: MapDef = {
  id: 'net-arena',
  name: 'Arène multijoueur',
  description: 'Arène plate du serveur : 100 m x 100 m, bases rouge et bleue.',
  halfX: HALF + 6,
  halfZ: HALF + 6,
  spawn: { x: 0, y: 0.01, z: 0 },
  targets: [],
  blocks: [
    block(0, -1, 0, HALF * 2 + 4, 2, HALF * 2 + 4, 'asphalt'),
    block(0, 2, -HALF - 1, HALF * 2 + 4, 4, 2, 'concrete'),
    block(0, 2, HALF + 1, HALF * 2 + 4, 4, 2, 'concrete'),
    block(-HALF - 1, 2, 0, 2, 4, HALF * 2 + 4, 'concrete'),
    block(HALF + 1, 2, 0, 2, 4, HALF * 2 + 4, 'concrete'),
    // marquages : ligne médiane et bases (rouge à l'ouest, bleue à l'est)
    block(0, 0.01, 0, 0.4, 0.02, HALF * 2, 'line', false),
    block(-35, 0.01, 0, 9, 0.02, 9, 'containerRust', false),
    block(35, 0.01, 0, 9, 0.02, 9, 'containerBlue', false),
  ],
};
