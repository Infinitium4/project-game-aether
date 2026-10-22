import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { NET_ARENA } from '../world/maps/netArena';
import { Loot } from './Loot';
import { NET_CHEST_SPOTS, netChestWeapon } from './netChests';
import type { LootWeapon } from './weaponCatalog';

describe('ramassage manuel', () => {
  it('ouvre un coffre avec E puis ramasse l\'arme tombée avec E', () => {
    const loot = new Loot(new THREE.Scene(), 'realistic', NET_ARENA, [], {
      spots: NET_CHEST_SPOTS,
      manualPickup: true,
      drinks: false,
      roll: (i) => netChestWeapon('m', i),
    });
    const spot = NET_CHEST_SPOTS[0]!;
    // le joueur se tient devant le coffre, face à lui
    const dist = 1.5;
    const yaw = spot.yaw;
    const player = { x: spot.x + Math.sin(spot.yaw) * dist, y: 0, z: spot.z + Math.cos(spot.yaw) * dist, yaw };
    const got: LootWeapon[] = [];
    const events = { onWeapon: (w: LootWeapon) => got.push(w), onDrink: () => false };

    expect(loot.update(1 / 60, player, false, true, events)).toContain('OUVRIR');
    loot.update(1 / 60, player, true, true, events);
    let prompt = '';
    let item: { x: number; z: number } | undefined;
    for (let i = 0; i < 300; i++) {
      prompt = loot.update(1 / 60, { ...player, x: 40, z: 40 }, false, true, events);
    }
    // l'arme est quelque part près du coffre : on se place dessus
    item = (loot as unknown as { items: { group: THREE.Group }[] }).items[0]!.group.position;
    const onItem = { ...player, x: item.x, z: item.z };
    prompt = loot.update(1 / 60, onItem, false, true, events);
    expect(prompt).toContain('RAMASSER');
    loot.update(1 / 60, onItem, true, true, events);
    expect(got).toHaveLength(1);
  });
});
