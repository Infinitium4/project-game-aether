import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPlayerState } from '../player/playerPhysics';
import { Effects } from '../vehicles/Effects';
import type { Aabb } from '../world/collision';
import { DEPLOY_HEIGHT, SkyDrop } from './SkyDrop';

const floor: Aabb = { minX: -160, maxX: 160, minY: -5, maxY: 0, minZ: -160, maxZ: 160 };

function setup() {
  const scene = new THREE.Scene();
  const drop = new SkyDrop({ scene, style: 'toon', boxes: [floor], effects: new Effects(scene, 'toon'), halfX: 160, halfZ: 160 });
  return { drop, player: createPlayerState(0, 0, 0) };
}

const idle = { forward: 0, strafe: 0, jump: false, yaw: -Math.PI / 2 };
const DT = 1 / 60;

describe('SkyDrop', () => {
  it('cinématique, roquette, saut, planeur automatique puis atterrissage', () => {
    const { drop, player } = setup();
    const seen: string[] = [];
    let glideStartHeight = -1;
    for (let i = 0; i < 60 * 200 && drop.phase !== 'landed'; i++) {
      const wasGlide = drop.phase === 'glide';
      // saute dès que le joueur est au-dessus de la carte
      const jump = drop.phase === 'ride' && player.x > -60;
      // en l'air, le joueur se retourne vers la carte (la roquette file vers +X)
      drop.update(DT, { ...idle, jump, yaw: drop.phase === 'ride' ? -Math.PI / 2 : Math.PI / 2 }, player);
      if (seen[seen.length - 1] !== drop.phase) seen.push(drop.phase);
      if (!wasGlide && drop.phase === 'glide') glideStartHeight = drop.height;
    }
    expect(seen).toEqual(['cinematic', 'ride', 'fall', 'glide', 'landed']);
    expect(glideStartHeight).toBeLessThanOrEqual(DEPLOY_HEIGHT + 4);
    expect(glideStartHeight).toBeGreaterThan(DEPLOY_HEIGHT - 12);
    expect(player.onGround).toBe(true);
    expect(drop.lost).toBe(false);
    expect(Math.abs(player.x)).toBeLessThan(160);
  });

  it('éjecte le joueur au bord de la carte s\'il ne saute pas', () => {
    const { drop, player } = setup();
    for (let i = 0; i < 60 * 40 && drop.phase !== 'fall'; i++) drop.update(DT, idle, player);
    expect(drop.phase).toBe('fall');
    expect(player.x).toBeGreaterThan(140);
  });

  it('saut dès le départ, loin de la carte : le planeur ramène quand même au sol ou signale la perte', () => {
    const { drop, player } = setup();
    for (let i = 0; i < 60 * 300 && drop.phase !== 'landed'; i++) drop.update(DT, { ...idle, jump: drop.phase === 'ride' }, player);
    expect(drop.phase).toBe('landed');
    expect(drop.lost || player.onGround).toBe(true);
  });
});
