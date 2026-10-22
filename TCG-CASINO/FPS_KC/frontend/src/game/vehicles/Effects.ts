import * as THREE from 'three';
import type { RenderStyle } from '../../shared/settings';

type Kind = 'smoke' | 'fire' | 'hot';

interface Particle {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  size0: number;
  size1: number;
  gravity: number;
}

interface Debris {
  mesh: THREE.Mesh;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  spin: THREE.Vector3;
}

interface Ring {
  mesh: THREE.Mesh;
  life: number;
  radius: number;
}

const POOL = 220;
const DEBRIS = 24;
const RINGS = 4;
const RING_LIFE = 0.5;
const DEBRIS_LIFE = 2.2;

/**
 * Effets visuels des véhicules : fumée, flammes, boules de feu, débris et onde de choc.
 * Tout est en pools d'objets réutilisés ; les particules rétrécissent au lieu de s'estomper
 * (lecture « dessin animé » et aucun tri de transparence).
 */
export class Effects {
  private readonly sphere = new THREE.IcosahedronGeometry(1, 1);
  private readonly cube = new THREE.BoxGeometry(1, 1, 1);
  private readonly ringGeometry = new THREE.RingGeometry(0.85, 1, 40).rotateX(-Math.PI / 2);
  private readonly materials: Record<Kind, THREE.MeshBasicMaterial>;
  private readonly debrisMaterial: THREE.MeshBasicMaterial;
  private readonly ringMaterial: THREE.MeshBasicMaterial;
  private readonly particles: Particle[] = [];
  private readonly debris: Debris[] = [];
  private readonly rings: Ring[] = [];
  private nextParticle = 0;
  private nextDebris = 0;
  private nextRing = 0;

  constructor(private readonly scene: THREE.Scene, style: RenderStyle) {
    const toon = style === 'toon';
    this.materials = {
      smoke: new THREE.MeshBasicMaterial({ color: toon ? 0x4a5190 : 0x2a2b2d, fog: false }),
      fire: new THREE.MeshBasicMaterial({ color: toon ? 0xff7a2f : 0xd9531e, fog: false }),
      hot: new THREE.MeshBasicMaterial({ color: toon ? 0xffe14d : 0xffc27a, fog: false }),
    };
    this.debrisMaterial = new THREE.MeshBasicMaterial({ color: toon ? 0x2b3350 : 0x1c1d1f });
    this.ringMaterial = new THREE.MeshBasicMaterial({ color: toon ? 0xffffff : 0xffd9a0, transparent: true, opacity: 0.7, depthWrite: false });

    for (let i = 0; i < POOL; i++) {
      const mesh = new THREE.Mesh(this.sphere, this.materials.smoke);
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.particles.push({ mesh, life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, size0: 1, size1: 0, gravity: 0 });
    }
    for (let i = 0; i < DEBRIS; i++) {
      const mesh = new THREE.Mesh(this.cube, this.debrisMaterial);
      mesh.visible = false;
      scene.add(mesh);
      this.debris.push({ mesh, life: 0, vx: 0, vy: 0, vz: 0, spin: new THREE.Vector3() });
    }
    for (let i = 0; i < RINGS; i++) {
      const mesh = new THREE.Mesh(this.ringGeometry, this.ringMaterial);
      mesh.visible = false;
      scene.add(mesh);
      this.rings.push({ mesh, life: 0, radius: 1 });
    }
  }

  private emit(kind: Kind, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size0: number, size1: number, gravity = 0): void {
    const p = this.particles[this.nextParticle]!;
    this.nextParticle = (this.nextParticle + 1) % POOL;
    p.mesh.material = this.materials[kind];
    p.mesh.position.set(x, y, z);
    p.mesh.visible = true;
    p.life = p.maxLife = life;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.size0 = size0;
    p.size1 = size1;
    p.gravity = gravity;
    p.mesh.scale.setScalar(size0);
  }

  /** Filet de fumée d'un moteur endommagé. */
  smoke(x: number, y: number, z: number): void {
    this.emit('smoke', x + (Math.random() - 0.5) * 0.3, y, z + (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.6, 1.6 + Math.random(), (Math.random() - 0.5) * 0.6, 1.3, 0.25, 0.7);
  }

  /** Petite flamme sur un véhicule très abîmé ou en épave. */
  fire(x: number, y: number, z: number): void {
    this.emit('fire', x + (Math.random() - 0.5) * 0.5, y, z + (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, 1.4 + Math.random() * 0.8, (Math.random() - 0.5) * 0.5, 0.55, 0.45, 0.05);
  }

  /** Explosion : boule de feu, fumée, débris et onde de choc au sol. */
  explosion(x: number, y: number, z: number, radius: number): void {
    const rnd = (): number => Math.random() * 2 - 1;
    for (let i = 0; i < 16; i++) {
      const s = (0.1 + Math.random() * 0.12) * radius;
      this.emit(i % 3 === 0 ? 'hot' : 'fire', x + rnd() * 0.8, y + 0.6 + Math.random(), z + rnd() * 0.8, rnd() * 5, 1 + Math.random() * 5, rnd() * 5, 0.35 + Math.random() * 0.4, s * 0.4, s * (0.9 + Math.random() * 0.5));
    }
    for (let i = 0; i < 18; i++) {
      this.emit('smoke', x + rnd(), y + 1 + Math.random() * 2, z + rnd(), rnd() * 2.5, 2 + Math.random() * 3, rnd() * 2.5, 1.8 + Math.random() * 1.5, 0.8, 1.6 + Math.random() * 1.2);
    }
    for (let i = 0; i < 12; i++) {
      const d = this.debris[this.nextDebris]!;
      this.nextDebris = (this.nextDebris + 1) % DEBRIS;
      d.mesh.position.set(x + rnd() * 0.5, y + 0.8, z + rnd() * 0.5);
      d.mesh.scale.set(0.2 + Math.random() * 0.35, 0.1 + Math.random() * 0.25, 0.2 + Math.random() * 0.4);
      d.mesh.visible = true;
      d.life = DEBRIS_LIFE;
      d.vx = rnd() * 9;
      d.vy = 5 + Math.random() * 8;
      d.vz = rnd() * 9;
      d.spin.set(rnd() * 8, rnd() * 8, rnd() * 8);
    }
    const ring = this.rings[this.nextRing]!;
    this.nextRing = (this.nextRing + 1) % RINGS;
    ring.mesh.position.set(x, y + 0.08, z);
    ring.mesh.visible = true;
    ring.life = RING_LIFE;
    ring.radius = radius;
  }

  update(dt: number): void {
    for (const p of this.particles) {
      if (!p.mesh.visible) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const k = 1 - p.life / p.maxLife;
      // grossit pendant la première moitié, puis rétrécit jusqu'à disparaître
      const size = k < 0.45 ? p.size0 + (p.size1 - p.size0) * (k / 0.45) : p.size1 * (1 - (k - 0.45) / 0.55);
      p.mesh.scale.setScalar(Math.max(0.001, size));
    }
    for (const d of this.debris) {
      if (!d.mesh.visible) continue;
      d.life -= dt;
      if (d.life <= 0) {
        d.mesh.visible = false;
        continue;
      }
      d.vy -= 22 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      if (d.mesh.position.y < 0.1) {
        d.mesh.position.y = 0.1;
        d.vy *= -0.35;
        d.vx *= 0.6;
        d.vz *= 0.6;
        d.spin.multiplyScalar(0.5);
      }
      d.mesh.rotation.x += d.spin.x * dt;
      d.mesh.rotation.y += d.spin.y * dt;
      d.mesh.rotation.z += d.spin.z * dt;
    }
    for (const r of this.rings) {
      if (!r.mesh.visible) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.mesh.visible = false;
        continue;
      }
      const k = 1 - r.life / RING_LIFE;
      r.mesh.scale.setScalar(Math.max(0.01, r.radius * Math.sqrt(k)));
    }
  }

  dispose(): void {
    for (const p of this.particles) this.scene.remove(p.mesh);
    for (const d of this.debris) this.scene.remove(d.mesh);
    for (const r of this.rings) this.scene.remove(r.mesh);
    this.sphere.dispose();
    this.cube.dispose();
    this.ringGeometry.dispose();
    Object.values(this.materials).forEach((m) => m.dispose());
    this.debrisMaterial.dispose();
    this.ringMaterial.dispose();
  }
}
