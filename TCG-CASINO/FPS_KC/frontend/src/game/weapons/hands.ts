import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { RenderStyle } from '../../shared/settings';
import { toonGradient } from '../world/surfaces';
import type { WeaponId } from './weaponModels';

type V3 = readonly [number, number, number];
type Role = 'skin' | 'cuff' | 'sleeve';

const OUTLINE = 0.004;
const FINGER_R = 0.0095;

const TOON_COLORS: Record<Role, number> = {
  skin: 0xffd2a8,
  cuff: 0xffffff,
  sleeve: 0x3b86ff,
};

const REAL_MATERIALS: Record<Role, THREE.MeshStandardMaterialParameters> = {
  skin: { color: 0x1d1e20, roughness: 0.82, metalness: 0.05 },
  cuff: { color: 0x2a2c2e, roughness: 0.7, metalness: 0.2 },
  sleeve: { color: 0x3b4036, roughness: 0.95, metalness: 0 },
};

/** Prise de la main droite sur la poignée (repère de l'arme, poignée inclinée de `tilt`). */
interface Grip {
  center: V3;
  /** demi-largeur (x) et demi-profondeur (z) de la poignée */
  half: readonly [number, number];
  tilt: number;
}

/** Main gauche sous le garde-main / la pompe (paume dessous, doigts qui remontent sur le flanc droit). */
interface Support {
  center: V3;
  halfW: number;
  halfH: number;
}

/** Positions relevées sur `weaponModels.ts` (origine = poignée, canon vers -Z). */
const HOLDS: Record<WeaponId, { grip: Grip; support?: Support; supportOnlyReloading?: boolean }> = {
  // pistolet à une main ; la main gauche n'apparaît que pour changer le chargeur
  pistol: {
    grip: { center: [0, -0.04, 0.025], half: [0.016, 0.022], tilt: -0.2 },
    support: { center: [0, -0.1, 0.045], halfW: 0.02, halfH: 0.01 },
    supportOnlyReloading: true,
  },
  ak: {
    grip: { center: [0, -0.07, 0.03], half: [0.018, 0.025], tilt: -0.35 },
    support: { center: [0, 0.022, -0.38], halfW: 0.025, halfH: 0.025 },
  },
  shotgun: {
    grip: { center: [0, -0.06, 0.05], half: [0.018, 0.023], tilt: -0.3 },
    support: { center: [0, 0.003, -0.31], halfW: 0.025, halfH: 0.024 },
  },
  sniper: {
    grip: { center: [0, -0.07, 0.03], half: [0.018, 0.025], tilt: -0.35 },
    support: { center: [0, 0.015, -0.42], halfW: 0.025, halfH: 0.025 },
  },
  bazooka: {
    grip: { center: [0, -0.04, 0.02], half: [0.018, 0.023], tilt: -0.3 },
    support: { center: [0, 0, -0.4], halfW: 0.025, halfH: 0.022 },
  },
  grenade: {
    grip: { center: [0, -0.06, 0.05], half: [0.018, 0.023], tilt: -0.3 },
    support: { center: [0, -0.01, -0.26], halfW: 0.027, halfH: 0.02 },
  },
  // couteau tenu à une main, rien dans l'autre
  knife: {
    grip: { center: [0, -0.04, 0.025], half: [0.016, 0.022], tilt: -0.2 },
  },
};

const _from = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();

/**
 * Mains et avant-bras en primitives, avec le même rendu que les armes : toon (contour par coque
 * inversée, paliers de lumière) ou PBR sobre en réaliste.
 */
class HandBuilder {
  readonly materials = new Map<Role, THREE.Material>();
  readonly geometries: THREE.BufferGeometry[] = [];
  readonly outline: THREE.MeshBasicMaterial | null;

  constructor(private readonly style: RenderStyle) {
    this.outline = style === 'toon' ? new THREE.MeshBasicMaterial({ color: 0x14182a, side: THREE.BackSide }) : null;
  }

  private material(role: Role): THREE.Material {
    let m = this.materials.get(role);
    if (!m) {
      m =
        this.style === 'toon'
          ? new THREE.MeshToonMaterial({ color: TOON_COLORS[role], gradientMap: toonGradient() })
          : new THREE.MeshStandardMaterial(REAL_MATERIALS[role]);
      this.materials.set(role, m);
    }
    return m;
  }

  private mesh(parent: THREE.Object3D, role: Role, make: (grow: number) => THREE.BufferGeometry): THREE.Mesh {
    const geometry = make(0);
    this.geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, this.material(role));
    if (this.outline) {
      const hull = make(OUTLINE * 2);
      this.geometries.push(hull);
      mesh.add(new THREE.Mesh(hull, this.outline));
    }
    parent.add(mesh);
    return mesh;
  }

  /** Paume : boîte arrondie centrée en `at`. */
  private palm(parent: THREE.Object3D, size: V3, at: V3): void {
    const m = this.mesh(parent, 'skin', (g) => new RoundedBoxGeometry(size[0] + g, size[1] + g, size[2] + g, 3, 0.009));
    m.position.set(...at);
  }

  /** Segment arrondi entre deux points. */
  private segment(parent: THREE.Object3D, role: Role, a: V3, b: V3, radius: number): void {
    _from.set(...a);
    _dir.set(...b).sub(_from);
    const length = _dir.length();
    const m = this.mesh(parent, role, (g) => new THREE.CapsuleGeometry(radius + g / 2, length, 4, 10));
    m.position.copy(_from).addScaledVector(_dir, 0.5);
    m.quaternion.copy(_quat.setFromUnitVectors(_up, _dir.normalize()));
  }

  /** Tronc de cône entre deux points (poignet, manche). */
  private tube(parent: THREE.Object3D, role: Role, a: V3, b: V3, r0: number, r1: number): void {
    _from.set(...a);
    _dir.set(...b).sub(_from);
    const length = _dir.length();
    const m = this.mesh(parent, role, (g) => new THREE.CylinderGeometry(r1 + g / 2, r0 + g / 2, length + g, 16));
    m.position.copy(_from).addScaledVector(_dir, 0.5);
    m.quaternion.copy(_quat.setFromUnitVectors(_up, _dir.normalize()));
  }

  /** Chaîne de segments qui se recouvrent : un doigt qui s'enroule. */
  private finger(parent: THREE.Object3D, points: V3[], radius = FINGER_R): void {
    for (let i = 0; i < points.length - 1; i++) this.segment(parent, 'skin', points[i]!, points[i + 1]!, radius);
  }

  /** Poignet, manchette puis manche, qui part hors champ vers l'épaule. */
  private arm(parent: THREE.Object3D, wrist: V3, dir: V3): void {
    const d = new THREE.Vector3(...dir).normalize();
    const at = (t: number): V3 => [wrist[0] + d.x * t, wrist[1] + d.y * t, wrist[2] + d.z * t];
    this.tube(parent, 'skin', at(-0.01), at(0.05), 0.023, 0.026);
    this.tube(parent, 'cuff', at(0.04), at(0.085), 0.03, 0.032);
    this.tube(parent, 'sleeve', at(0.08), at(0.55), 0.036, 0.055);
  }

  /** Main droite refermée sur la poignée, avant-bras vers l'arrière-bas-droite. */
  gripHand(weapon: THREE.Object3D, grip: Grip): void {
    const g = new THREE.Group();
    g.position.set(...grip.center);
    g.rotation.x = grip.tilt;
    weapon.add(g);
    const [gx, gz] = grip.half;
    const x = gx + 0.012;
    const front = -gz - FINGER_R + 0.002;
    this.palm(g, [0.024, 0.085, 0.052], [x, 0, 0.012]);
    for (const y of [0.032, 0.011, -0.011, -0.032]) {
      this.finger(g, [
        [x, y, 0],
        [x - 0.004, y, front],
        [-gx, y, front],
        [-gx - FINGER_R + 0.002, y * 0.95, -gz * 0.2],
      ]);
    }
    // pouce : derrière la poignée puis le long du flanc gauche
    this.finger(
      g,
      [
        [x, 0.04, gz - 0.01],
        [gx * 0.3, 0.046, gz + 0.008],
        [-gx - FINGER_R + 0.002, 0.044, gz - 0.004],
        [-gx - FINGER_R, 0.04, -gz * 0.5],
      ],
      0.011,
    );
    this.arm(g, [x + 0.004, -0.028, 0.04], [0.3, -0.35, 1]);
  }

  /** Main gauche sous le garde-main : paume dessous, doigts qui remontent sur le flanc droit. */
  supportHand(weapon: THREE.Object3D, s: Support): THREE.Group {
    const g = new THREE.Group();
    g.position.set(...s.center);
    weapon.add(g);
    const { halfW: w, halfH: h } = s;
    this.palm(g, [w * 2 + 0.02, 0.022, 0.09], [-w * 0.1, -h - 0.016, 0]);
    for (const z of [-0.03, -0.01, 0.01, 0.03]) {
      this.finger(g, [
        [-w * 0.1, -h - 0.014, z],
        [w, -h - 0.01, z],
        [w + FINGER_R - 0.002, -h * 0.3, z],
        [w + FINGER_R - 0.004, h * 0.5, z],
      ]);
    }
    // pouce posé sur le flanc gauche, vers l'avant
    this.finger(
      g,
      [
        [-w - FINGER_R, -h * 0.7, 0.04],
        [-w - FINGER_R - 0.002, 0, 0],
        [-w - FINGER_R + 0.002, h * 0.7, -0.04],
      ],
      0.011,
    );
    this.arm(g, [-w - 0.01, -h - 0.03, 0.055], [-0.45, -0.3, 1]);
    return g;
  }
}

export interface HandsHandle {
  /** main gauche (mobile pendant le rechargement), `null` si absente */
  support: THREE.Group | null;
  dispose(): void;
}

/**
 * Ajoute les deux mains (ou la droite seule au pistolet) à un modèle d'arme, dans son repère :
 * elles suivent donc tous les mouvements de l'arme. Retourne la fonction de libération.
 */
export function addHands(root: THREE.Object3D, id: WeaponId, style: RenderStyle): HandsHandle {
  const hold = HOLDS[id];
  const b = new HandBuilder(style);
  b.gripHand(root, hold.grip);
  const support = hold.support ? b.supportHand(root, hold.support) : null;
  if (support && hold.supportOnlyReloading) support.visible = false;
  return {
    support,
    dispose: () => {
      b.geometries.forEach((g) => g.dispose());
      b.materials.forEach((m) => m.dispose());
      b.outline?.dispose();
    },
  };
}
