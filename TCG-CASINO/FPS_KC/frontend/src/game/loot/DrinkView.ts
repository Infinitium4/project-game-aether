import * as THREE from 'three';
import type { RenderStyle } from '../../shared/settings';
import { buildCan, FLAVORS, Kit } from './Loot';

const SCALE = 0.6;
const LOW = new THREE.Vector3(0.3, -0.6, -0.42);
const HIGH = new THREE.Vector3(0.03, -0.17, -0.3);

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Canette tenue en main devant la caméra : le joueur la lève, la penche pour boire, puis la
 * baisse. `update(p)` reçoit la progression 0..1 de la boisson.
 */
export class DrinkView {
  private readonly root = new THREE.Group();
  private kit: Kit | null = null;

  constructor(private readonly camera: THREE.Camera, private readonly style: RenderStyle) {
    this.root.visible = false;
    this.root.scale.setScalar(SCALE);
    this.root.traverse((o) => {
      o.frustumCulled = false;
    });
    camera.add(this.root);
  }

  start(flavorName: string): void {
    this.clear();
    const toon = this.style === 'toon';
    const kit = new Kit(toon);
    this.kit = kit;
    const flavor = FLAVORS.find((f) => f.name === flavorName) ?? FLAVORS[0];
    this.root.add(buildCan(kit, flavor));

    // main refermée sur le bas de la canette, avant-bras qui part vers le bas-droite hors champ
    const skin = kit.material(toon ? 0xffd2a8 : 0x1d1e20);
    const sleeve = kit.material(toon ? 0x3b86ff : 0x3b4036);
    const palm = kit.mesh(this.root, new THREE.SphereGeometry(0.105, 16, 12), skin);
    palm.scale.set(1.05, 0.85, 1.05);
    palm.position.set(0, -0.09, 0.02);
    const thumb = kit.mesh(this.root, new THREE.SphereGeometry(0.04, 10, 8), skin);
    thumb.position.set(-0.07, -0.02, 0.08);
    const arm = kit.mesh(this.root, new THREE.CylinderGeometry(0.075, 0.095, 0.7, 14), sleeve);
    arm.position.set(0.1, -0.5, 0.3);
    arm.rotation.set(0.9, 0, -0.18);

    this.root.traverse((o) => {
      o.frustumCulled = false;
    });
    this.root.visible = true;
    this.update(0);
  }

  update(p: number): void {
    const raise = smooth(0, 0.25, p) * (1 - smooth(0.85, 1, p));
    const tilt = smooth(0.2, 0.45, p) * (1 - smooth(0.75, 0.9, p));
    this.root.position.lerpVectors(LOW, HIGH, raise);
    // le haut de la canette bascule vers le visage pendant qu'on boit
    this.root.rotation.set(0.12 + tilt * 1.35 + Math.sin(p * 40) * 0.01 * tilt, -0.1 * raise, -0.12 * raise);
  }

  stop(): void {
    this.root.visible = false;
    this.clear();
  }

  private clear(): void {
    this.root.clear();
    this.kit?.dispose();
    this.kit = null;
  }

  dispose(): void {
    this.clear();
    this.camera.remove(this.root);
  }
}
