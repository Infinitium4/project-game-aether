import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Merge rigid parts by material while leaving animated limbs/attachments independent. */
export function batchMeshes(root: THREE.Object3D, preserve: ReadonlySet<THREE.Object3D> = new Set()): () => void {
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  const matrix = new THREE.Matrix4();
  const batches = new Map<string, { meshes: THREE.Mesh[]; material: THREE.Material }>();
  const collect = (object: THREE.Object3D) => {
    if (preserve.has(object)) return;
    if (object instanceof THREE.Mesh && !(object instanceof THREE.InstancedMesh) && !Array.isArray(object.material)) {
      // Compatible attributes and shadow flags are required for an identical rendering.
      const geometry: THREE.BufferGeometry = object.geometry;
      const attrs = Object.keys(geometry.attributes).map(key => {
        const attr = geometry.getAttribute(key);
        return `${key}:${attr.itemSize}:${attr.normalized}`;
      }).sort().join(',');
      const key = `${object.material.uuid}:${object.castShadow}:${object.receiveShadow}:${!!object.geometry.index}:${attrs}`;
      let batch = batches.get(key);
      if (!batch) { batch = { meshes: [], material: object.material }; batches.set(key, batch); }
      batch.meshes.push(object);
    }
    for (const child of object.children) collect(child);
  };
  for (const child of root.children) collect(child);
  const geometries: THREE.BufferGeometry[] = [];
  for (const { meshes, material } of batches.values()) {
    const parts = meshes.map(mesh => mesh.geometry.clone().applyMatrix4(matrix.multiplyMatrices(inverse, mesh.matrixWorld)));
    const merged = mergeGeometries(parts);
    parts.forEach(part => part.dispose());
    if (!merged) continue;
    merged.computeBoundingBox(); merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = meshes[0]!.castShadow; mesh.receiveShadow = meshes[0]!.receiveShadow;
    mesh.updateMatrix(); mesh.matrixAutoUpdate = false;
    // Detach after collecting all transforms, including nested outline meshes.
    for (const source of meshes) source.removeFromParent();
    root.add(mesh); geometries.push(merged);
  }
  return () => geometries.forEach(geometry => geometry.dispose());
}
