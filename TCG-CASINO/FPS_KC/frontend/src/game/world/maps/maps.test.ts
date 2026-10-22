import { describe, expect, it } from 'vitest';
import { overlaps, type Aabb } from '../collision';
import { solidBoxes } from '../mapTypes';
import {
  createPlayerState,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  stepPlayer,
  type MoveIntent,
} from '../../player/playerPhysics';
import { MAP_LIST } from './index';
import { EPSI_NANTES } from './epsiNantes';
import { BATTLE_ROYALE } from './battleRoyale';
import { NANTES_CHATEAU } from './nantesChateau';

const DT = 1 / 60;
const forward: MoveIntent = { forward: 1, strafe: 0, jump: false, sprint: false, yaw: 0 };

function playerBox(x: number, y: number, z: number): Aabb {
  return {
    minX: x - PLAYER_RADIUS, maxX: x + PLAYER_RADIUS,
    minY: y + 0.05, maxY: y + PLAYER_HEIGHT,
    minZ: z - PLAYER_RADIUS, maxZ: z + PLAYER_RADIUS,
  };
}

function walk(map: typeof EPSI_NANTES, x: number, y: number, z: number, intent: MoveIntent, seconds: number) {
  const boxes = solidBoxes(map);
  const s = createPlayerState(x, y, z);
  for (let i = 0; i < 5; i++) stepPlayer(s, { ...intent, forward: 0 }, DT, boxes);
  for (let i = 0; i < seconds * 60; i++) stepPlayer(s, intent, DT, boxes);
  return s;
}

describe.each(MAP_LIST.map((m) => [m.id, m] as const))('carte %s', (_id, map) => {
  const boxes = solidBoxes(map);

  it('le point d\'apparition est libre', () => {
    expect(boxes.some((b) => overlaps(playerBox(map.spawn.x, map.spawn.y, map.spawn.z), b))).toBe(false);
  });

  it('chaque cible a un sol et un volume dégagé', () => {
    for (const [x, y, z] of map.targets) {
      const blocking = boxes.filter((b) => overlaps(playerBox(x, y, z), b));
      expect(blocking, `cible (${x}, ${y}, ${z}) dans un bloc`).toHaveLength(0);
      const ground = boxes.some(
        (b) => Math.abs(b.maxY - y) < 0.02 && x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ,
      );
      expect(ground, `cible (${x}, ${y}, ${z}) sans sol`).toBe(true);
    }
  });
});

describe('campus EPSI Nantes', () => {
  it('on entre dans le hall par la porte principale', () => {
    const s = walk(EPSI_NANTES, 0, 0.01, 18, forward, 6);
    expect(s.z).toBeLessThan(2);
    expect(s.y).toBeLessThan(0.1);
  });

  it('les escaliers mènent à chaque étage (ouest et est)', () => {
    for (const x of [-20.2, 20.2]) {
      const s = walk(EPSI_NANTES, x, 0.01, 5.5, forward, 9);
      expect(s.y, `étage atteint côté x=${x}`).toBeCloseTo(8, 1);
      expect(s.z).toBeLessThan(-15);
    }
  });

  it('on ne traverse pas la façade vitrée', () => {
    const s = walk(EPSI_NANTES, 10, 0.01, 18, forward, 5);
    expect(s.z).toBeGreaterThan(7);
  });
});

describe("Nantes — château et miroir d'eau", () => {
  it("on traverse le miroir d'eau, la pelouse et la porte du château jusqu'à la cour", () => {
    const s = walk(NANTES_CHATEAU, 0, 0.01, 22, forward, 14);
    expect(s.z).toBeLessThan(-33);
    expect(s.z).toBeGreaterThan(-37);
  });

  it('la courtine du château est infranchissable', () => {
    const s = walk(NANTES_CHATEAU, 10, 0.01, -20, forward, 5);
    expect(s.z).toBeGreaterThan(-29.6);
  });

  it('on ne marche pas à travers la rame de tram', () => {
    const s = walk(NANTES_CHATEAU, 18, 0.01, 2, forward, 4);
    expect(s.z).toBeGreaterThan(-2.4);
  });
});

describe('Grande Plaine — battle royale', () => {
  it("fait environ 180 m de côté (dix joueurs) avec des tables d'armes", () => {
    expect(BATTLE_ROYALE.halfX * 2).toBeGreaterThanOrEqual(170);
    expect(BATTLE_ROYALE.halfX * 2).toBeLessThanOrEqual(190);
    expect(BATTLE_ROYALE.weaponRacks!.length).toBeGreaterThanOrEqual(6);
  });

  it("on gravit la colline radio jusqu'à son sommet", () => {
    const s = walk(BATTLE_ROYALE, 0, 0.01, -42, forward, 7);
    expect(s.y).toBeGreaterThan(4);
  });

  it('on monte sur le plateau du fort par la rampe est', () => {
    const s = walk(BATTLE_ROYALE, 87, 0.01, -55, { ...forward, yaw: Math.PI / 2 }, 6);
    expect(s.y).toBeCloseTo(3.2, 1);
  });

  it("on atteint la plateforme d'un mirador par l'escalier", () => {
    const s = walk(BATTLE_ROYALE, 22, 0.01, -32, forward, 5);
    expect(s.y).toBeCloseTo(6, 1);
  });

  it('les falaises de bordure sont infranchissables', () => {
    const s = walk(BATTLE_ROYALE, 0, 0.01, 78, { ...forward, forward: -1 }, 8);
    expect(s.z).toBeLessThan(BATTLE_ROYALE.halfZ);
  });
});
