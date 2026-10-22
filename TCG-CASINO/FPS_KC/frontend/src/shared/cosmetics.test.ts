import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { COSMETICS, cosmetic, unlockedTier } from './cosmetics';
import { createCosmeticModel } from '../game/player/CosmeticModel';

describe('original cosmetic catalog and models', () => {
  it('has reachable, distinct rewards with a valid free starter', () => {
    expect(new Set(COSMETICS.skins.map(s=>s.id)).size).toBe(7);
    expect(COSMETICS.tiers.map(t=>t.tier)).toEqual(Array.from({length:12},(_,i)=>i+1));
    expect(COSMETICS.tiers.filter(t=>t.skin_id).map(t=>cosmetic(t.skin_id!).id)).toEqual(['volt','bastion','ronin','solar']);
    expect([unlockedTier(0),unlockedTier(499),unlockedTier(500),unlockedTier(5500),unlockedTier(999999)]).toEqual([1,1,2,12,12]);
    expect(cosmetic('unknown').id).toBe('scout');
  });
  it('models every silhouette with finite geometry, animated legs and consistent height', () => {
    const signatures: string[]=[];
    for(const skin of COSMETICS.skins) {
      const model=createCosmeticModel(skin.id);
      expect(model.legs.length).toBe(2);
      const parts: string[]=[];
      model.root.traverse(object=>{
        if(object instanceof THREE.Mesh) {
          const position=object.geometry.getAttribute('position');
          expect(Array.from(position.array).every(Number.isFinite)).toBe(true);
          parts.push(object.geometry.type+':'+position.count);
        }
      });
      signatures.push(parts.join(','));
      const bounds=new THREE.Box3().setFromObject(model.root);
      expect(bounds.max.y).toBeGreaterThan(1.9);
      expect(bounds.max.y).toBeLessThan(2.4);
      expect(bounds.min.y).toBeGreaterThan(-0.01);
      model.dispose();
    }
    expect(new Set(signatures).size).toBe(COSMETICS.skins.length);
  });
});
