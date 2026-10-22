import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ArenaBlock, Surface } from './mapTypes';
import { createBoxGeometry } from './surfaces';

const CELL_SIZE = 32;
const NO_SHADOW = new Set<Surface>(['asphalt', 'glass', 'grass', 'line', 'water', 'cobble', 'basin']);
const TRANSPARENT = new Set<Surface>(['glass', 'water', 'basin']);
export interface ArenaBatch { surface: Surface; castShadow: boolean; geometry: THREE.BufferGeometry; hull: THREE.BufferGeometry | null }

/** Keep spatial culling, original UVs and per-window transparent sorting while batching opaque boxes. */
export function arenaBatches(blocks: readonly ArenaBlock[], outlines: boolean): ArenaBatch[] {
  const groups = new Map<string, { surface: Surface; castShadow: boolean; parts: THREE.BufferGeometry[]; hulls: THREE.BufferGeometry[] }>();
  blocks.forEach(({ box, surface, solid = true }, index) => {
    const sx = box.maxX-box.minX, sy = box.maxY-box.minY, sz = box.maxZ-box.minZ;
    const x = (box.minX+box.maxX)/2, y = (box.minY+box.maxY)/2, z = (box.minZ+box.maxZ)/2;
    const castShadow = !NO_SHADOW.has(surface) && sy > 0.1;
    const hull = outlines && solid && !NO_SHADOW.has(surface);
    const cell = TRANSPARENT.has(surface) ? `transparent:${index}` : `${Math.floor(x/CELL_SIZE)}:${Math.floor(z/CELL_SIZE)}`;
    const key = `${surface}:${cell}:${castShadow}:${hull}`;
    let group = groups.get(key);
    if (!group) { group = { surface, castShadow, parts: [], hulls: [] }; groups.set(key, group); }
    group.parts.push(createBoxGeometry(sx,sy,sz).translate(x,y,z));
    if (hull) group.hulls.push(new THREE.BoxGeometry(sx+0.1,sy+0.1,sz+0.1).translate(x,y,z));
  });
  const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
    if (parts.length === 1) return parts[0]!;
    const geometry = mergeGeometries(parts);
    parts.forEach(part=>part.dispose());
    if (!geometry) throw new Error('Incompatible arena geometry');
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    return geometry;
  };
  return [...groups.values()].map(group=>({ surface: group.surface, castShadow: group.castShadow, geometry: merge(group.parts), hull: group.hulls.length ? merge(group.hulls) : null }));
}
