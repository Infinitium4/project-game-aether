import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { arenaBatches } from './arenaBatches';
import { MAP_LIST } from './maps';
import { createBoxGeometry } from './surfaces';

describe('spatial arena batching', () => {
  for(const map of MAP_LIST.filter(m=>m.id!=='battle-royale')) it(`keeps ray hits and UVs on ${map.id}`, () => {
    const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
    const originals=map.blocks.map(({box})=>{
      const geometry=createBoxGeometry(box.maxX-box.minX,box.maxY-box.minY,box.maxZ-box.minZ);
      const mesh=new THREE.Mesh(geometry,material);
      mesh.position.set((box.minX+box.maxX)/2,(box.minY+box.maxY)/2,(box.minZ+box.maxZ)/2);mesh.updateMatrixWorld();return mesh;
    });
    const batches=arenaBatches(map.blocks,true),merged=batches.map(b=>new THREE.Mesh(b.geometry,material));
    merged.forEach(m=>m.updateMatrixWorld());
    if(map.blocks.length>100)expect(merged.length).toBeLessThan(map.blocks.length/2);
    const ray=new THREE.Raycaster();
    // Downward and angled rays across the map include roofs, floors and transparent windows.
    for(let x=-map.halfX+3.319;x<map.halfX;x+=12.731)for(let z=-map.halfZ+4.137;z<map.halfZ;z+=11.173) {
      for(const direction of [new THREE.Vector3(0,-1,0),new THREE.Vector3(.1,-1,.17).normalize()]) {
        ray.set(new THREE.Vector3(x,35,z),direction);
        const originalHits=ray.intersectObjects(originals,false);
        const before=originalHits[0],after=ray.intersectObjects(merged,false)[0];
        expect(!!after).toBe(!!before);
        if(before&&after) {
          expect(after.distance).toBeCloseTo(before.distance,4);
          // Existing coplanar floors can produce several equally near hits with different UVs.
          expect(originalHits.some(hit=>Math.abs(hit.distance-before.distance)<1e-4 && after.uv!.distanceTo(hit.uv!)<1e-4)).toBe(true);
        }
      }
    }
    const windows=batches.filter(b=>b.surface==='glass');
    expect(windows.length).toBe(map.blocks.filter(b=>b.surface==='glass').length);
    originals.forEach(m=>m.geometry.dispose());batches.forEach(b=>{b.geometry.dispose();b.hull?.dispose();});material.dispose();
  });
});
