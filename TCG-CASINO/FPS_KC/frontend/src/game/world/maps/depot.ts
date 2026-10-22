import { boxFromCenter } from '../collision';
import type { ArenaBlock, MapDef, Surface } from '../mapTypes';

const HALF = 30;
const WALL_HEIGHT = 6;
const WALL_THICKNESS = 2;

function block(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, surface: Surface): ArenaBlock {
  return { box: boxFromCenter(cx, cy, cz, sx, sy, sz), surface };
}

/** Escalier : 6 marches de 0,4 m (franchissables en marchant), jusqu'à la plateforme. */
function stairs(): ArenaBlock[] {
  const out: ArenaBlock[] = [];
  for (let i = 1; i <= 6; i++) {
    const top = 0.4 * i;
    out.push(block(-4, top / 2, -19 + 0.9 * (6 - i) + 0.45, 3, top, 0.9, 'concrete'));
  }
  return out;
}

/** Dépôt de conteneurs. Les couvertures basses (≤ 1 m) sont franchissables en sautant. */
export const DEPOT: MapDef = {
  id: 'depot',
  name: 'Dépôt de conteneurs',
  description: 'Arène compacte : conteneurs, barrières béton, plateforme de chargement.',
  halfX: HALF,
  halfZ: HALF,
  spawn: { x: 0, y: 0.01, z: 20 },
  blocks: [
    block(0, -1, 0, HALF * 2 + 4, 2, HALF * 2 + 4, 'asphalt'),
    block(0, WALL_HEIGHT / 2, -HALF - 1, HALF * 2 + 4, WALL_HEIGHT, WALL_THICKNESS, 'concrete'),
    block(0, WALL_HEIGHT / 2, HALF + 1, HALF * 2 + 4, WALL_HEIGHT, WALL_THICKNESS, 'concrete'),
    block(-HALF - 1, WALL_HEIGHT / 2, 0, WALL_THICKNESS, WALL_HEIGHT, HALF * 2 + 4, 'concrete'),
    block(HALF + 1, WALL_HEIGHT / 2, 0, WALL_THICKNESS, WALL_HEIGHT, HALF * 2 + 4, 'concrete'),
    block(-10, 1.3, -4, 2.4, 2.6, 12, 'containerBlue'),
    block(10, 1.3, -4, 2.4, 2.6, 12, 'containerRust'),
    block(0, 1.3, -10, 12, 2.6, 2.4, 'containerGreen'),
    block(-16, 1.3, 14, 12, 2.6, 2.4, 'containerRust'),
    block(16, 1.3, 14, 12, 2.6, 2.4, 'containerGrey'),
    block(-3, 0.4, 8, 3, 0.8, 0.6, 'concrete'),
    block(3, 0.4, 8, 3, 0.8, 0.6, 'concrete'),
    block(0, 0.5, 15, 1.2, 1, 1.2, 'wood'),
    block(1.3, 0.5, 15.4, 1.2, 1, 1.2, 'wood'),
    block(0.6, 1.5, 15.2, 1.2, 1, 1.2, 'wood'),
    block(-8, 0.5, 20, 1.2, 1, 1.2, 'wood'),
    block(8, 0.5, 22, 1.2, 1, 1.2, 'wood'),
    block(0, 2.5, -22, 14, 0.6, 6, 'concrete'),
    ...stairs(),
  ],
  targets: [
    [-6, 0, -14],
    [6, 0, -14],
    [0, 2.8, -22],
    [-18, 0, 0],
    [18, 0, 0],
    [-6, 0, 24],
    [6, 0, 26],
    [0, 0, 28],
  ],
};
