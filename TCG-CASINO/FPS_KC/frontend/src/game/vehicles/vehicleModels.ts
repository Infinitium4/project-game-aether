import * as THREE from 'three';
import type { RenderStyle } from '../../shared/settings';
import { toonGradient } from '../world/surfaces';
import type { VehicleKind } from './vehiclePhysics';

type Role = 'paint' | 'paint2' | 'dark' | 'metal' | 'glass' | 'light' | 'tire' | 'skin';

const OUTLINE = 0.016;

const TOON: Record<VehicleKind, Record<Role, number>> = {
  moto: { paint: 0xff4d5e, paint2: 0xffffff, dark: 0x2b3350, metal: 0x8a9bbd, glass: 0x9fe3ff, light: 0xffe14d, tire: 0x1c2038, skin: 0xffd2a8 },
  suv: { paint: 0x2fd18a, paint2: 0xf6f1e6, dark: 0x2b3350, metal: 0x8a9bbd, glass: 0x9fe3ff, light: 0xffe14d, tire: 0x1c2038, skin: 0xffd2a8 },
  racer: { paint: 0xffd23f, paint2: 0xff4d5e, dark: 0x2b3350, metal: 0x8a9bbd, glass: 0x9fe3ff, light: 0xffffff, tire: 0x1c2038, skin: 0xffd2a8 },
};

const REAL: Record<VehicleKind, Record<Role, number>> = {
  moto: { paint: 0x7a1f1a, paint2: 0x1d1e20, dark: 0x1c1d1f, metal: 0x6a6d72, glass: 0x223344, light: 0xfff0c0, tire: 0x121212, skin: 0xb88f72 },
  suv: { paint: 0x3b4a3a, paint2: 0x2a2c2e, dark: 0x1c1d1f, metal: 0x6a6d72, glass: 0x223344, light: 0xfff0c0, tire: 0x121212, skin: 0xb88f72 },
  racer: { paint: 0xb88a1a, paint2: 0x1d1e20, dark: 0x1c1d1f, metal: 0x6a6d72, glass: 0x223344, light: 0xffffff, tire: 0x121212, skin: 0xb88f72 },
};

const WRECK_TOON = 0x30343f;
const WRECK_REAL = 0x161616;

export interface VehicleView {
  root: THREE.Group;
  /** volumes touchables par les tirs */
  hitMeshes: THREE.Mesh[];
  /** point d'où sort la fumée (capot / moteur, repère de `root`) */
  engine: THREE.Vector3;
  wheelRadius: number;
  setSteer(s: number): void;
  /** `distance` parcourue depuis le dernier appel */
  spin(distance: number): void;
  /** inclinaison de la moto dans les virages */
  lean(roll: number): void;
  setOccupied(occupied: boolean): void;
  /** éclat rouge à la prise de dégâts, `amount` 0..1 */
  flash(amount: number): void;
  setWreck(): void;
  dispose(): void;
}

class Builder {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly hitMeshes: THREE.Mesh[] = [];
  readonly materials = new Map<Role, THREE.Material>();
  readonly geometries: THREE.BufferGeometry[] = [];
  readonly outline: THREE.MeshBasicMaterial | null;
  readonly steerGroups: THREE.Group[] = [];
  readonly spinners: THREE.Group[] = [];

  constructor(private readonly style: RenderStyle, private readonly kind: VehicleKind) {
    this.outline = style === 'toon' ? new THREE.MeshBasicMaterial({ color: 0x14182a, side: THREE.BackSide }) : null;
    this.root.add(this.body);
  }

  material(role: Role): THREE.Material {
    let m = this.materials.get(role);
    if (!m) {
      const color = (this.style === 'toon' ? TOON : REAL)[this.kind][role];
      if (role === 'light') m = new THREE.MeshBasicMaterial({ color });
      else if (this.style === 'toon') m = new THREE.MeshToonMaterial({ color, gradientMap: toonGradient() });
      else {
        const metallic = role === 'paint' || role === 'metal';
        m = new THREE.MeshStandardMaterial({ color, roughness: role === 'glass' ? 0.1 : metallic ? 0.35 : 0.7, metalness: metallic ? 0.6 : role === 'glass' ? 0.4 : 0.1 });
      }
      this.materials.set(role, m);
    }
    return m;
  }

  private mesh(parent: THREE.Object3D, role: Role, make: (grow: number) => THREE.BufferGeometry, at: readonly [number, number, number], hit: boolean): THREE.Mesh {
    const geometry = make(0);
    this.geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, this.material(role));
    mesh.position.set(...at);
    mesh.castShadow = true;
    if (this.outline && role !== 'glass') {
      const hull = make(OUTLINE * 2);
      this.geometries.push(hull);
      mesh.add(new THREE.Mesh(hull, this.outline));
    }
    parent.add(mesh);
    if (hit) this.hitMeshes.push(mesh);
    return mesh;
  }

  box(parent: THREE.Object3D, role: Role, w: number, h: number, d: number, x: number, y: number, z: number, rotX = 0, hit = true): THREE.Mesh {
    const m = this.mesh(parent, role, (g) => new THREE.BoxGeometry(w + g, h + g, d + g), [x, y, z], hit);
    m.rotation.x = rotX;
    return m;
  }

  sphere(parent: THREE.Object3D, role: Role, r: number, x: number, y: number, z: number, hit = false): THREE.Mesh {
    return this.mesh(parent, role, (g) => new THREE.SphereGeometry(r + g / 2, 16, 12), [x, y, z], hit);
  }

  /** Roue : pivot de direction → axe qui tourne → pneu, jante et un repère pour voir la rotation. */
  wheel(parent: THREE.Object3D, x: number, y: number, z: number, radius: number, width: number, steers: boolean): THREE.Group {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    const spinner = new THREE.Group();
    pivot.add(spinner);
    this.mesh(spinner, 'tire', (g) => new THREE.CylinderGeometry(radius + g / 2, radius + g / 2, width + g, 20).rotateZ(Math.PI / 2), [0, 0, 0], true);
    const side = x < 0 ? -1 : 1;
    this.mesh(spinner, 'metal', (g) => new THREE.CylinderGeometry(radius * 0.58 + g / 2, radius * 0.58 + g / 2, width + 0.02 + g, 14).rotateZ(Math.PI / 2), [0, 0, 0], false);
    this.mesh(spinner, 'dark', (g) => new THREE.BoxGeometry(0.03 + g, radius * 1.0 + g, 0.07 + g), [side * (width / 2 + 0.012), 0, 0], false);
    parent.add(pivot);
    this.spinners.push(spinner);
    if (steers) this.steerGroups.push(pivot);
    return pivot;
  }
}

function finish(b: Builder, kind: VehicleKind, wheelRadius: number, engine: THREE.Vector3, rider: THREE.Object3D | null, leans: boolean, steerMax: number): VehicleView {
  const { root, body } = b;
  if (rider) rider.visible = false;
  let spinTotal = 0;
  return {
    root,
    hitMeshes: b.hitMeshes,
    engine,
    wheelRadius,
    setSteer(s) {
      for (const g of b.steerGroups) g.rotation.y = -s * steerMax;
    },
    spin(distance) {
      spinTotal -= distance / wheelRadius;
      for (const sp of b.spinners) sp.rotation.x = spinTotal;
    },
    lean(roll) {
      if (leans) body.rotation.z = roll;
    },
    setOccupied(occupied) {
      if (rider) rider.visible = occupied;
    },
    flash(amount) {
      for (const m of b.materials.values()) {
        const e = (m as THREE.MeshStandardMaterial).emissive;
        if (e) e.setRGB(amount, amount * 0.12, amount * 0.08);
      }
    },
    setWreck() {
      const color = b.outline ? WRECK_TOON : WRECK_REAL;
      for (const m of b.materials.values()) (m as THREE.MeshBasicMaterial).color.setHex(color);
      if (rider) rider.visible = false;
      root.rotation.z = kind === 'moto' ? 0 : 0.04;
      body.rotation.z = kind === 'moto' ? 1.2 : 0;
      for (const g of b.steerGroups) g.rotation.y = 0.3;
    },
    dispose() {
      b.geometries.forEach((g) => g.dispose());
      b.materials.forEach((m) => m.dispose());
      b.outline?.dispose();
    },
  };
}

function buildMoto(b: Builder): VehicleView {
  const R = 0.34;
  const { body } = b;
  b.wheel(body, 0, R, 0.78, R, 0.14, false);
  // fourche, guidon, phare et roue avant tournent ensemble
  const fork = b.wheel(body, 0, R, -0.78, R, 0.14, true);
  b.box(fork, 'metal', 0.08, 0.62, 0.08, 0, 0.3, 0.04, 0.22);
  b.box(fork, 'metal', 0.74, 0.06, 0.06, 0, 0.64, 0.12);
  b.box(fork, 'light', 0.2, 0.2, 0.1, 0, 0.45, -0.08, 0, false);
  b.box(fork, 'paint', 0.14, 0.06, 0.34, 0, 0.58, -0.02);
  // cadre, réservoir, selle, échappement
  b.box(body, 'dark', 0.26, 0.3, 1.0, 0, 0.55, 0.12);
  b.box(body, 'paint', 0.34, 0.24, 0.55, 0, 0.84, -0.22);
  b.box(body, 'paint2', 0.2, 0.05, 0.4, 0, 0.97, -0.22);
  b.box(body, 'dark', 0.3, 0.1, 0.62, 0, 0.8, 0.42);
  b.box(body, 'paint', 0.34, 0.2, 0.45, 0, 0.62, 0.95);
  b.box(body, 'metal', 0.08, 0.1, 0.8, 0.2, 0.38, 0.5);
  b.box(body, 'light', 0.12, 0.06, 0.04, 0, 0.66, 1.2, 0, false);

  // pilote : visible seulement quand le joueur conduit
  const rider = new THREE.Group();
  b.box(rider, 'paint2', 0.42, 0.52, 0.26, 0, 1.2, 0.36, -0.3, false);
  b.sphere(rider, 'paint2', 0.17, 0, 1.64, 0.22);
  b.box(rider, 'dark', 0.26, 0.1, 0.12, 0, 1.66, 0.1, 0, false);
  b.box(rider, 'paint2', 0.1, 0.1, 0.62, 0.22, 1.05, 0.03, 0.55, false);
  b.box(rider, 'paint2', 0.1, 0.1, 0.62, -0.22, 1.05, 0.03, 0.55, false);
  b.box(rider, 'dark', 0.14, 0.14, 0.5, 0.16, 0.75, 0.42, 0.2, false);
  b.box(rider, 'dark', 0.14, 0.14, 0.5, -0.16, 0.75, 0.42, 0.2, false);
  body.add(rider);
  return finish(b, 'moto', R, new THREE.Vector3(0, 0.9, -0.2), rider, true, 0.5);
}

function buildSuv(b: Builder): VehicleView {
  const R = 0.44;
  const { body } = b;
  for (const sx of [-1, 1]) {
    b.wheel(body, sx * 1.0, R, -1.55, R, 0.3, true);
    b.wheel(body, sx * 1.0, R, 1.5, R, 0.3, false);
  }
  b.box(body, 'paint', 1.9, 0.75, 4.5, 0, 0.85, 0);
  b.box(body, 'dark', 1.96, 0.28, 4.6, 0, 0.52, 0);
  b.box(body, 'paint', 1.8, 0.2, 1.3, 0, 1.3, -1.45);
  b.box(body, 'glass', 1.76, 0.58, 2.7, 0, 1.6, 0.35);
  b.box(body, 'paint', 1.7, 0.12, 2.7, 0, 1.95, 0.35);
  b.box(body, 'paint', 1.7, 0.58, 0.12, 0, 1.6, 1.72, 0, false);
  for (const sx of [-1, 1]) {
    b.box(body, 'paint', 0.12, 0.58, 0.12, sx * 0.86, 1.6, -0.98, 0, false);
    b.box(body, 'dark', 0.05, 0.06, 2.0, sx * 0.9, 1.27, 0.4, 0, false);
    b.box(body, 'light', 0.4, 0.2, 0.08, sx * 0.6, 0.98, -2.27, 0, false);
    b.box(body, 'light', 0.3, 0.14, 0.08, sx * 0.7, 1.0, 2.27, 0, false);
  }
  b.box(body, 'dark', 1.0, 0.26, 0.08, 0, 0.9, -2.27, 0, false);
  b.box(body, 'dark', 1.96, 0.24, 0.3, 0, 0.5, -2.3);
  b.box(body, 'dark', 1.96, 0.24, 0.3, 0, 0.5, 2.3);
  b.box(body, 'metal', 1.4, 0.06, 2.0, 0, 2.05, 0.35, 0, false);
  const rider = new THREE.Group();
  b.sphere(rider, 'skin', 0.16, -0.45, 1.62, -0.35);
  b.box(rider, 'paint2', 0.4, 0.4, 0.2, -0.45, 1.3, -0.3, 0, false);
  body.add(rider);
  return finish(b, 'suv', R, new THREE.Vector3(0, 1.4, -1.6), rider, false, 0.42);
}

function buildRacer(b: Builder): VehicleView {
  const R = 0.38;
  const { body } = b;
  for (const sx of [-1, 1]) {
    b.wheel(body, sx * 1.0, R, -1.35, R, 0.42, true);
    b.wheel(body, sx * 1.0, R, 1.3, R, 0.46, false);
  }
  b.box(body, 'paint', 1.7, 0.42, 3.5, 0, 0.5, 0.15);
  b.box(body, 'paint', 1.4, 0.24, 1.3, 0, 0.4, -1.8);
  b.box(body, 'dark', 1.9, 0.08, 0.5, 0, 0.26, -2.3);
  b.box(body, 'glass', 0.96, 0.34, 1.25, 0, 0.9, 0.25);
  b.box(body, 'paint', 0.9, 0.1, 1.05, 0, 1.1, 0.35);
  b.box(body, 'paint2', 0.34, 0.03, 3.8, 0, 0.73, -0.1, 0, false);
  for (const sx of [-1, 1]) {
    b.box(body, 'dark', 0.1, 0.4, 0.12, sx * 0.7, 0.95, 1.95, 0, false);
    b.box(body, 'light', 0.34, 0.12, 0.06, sx * 0.55, 0.52, -2.08, 0, false);
    b.box(body, 'dark', 0.12, 0.2, 0.9, sx * 0.9, 0.42, 0.1, 0, false);
  }
  b.box(body, 'paint2', 2.0, 0.08, 0.55, 0, 1.18, 1.95);
  const rider = new THREE.Group();
  b.sphere(rider, 'paint2', 0.17, 0, 1.0, 0.2);
  b.box(rider, 'paint2', 0.36, 0.3, 0.2, 0, 0.78, 0.28, 0, false);
  body.add(rider);
  return finish(b, 'racer', R, new THREE.Vector3(0, 0.75, -1.6), rider, false, 0.4);
}

export function createVehicleView(kind: VehicleKind, style: RenderStyle): VehicleView {
  const b = new Builder(style, kind);
  const view = kind === 'moto' ? buildMoto(b) : kind === 'suv' ? buildSuv(b) : buildRacer(b);
  view.root.traverse((o) => {
    o.frustumCulled = false;
  });
  return view;
}
