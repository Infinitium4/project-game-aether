import { boxFromCenter } from '../collision';
import type { ArenaBlock, MapDef, Surface, TargetSpot } from '../mapTypes';

const HALF_X = 18;
const HALF_Z = 48;
const LANES = 5;
const LANE_W = (HALF_X * 2) / LANES;
/** ligne de tir : z croissant = derrière le tireur, cibles vers -Z */
const BOOTH_Z0 = 36;
const BOOTH_Z1 = 40;
const PLATFORM_H = 0.12;
const BENCH_H = 1;

function block(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, surface: Surface, solid = true): ArenaBlock {
  return { box: boxFromCenter(cx, cy, cz, sx, sy, sz), surface, solid };
}

const laneX = (i: number): number => -HALF_X + LANE_W * (i + 0.5);

function booths(): ArenaBlock[] {
  const out: ArenaBlock[] = [];
  const zc = (BOOTH_Z0 + BOOTH_Z1) / 2;
  const depth = BOOTH_Z1 - BOOTH_Z0;
  for (let i = 0; i <= LANES; i++) {
    const x = -HALF_X + LANE_W * i;
    if (i > 0 && i < LANES) out.push(block(x, PLATFORM_H + 1.1, zc, 0.15, 2.2, depth, 'wood'));
  }
  for (let i = 0; i < LANES; i++) {
    out.push(block(laneX(i), PLATFORM_H + BENCH_H / 2, BOOTH_Z0 + 0.4, LANE_W - 1.6, BENCH_H, 0.8, 'concrete'));
  }
  out.push(block(0, PLATFORM_H + 2.7, zc, HALF_X * 2, 0.2, depth + 1, 'dark'));
  return out;
}

/** Marquages de distance au sol (décor, sans collision). */
function markers(): ArenaBlock[] {
  return [25, 10, -10, -30].map((z) => block(0, 0.01, z, HALF_X * 2, 0.02, 0.25, 'line', false));
}

/** Tables d'armurerie : trois armes posées à plat, accessibles de part et d'autre du pas de tir. */
const RACK_Z = 43.5;
const RACK_X = 13;

function racks(): ArenaBlock[] {
  return [-RACK_X, RACK_X].flatMap((x) => [
    block(x, PLATFORM_H + 0.45, RACK_Z, 3.8, 0.9, 0.9, 'wood'),
    block(x, PLATFORM_H + 0.92, RACK_Z, 3.9, 0.04, 1, 'dark', false),
  ]);
}

const TARGET_DISTANCES = [22, 0, -22];
function targets(): TargetSpot[] {
  const out: TargetSpot[] = [];
  for (let i = 0; i < LANES; i++) {
    for (const z of TARGET_DISTANCES) out.push([laneX(i), 0, z]);
    if (i % 2 === 1) out.push([laneX(i), 0, -42]);
  }
  return out;
}

/** Champ de tir : 5 couloirs avec cibles à 14, 36, 58 et 78 m, et deux tables d'armes. */
export const RANGE: MapDef = {
  id: 'range',
  name: 'Champ de tir',
  description: '5 couloirs, cibles de 14 à 78 m, tables d\'armes (pistolet, AK, fusil à pompe).',
  halfX: HALF_X + 2,
  halfZ: HALF_Z + 2,
  spawn: { x: 0, y: PLATFORM_H + 0.01, z: 44 },
  weaponRacks: [-RACK_X, RACK_X].map((x) => ({ x, y: PLATFORM_H + 0.94, z: RACK_Z })),
  blocks: [
    block(0, -1, 0, HALF_X * 2 + 4, 2, HALF_Z * 2 + 4, 'grass'),
    block(0, PLATFORM_H / 2, 41, HALF_X * 2, PLATFORM_H, 14, 'concrete'),
    block(0, 3, -HALF_Z - 1, HALF_X * 2 + 4, 6, 2, 'hedge'),
    block(0, 1.5, HALF_Z + 1, HALF_X * 2 + 4, 3, 2, 'concrete'),
    block(-HALF_X - 1, 1.5, 0, 2, 3, HALF_Z * 2 + 4, 'hedge'),
    block(HALF_X + 1, 1.5, 0, 2, 3, HALF_Z * 2 + 4, 'hedge'),
    ...booths(),
    ...racks(),
    ...markers(),
  ],
  targets: targets(),
};
