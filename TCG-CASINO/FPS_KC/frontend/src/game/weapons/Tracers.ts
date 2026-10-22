import * as THREE from 'three';
import type { RenderStyle } from '../../shared/settings';

const POOL_SIZE = 24;
const LIFETIME = 0.08;

/** Traînées visuelles de tir : pool d'objets réutilisés, aucune allocation par tir. */
export class Tracers {
  private geometry: THREE.BoxGeometry;
  private material: THREE.MeshBasicMaterial;
  private pool: { mesh: THREE.Mesh; life: number }[] = [];
  private next = 0;

  constructor(private readonly scene: THREE.Scene, style: RenderStyle) {
    const toon = style === 'toon';
    const w = toon ? 0.04 : 0.008;
    this.geometry = new THREE.BoxGeometry(w, w, 1);
    this.material = new THREE.MeshBasicMaterial(
      toon
        ? { color: 0xffe14d, fog: false }
        : { color: 0xffd9a0, transparent: true, opacity: 0.55, fog: false },
    );
    for (let i = 0; i < POOL_SIZE; i++) {
      const mesh = new THREE.Mesh(this.geometry, this.material);
      mesh.visible = false;
      scene.add(mesh);
      this.pool.push({ mesh, life: 0 });
    }
  }

  spawn(from: THREE.Vector3, to: THREE.Vector3): void {
    const t = this.pool[this.next]!;
    this.next = (this.next + 1) % POOL_SIZE;
    const len = from.distanceTo(to);
    t.mesh.position.copy(from).lerp(to, 0.5);
    t.mesh.lookAt(to);
    t.mesh.scale.set(1, 1, len);
    t.mesh.visible = true;
    t.life = LIFETIME;
  }

  update(dt: number): void {
    for (const t of this.pool) {
      if (!t.mesh.visible) continue;
      t.life -= dt;
      if (t.life <= 0) t.mesh.visible = false;
    }
  }

  dispose(): void {
    this.pool.forEach((t) => this.scene.remove(t.mesh));
    this.geometry.dispose();
    this.material.dispose();
  }
}
