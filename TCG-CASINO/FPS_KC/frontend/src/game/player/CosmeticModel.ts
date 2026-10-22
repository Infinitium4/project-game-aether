import * as THREE from 'three';
import { cosmetic } from '../../shared/cosmetics';
import type { Skin } from '../../shared/profile';
import { createSkinHead } from './SkinHead';
import { batchMeshes } from '../engine/batchMeshes';

export interface CosmeticModel { root: THREE.Group; legs: THREE.Group[]; dispose(): void }
const DEFAULT_FACE: Skin = { tone: '#c58e70', hair: '#2c2330', eyes: '#557c93', hairStyle: 'short', beard: false, width: 1 };

/** Original geometry shared by the locker, lobby and remote multiplayer avatars. */
export function createCosmeticModel(id: string, face: Skin | null = null, team?: number): CosmeticModel {
  const skin = cosmetic(id), root = new THREE.Group();
  root.name = `skin:${skin.id}`;
  const geometries: THREE.BufferGeometry[] = [], materials: THREE.Material[] = [];
  const base = new THREE.MeshStandardMaterial({ color: skin.color, roughness: 0.55, metalness: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ color: '#182436', roughness: 0.72 });
  const glow = new THREE.MeshStandardMaterial({ color: skin.accent, emissive: skin.accent, emissiveIntensity: 0.65, roughness: 0.3, metalness: 0.45 });
  const visor = new THREE.MeshStandardMaterial({ color: '#0d1a29', roughness: 0.18, metalness: 0.75 });
  const band = new THREE.MeshStandardMaterial({ color: team ?? skin.accent, emissive: team ?? skin.accent, emissiveIntensity: 0.4 });
  materials.push(base, dark, glow, visor, band);
  const part = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = root) => {
    const mesh = new THREE.Mesh(geometry, material); mesh.position.set(x, y, z); mesh.castShadow = true;
    geometries.push(geometry); parent.add(mesh); return mesh;
  };
  const box = (w: number,h: number,d: number,mat: THREE.Material,x: number,y: number,z: number,parent?: THREE.Object3D) => part(new THREE.BoxGeometry(w,h,d),mat,x,y,z,parent);
  part(new THREE.CapsuleGeometry(0.25, 0.36, 4, 10), base, 0, 1.2, 0);
  box(0.37, 0.3, 0.12, dark, 0, 1.24, 0.23);
  box(0.12, 0.13, 0.03, glow, 0, 1.27, 0.31);
  box(0.48, 0.12, 0.34, dark, 0, 0.9, 0);
  const legs: THREE.Group[] = [];
  for (const side of [-1,1]) {
    const hip = new THREE.Group(); hip.position.set(side * 0.15, 0.86, 0); root.add(hip); legs.push(hip);
    part(new THREE.CapsuleGeometry(0.115, 0.43, 4, 8), dark, 0, -0.34, 0, hip);
    box(0.18, 0.18, 0.12, base, 0, -0.35, 0.11, hip);
    box(0.24, 0.17, 0.37, dark, 0, -0.69, 0.045, hip);
    const arm = part(new THREE.CapsuleGeometry(0.105, 0.38, 4, 8), base, side * 0.37, 1.13, 0);
    arm.rotation.z = side * 0.15;
    part(new THREE.SphereGeometry(0.105, 8, 8), dark, side * 0.42, 0.85, 0.02);
    box(0.15, 0.07, 0.25, band, side * 0.36, 1.35, 0.025);
  }
  let head: ReturnType<typeof createSkinHead> | null = null;
  if (skin.shape === 'scout') {
    head = createSkinHead(face ?? DEFAULT_FACE, 'toon'); head.root.scale.setScalar(1.7);
    head.root.position.y = 1.85; root.add(head.root);
    box(0.18, 0.045, 0.035, glow, 0.075, 1.31, 0.31);
  } else {
    part(new THREE.SphereGeometry(0.235, 12, 10), base, 0, 1.78, 0);
    box(0.34, 0.105, 0.09, visor, 0, 1.8, 0.205);
    box(0.29, 0.026, 0.016, glow, 0, 1.8, 0.259);
    box(0.14, 0.1, 0.08, dark, 0, 1.65, 0.2);
  }
  if (skin.shape === 'volt') {
    for (const side of [-1,1]) {
      part(new THREE.CylinderGeometry(0.025,0.04,0.34,6), glow, side * 0.23, 1.97, 0);
      const coil = part(new THREE.TorusGeometry(0.12, 0.035, 6, 12), glow, side * 0.36, 1.3, 0.13);
      coil.rotation.y = side * 0.25;
    }
    box(0.19,0.4,0.2, dark, 0,1.25,-0.27);
    for (let i=0;i<3;i++) box(0.15,0.03,0.025,glow,0,1.14+i*0.1,-0.38);
  } else if (skin.shape === 'bastion') {
    for (const side of [-1,1]) {
      box(0.29,0.24,0.4,base,side*0.38,1.43,0);
      box(0.22,0.045,0.43,glow,side*0.38,1.55,0);
      box(0.22,0.25,0.18,base,side*0.43,1,0.09);
    }
    part(new THREE.CylinderGeometry(0.12,0.12,0.08,10),glow,0,1.27,0.31).rotation.x=Math.PI/2;
    box(0.44,0.44,0.23,dark,0,1.27,-0.25);
  } else if (skin.shape === 'ronin') {
    for (const side of [-1,1]) {
      const horn = part(new THREE.ConeGeometry(0.065,0.42,5),glow,side*0.22,2.04,0);
      horn.rotation.z = -side * 0.55;
      for(let i=0;i<3;i++) box(0.21+i*0.025,0.09,0.36,base,side*(0.32+i*0.025),1.46-i*0.075,0);
      box(0.19,0.32,0.08,base,side*0.2,0.79,0.2).rotation.z = side*0.18;
    }
    box(0.035,0.85,0.035,dark,0.25,1.55,-0.31);
    box(0.26,0.39,0.025,glow,0.36,1.69,-0.31);
  } else if (skin.shape === 'solar') {
    for(let i=0;i<7;i++) {
      const angle=(i/6-0.5)*Math.PI;
      const ray=part(new THREE.ConeGeometry(0.045,0.26,5),glow,Math.sin(angle)*0.29,1.85+Math.cos(angle)*0.29,-0.05);
      ray.rotation.z=-angle;
    }
    for(const side of [-1,1]) for(let i=0;i<3;i++) {
      const wing=box(0.085,0.49-i*0.06,0.09,glow,side*(0.3+i*0.085),1.43+i*0.065,-0.22);
      wing.rotation.z=-side*(0.5+i*0.2);
    }
    part(new THREE.OctahedronGeometry(0.14),glow,0,1.28,0.34);
  } else if (skin.shape === 'phantom') {
    const hood=part(new THREE.ConeGeometry(0.36,0.58,5),dark,0,1.84,-0.09); hood.rotation.y=Math.PI;
    box(0.25,0.1,0.07,glow,0,1.81,0.23);
    const cape=part(new THREE.ConeGeometry(0.38,0.96,4,1,true),base,0,1,-0.2);
    cape.rotation.y=Math.PI/4; cape.scale.z=0.35;
    box(0.27,0.13,0.34,base,-0.35,1.43,0);
  } else if (skin.shape === 'glacier') {
    for(const side of [-1,1]) for(let i=0;i<3;i++) {
      const crystal=part(new THREE.ConeGeometry(0.07,0.3+i*0.065,5),glow,side*(0.28+i*0.085),1.51,-0.01);
      crystal.rotation.z=-side*(0.2+i*0.25);
    }
    for(const side of [-1,1]) part(new THREE.CylinderGeometry(0.09,0.09,0.49,8),base,side*0.14,1.3,-0.3);
    part(new THREE.TorusGeometry(0.245,0.035,6,16),glow,0,1.78,0.05);
  }
  const batches = legs.map(leg => batchMeshes(leg));
  batches.push(batchMeshes(root, new Set(legs)));
  return { root, legs, dispose() { batches.forEach(dispose=>dispose()); head?.dispose(); geometries.forEach(g=>g.dispose()); materials.forEach(m=>m.dispose()); } };
}
