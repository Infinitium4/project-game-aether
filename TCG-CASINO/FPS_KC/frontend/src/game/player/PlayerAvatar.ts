import * as THREE from 'three';
import type { RenderStyle } from '../../shared/settings';
import { toonGradient } from '../world/surfaces';
import { createWeaponModel, type WeaponId, type WeaponModel } from '../weapons/weaponModels';

const OUTLINE = 0.012;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const FORWARD = new THREE.Vector3(0, 0, 1);

/** Corps du joueur vu à la troisième personne : même silhouette que les bots, jambes qui marchent. */
export class PlayerAvatar {
  readonly root = new THREE.Group();
  private readonly upper = new THREE.Group();
  private readonly legs: THREE.Group[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly outline: THREE.MeshBasicMaterial | null;
  private weapon: WeaponModel | null = null;
  private walk = 0;
  private fall = 0;

  constructor(private readonly style: RenderStyle) {
    this.outline = style === 'toon' ? new THREE.MeshBasicMaterial({ color: 0x14182a, side: THREE.BackSide }) : null;
    if (this.outline) this.materials.push(this.outline);
    this.root.rotation.order = 'YXZ';
    this.upper.position.set(0, 1.3, 0);
    this.root.add(this.upper);

    const shirt = this.material(0x3b86ff, 0.9);
    const pants = this.material(0x2b3350, 0.9);
    const skin = this.material(0xffd2a8, 0.8);
    const cap = this.material(0x141836, 0.7);

    this.mesh(this.root, (g) => new THREE.BoxGeometry(0.46 + g, 0.56 + g, 0.26 + g), shirt, [0, 1.13, 0]);
    this.mesh(this.upper, (g) => new THREE.SphereGeometry(0.15 + g / 2, 16, 12), skin, [0, 0.28, 0]);
    this.mesh(this.upper, (g) => new THREE.BoxGeometry(0.31 + g, 0.07 + g, 0.34 + g), cap, [0, 0.4, -0.02]);
    for (const side of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(side * 0.11, 0.85, 0);
      this.mesh(leg, (g) => new THREE.BoxGeometry(0.18 + g, 0.85 + g, 0.21 + g), pants, [0, -0.425, 0]);
      this.root.add(leg);
      this.legs.push(leg);
    }
    this.limb(shirt, [0.25, 0.05, 0], [0.12, -0.05, -0.14], 0.11);
    this.limb(shirt, [-0.25, 0.05, 0], [0.1, -0.03, -0.46], 0.11);
  }

  setWeapon(id: WeaponId): void {
    if (this.weapon) {
      this.upper.remove(this.weapon.root);
      this.weapon.dispose();
    }
    this.weapon = createWeaponModel(id, this.style);
    this.weapon.root.position.set(0.12, -0.05, -0.1);
    this.weapon.root.scale.setScalar(0.85);
    this.weapon.root.rotation.y = 0.04;
    this.weapon.root.traverse((o) => {
      o.castShadow = true;
    });
    this.upper.add(this.weapon.root);
  }

  /** Pose le corps : pieds en (x, y, z), cap `yaw`, buste incliné par `pitch`, `speed` = vitesse au sol. */
  sync(x: number, y: number, z: number, yaw: number, pitch: number, speed: number, dead: boolean, dt: number): void {
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
    this.upper.rotation.x = pitch;
    if (dead) {
      this.fall = Math.min(1, this.fall + dt * 3);
      this.legs.forEach((l) => (l.rotation.x = 0));
    } else {
      this.fall = Math.max(0, this.fall - dt * 4);
      this.walk += speed * dt * 1.9;
      const amp = Math.min(1, speed / 4) * 0.7;
      this.legs[0]!.rotation.x = Math.sin(this.walk) * amp;
      this.legs[1]!.rotation.x = -Math.sin(this.walk) * amp;
    }
    this.root.rotation.x = this.fall * (Math.PI / 2);
    this.root.position.y += this.fall * 0.12;
  }

  dispose(): void {
    this.weapon?.dispose();
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }

  private material(color: number, roughness: number): THREE.Material {
    const m =
      this.style === 'toon'
        ? new THREE.MeshToonMaterial({ color, gradientMap: toonGradient() })
        : new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.05 });
    this.materials.push(m);
    return m;
  }

  private mesh(
    parent: THREE.Object3D,
    make: (grow: number) => THREE.BufferGeometry,
    material: THREE.Material,
    at: readonly [number, number, number],
  ): THREE.Mesh {
    const geometry = make(0);
    this.geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...at);
    mesh.castShadow = true;
    if (this.outline) {
      const hull = make(OUTLINE * 2);
      this.geometries.push(hull);
      mesh.add(new THREE.Mesh(hull, this.outline));
    }
    parent.add(mesh);
    return mesh;
  }

  private limb(material: THREE.Material, from: readonly [number, number, number], to: readonly [number, number, number], thick: number): void {
    _a.set(...from);
    _b.set(...to).sub(_a);
    const len = _b.length();
    const m = this.mesh(this.upper, (g) => new THREE.BoxGeometry(thick + g, thick + g, len + g), material, [0, 0, 0]);
    m.position.copy(_a).addScaledVector(_b, 0.5);
    m.quaternion.copy(_q.setFromUnitVectors(FORWARD, _b.normalize()));
  }
}
