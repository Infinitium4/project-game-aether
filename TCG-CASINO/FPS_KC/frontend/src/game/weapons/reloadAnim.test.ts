import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createReloadRig } from './reloadAnim';
import type { WeaponId } from './weaponModels';

describe.each(['pistol', 'ak'] as WeaponId[])('rechargement au chargeur : %s', (id) => {
  const hand = new THREE.Object3D();
  const mag = new THREE.Object3D();
  const rig = createReloadRig(id, mag, hand);

  it('le chargeur est exactement emmanché à la fin de l\'insertion et ensuite', () => {
    for (const p of [0.7, 0.75, 0.8, 0.9, 0.99]) {
      rig.update(p);
      expect(mag.position.length(), `p=${p}`).toBeLessThan(1e-6);
      expect(mag.visible).toBe(true);
    }
  });

  it('le geste est continu : pas de saut de la main ni du chargeur entre deux instants', () => {
    const N = 400;
    let prevHand = new THREE.Vector3();
    let prevMag = new THREE.Vector3();
    let prevVisible = true;
    let maxHand = 0;
    let maxMag = 0;
    for (let i = 0; i <= N; i++) {
      const p = Math.min(0.999, i / N);
      rig.update(p);
      if (i > 0) maxHand = Math.max(maxHand, hand.position.distanceTo(prevHand));
      // le chargeur neuf apparaît à la main hors de la poche (invisible avant) : on ne compare que les images visibles
      if (i > 0 && mag.visible && prevVisible) maxMag = Math.max(maxMag, mag.position.distanceTo(prevMag));
      prevHand = hand.position.clone();
      prevMag = mag.position.clone();
      prevVisible = mag.visible;
    }
    expect(maxHand).toBeLessThan(0.03);
    expect(maxMag).toBeLessThan(0.12);
  });
});
