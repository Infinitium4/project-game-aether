import * as THREE from 'three';
import type { RenderStyle } from '../../shared/settings';
import { toonGradient } from '../world/surfaces';
import { batchMeshes } from '../engine/batchMeshes';

export type WeaponId = 'pistol' | 'ak' | 'shotgun' | 'sniper' | 'bazooka' | 'grenade' | 'knife';
/** Armes que les bots savent manier. */
export type BotWeaponId = 'pistol' | 'ak' | 'shotgun';

type Role = 'metal' | 'dark' | 'wood' | 'accent';

/** Modèle d'arme : canon vers -Z, haut vers +Y, origine à la poignée. */
export interface WeaponModel {
  root: THREE.Group;
  /** bouche du canon (point de départ des traînées) */
  muzzle: THREE.Object3D;
  /** chargeur (ou cartouche pour la pompe), groupe mobile pour l'animation de rechargement */
  magazine: THREE.Object3D | null;
  dispose(): void;
}

const OUTLINE = 0.004;

const TOON_COLORS: Record<Role, number> = {
  metal: 0x8a9bbd,
  dark: 0x2b3350,
  wood: 0xf0b25e,
  accent: 0xff4d5e,
};

const REAL_MATERIALS: Record<Role, THREE.MeshStandardMaterialParameters> = {
  metal: { color: 0x4a4d52, roughness: 0.38, metalness: 0.9 },
  dark: { color: 0x1c1d1f, roughness: 0.6, metalness: 0.35 },
  wood: { color: 0x6b4527, roughness: 0.72, metalness: 0 },
  accent: { color: 0x9a2f26, roughness: 0.5, metalness: 0.2 },
};

/**
 * Assemble une arme à partir de primitives. En toon : mêmes paliers de lumière et
 * même contour par coque inversée que l'arène ; en réaliste : matériaux PBR.
 */
class Builder {
  readonly root = new THREE.Group();
  private magazine: THREE.Group | null = null;
  private target: THREE.Object3D = this.root;
  private readonly materials = new Map<Role, THREE.Material>();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly outline: THREE.MeshBasicMaterial | null;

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

  private add(role: Role, make: (grow: number) => THREE.BufferGeometry, x: number, y: number, z: number, rotX: number): THREE.Mesh {
    const geometry = make(0);
    this.geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, this.material(role));
    mesh.position.set(x, y, z);
    mesh.rotation.x = rotX;
    if (this.outline) {
      const hull = make(OUTLINE * 2);
      this.geometries.push(hull);
      mesh.add(new THREE.Mesh(hull, this.outline));
    }
    this.target.add(mesh);
    return mesh;
  }

  box(role: Role, w: number, h: number, d: number, x: number, y: number, z: number, rotX = 0): THREE.Mesh {
    return this.add(role, (g) => new THREE.BoxGeometry(w + g, h + g, d + g), x, y, z, rotX);
  }

  /** Cylindre couché le long de Z. */
  cyl(role: Role, radius: number, length: number, x: number, y: number, z: number): THREE.Mesh {
    return this.add(
      role,
      (g) => new THREE.CylinderGeometry(radius + g / 2, radius + g / 2, length + g, 14).rotateX(Math.PI / 2),
      x,
      y,
      z,
      0,
    );
  }

  /** Regroupe les pièces créées par `build` dans le chargeur amovible (origine du groupe = origine de l'arme). */
  magazinePart(build: () => void): void {
    const group = new THREE.Group();
    this.magazine = group;
    this.target = group;
    build();
    this.target = this.root;
    this.root.add(group);
  }

  /** Pontet + détente, communs aux trois armes. */
  triggerGuard(y: number, z: number, length: number, depth: number): void {
    this.box('dark', 0.008, 0.006, length, 0, y - depth, z);
    this.box('dark', 0.008, depth, 0.006, 0, y - depth / 2, z - length / 2);
    this.box('dark', 0.008, depth, 0.006, 0, y - depth / 2, z + length / 2);
    this.box('metal', 0.006, depth * 0.8, 0.006, 0, y - depth * 0.4, z + length * 0.1);
  }

  finish(muzzleZ: number, muzzleY: number): WeaponModel {
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, muzzleY, muzzleZ);
    this.root.add(muzzle);
    const disposeMagazine = this.magazine ? batchMeshes(this.magazine) : () => {};
    const disposeBody = batchMeshes(this.root, new Set(this.magazine ? [this.magazine] : []));
    return {
      root: this.root,
      muzzle,
      magazine: this.magazine,
      dispose: () => {
        disposeBody(); disposeMagazine();
        this.geometries.forEach((g) => g.dispose());
        this.materials.forEach((m) => m.dispose());
        this.outline?.dispose();
      },
    };
  }
}

function buildPistol(b: Builder): WeaponModel {
  b.box('metal', 0.03, 0.036, 0.19, 0, 0.042, -0.06);
  b.box('dark', 0.026, 0.02, 0.17, 0, 0.014, -0.05);
  b.cyl('dark', 0.007, 0.03, 0, 0.042, -0.16);
  b.box('dark', 0.032, 0.1, 0.044, 0, -0.04, 0.025, -0.2);
  b.magazinePart(() => {
    b.box('metal', 0.026, 0.085, 0.034, 0, -0.045, 0.028, -0.2);
    b.box('accent', 0.034, 0.008, 0.048, 0, -0.092, 0.04, -0.2);
  });
  b.triggerGuard(0.002, -0.025, 0.05, 0.022);
  b.box('dark', 0.006, 0.01, 0.014, 0, 0.065, -0.14);
  b.box('dark', 0.012, 0.01, 0.012, 0, 0.065, 0.02);
  for (let i = 0; i < 3; i++) b.box('dark', 0.032, 0.03, 0.004, 0, 0.044, 0.01 + i * 0.01);
  return b.finish(-0.178, 0.042);
}

function buildAk(b: Builder): WeaponModel {
  // boîtier + couvercle
  b.box('metal', 0.045, 0.058, 0.36, 0, 0.03, -0.1);
  b.box('dark', 0.04, 0.014, 0.3, 0, 0.066, -0.1);
  // garde-mains bois, tube à gaz, canon
  b.box('wood', 0.05, 0.05, 0.22, 0, 0.022, -0.38);
  b.box('wood', 0.044, 0.024, 0.2, 0, 0.059, -0.38);
  b.cyl('metal', 0.011, 0.26, 0, 0.082, -0.4);
  b.cyl('metal', 0.0095, 0.44, 0, 0.036, -0.52);
  // organes de visée et bouche
  b.box('dark', 0.02, 0.03, 0.03, 0, 0.055, -0.69);
  b.box('dark', 0.006, 0.04, 0.006, 0, 0.09, -0.69);
  b.cyl('dark', 0.0145, 0.05, 0, 0.036, -0.745);
  b.box('dark', 0.022, 0.014, 0.05, 0, 0.098, -0.22);
  // poignée, pontet, crosse
  b.box('wood', 0.036, 0.11, 0.05, 0, -0.07, 0.03, -0.35);
  b.triggerGuard(-0.01, -0.01, 0.075, 0.025);
  b.box('wood', 0.04, 0.07, 0.22, 0, -0.005, 0.19, 0.12);
  b.box('dark', 0.042, 0.11, 0.016, 0, -0.02, 0.305, 0.12);
  // chargeur courbe : segments dont l'inclinaison augmente vers le bas
  b.magazinePart(() => {
    // le sommet dépasse dans le boîtier (dont le dessous est à y≈0) : le chargeur est bien emmanché
    let y = 0.014;
    let z = -0.14;
    const seg = 0.09;
    for (let i = 0; i < 4; i++) {
      const a = 0.08 + 0.17 * i;
      b.box('accent', 0.034, seg, 0.05, 0, y - (Math.cos(a) * seg) / 2, z - (Math.sin(a) * seg) / 2, a);
      y -= Math.cos(a) * seg;
      z -= Math.sin(a) * seg;
    }
  });
  return b.finish(-0.775, 0.036);
}

function buildShotgun(b: Builder): WeaponModel {
  // boîtier, canon et tube-magasin
  b.box('dark', 0.04, 0.06, 0.2, 0, 0.02, -0.02);
  b.box('metal', 0.034, 0.012, 0.18, 0, 0.056, -0.02);
  b.cyl('metal', 0.0165, 0.63, 0, 0.046, -0.405);
  b.cyl('metal', 0.0135, 0.5, 0, 0.012, -0.35);
  b.cyl('dark', 0.017, 0.022, 0, 0.012, -0.612);
  b.cyl('dark', 0.0195, 0.03, 0, 0.046, -0.72);
  b.box('accent', 0.006, 0.014, 0.006, 0, 0.072, -0.715);
  // pompe
  b.box('wood', 0.05, 0.048, 0.17, 0, 0.003, -0.31);
  for (let i = 0; i < 4; i++) b.box('dark', 0.052, 0.05, 0.006, 0, 0.003, -0.255 - i * 0.03);
  // poignée, pontet, crosse
  b.box('wood', 0.036, 0.1, 0.046, 0, -0.06, 0.05, -0.3);
  b.triggerGuard(-0.01, 0.02, 0.07, 0.024);
  b.box('wood', 0.042, 0.085, 0.3, 0, -0.01, 0.25, 0.14);
  b.box('dark', 0.044, 0.12, 0.018, 0, -0.03, 0.405, 0.14);
  // fenêtre d'éjection
  b.box('dark', 0.042, 0.018, 0.06, 0, 0.034, -0.02);
  // cartouche chargée par le dessous du boîtier pendant le rechargement
  b.magazinePart(() => {
    b.cyl('accent', 0.0105, 0.05, 0, -0.03, -0.02);
    b.cyl('metal', 0.0105, 0.012, 0, -0.03, 0.012);
  });
  return b.finish(-0.735, 0.046);
}

function buildSniper(b: Builder): WeaponModel {
  // boîtier, culasse et poignée de verrou
  b.box('metal', 0.04, 0.055, 0.3, 0, 0.03, -0.1);
  b.box('dark', 0.034, 0.02, 0.12, 0, 0.066, 0.0);
  b.box('dark', 0.07, 0.012, 0.012, 0.04, 0.05, 0.03);
  b.box('accent', 0.02, 0.02, 0.02, 0.08, 0.05, 0.03);
  // fût bois, canon long et frein de bouche
  b.box('wood', 0.045, 0.045, 0.36, 0, 0.015, -0.42);
  b.cyl('metal', 0.011, 0.78, 0, 0.04, -0.62);
  b.cyl('dark', 0.017, 0.07, 0, 0.04, -1.03);
  // lunette : tube, tulipe, oculaire, lentilles, montages
  b.cyl('dark', 0.022, 0.34, 0, 0.12, -0.12);
  b.cyl('dark', 0.03, 0.07, 0, 0.12, -0.3);
  b.cyl('dark', 0.028, 0.06, 0, 0.12, 0.07);
  b.cyl('accent', 0.026, 0.004, 0, 0.12, -0.338);
  b.cyl('accent', 0.02, 0.004, 0, 0.12, 0.102);
  b.box('metal', 0.016, 0.05, 0.03, 0, 0.085, -0.2);
  b.box('metal', 0.016, 0.05, 0.03, 0, 0.085, -0.02);
  // poignée, pontet, crosse
  b.box('wood', 0.036, 0.11, 0.05, 0, -0.07, 0.03, -0.35);
  b.triggerGuard(-0.01, -0.01, 0.075, 0.025);
  b.box('wood', 0.04, 0.09, 0.3, 0, -0.01, 0.21, 0.1);
  b.box('wood', 0.034, 0.03, 0.16, 0, 0.055, 0.2, 0.1);
  b.box('dark', 0.042, 0.13, 0.016, 0, -0.02, 0.365, 0.1);
  b.magazinePart(() => {
    b.box('dark', 0.03, 0.07, 0.05, 0, -0.03, -0.1);
    b.box('accent', 0.034, 0.008, 0.054, 0, -0.068, -0.1);
  });
  return b.finish(-1.065, 0.04);
}

function buildBazooka(b: Builder): WeaponModel {
  // tube lance-roquette, bagues, évasement avant et tuyère arrière
  b.cyl('metal', 0.05, 1.05, 0, 0.09, -0.32);
  for (const z of [-0.7, -0.1, 0.1]) b.cyl('dark', 0.054, 0.03, 0, 0.09, z);
  b.cyl('dark', 0.062, 0.07, 0, 0.09, -0.86);
  b.cyl('dark', 0.066, 0.08, 0, 0.09, 0.21);
  // visée
  b.box('dark', 0.01, 0.04, 0.01, 0.03, 0.16, -0.5);
  b.box('dark', 0.012, 0.05, 0.012, 0.03, 0.165, 0.0);
  // poignée arrière, pontet, poignée avant
  b.box('dark', 0.04, 0.04, 0.12, 0, 0.02, 0.02);
  b.box('wood', 0.036, 0.11, 0.05, 0, -0.04, 0.02, -0.3);
  b.triggerGuard(-0.02, -0.03, 0.07, 0.025);
  b.box('wood', 0.04, 0.07, 0.04, 0, 0, -0.4);
  // roquette engagée à l'avant (retirée puis remise au rechargement)
  b.magazinePart(() => {
    b.cyl('accent', 0.04, 0.14, 0, 0.09, -0.9);
    b.cyl('metal', 0.022, 0.08, 0, 0.09, -0.995);
  });
  return b.finish(-1.03, 0.09);
}

function buildGrenadeLauncher(b: Builder): WeaponModel {
  // canon large, bague de bouche, tambour à six chambres
  b.cyl('metal', 0.03, 0.4, 0, 0.045, -0.35);
  b.cyl('dark', 0.034, 0.03, 0, 0.045, -0.55);
  b.cyl('dark', 0.05, 0.1, 0, 0.03, -0.08);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.cyl('accent', 0.012, 0.104, Math.cos(a) * 0.036, 0.03 + Math.sin(a) * 0.036, -0.08);
  }
  // carcasse, garde-main, hausse
  b.box('metal', 0.045, 0.06, 0.2, 0, 0.015, 0.04);
  b.box('wood', 0.05, 0.04, 0.14, 0, -0.01, -0.26);
  b.box('dark', 0.015, 0.05, 0.012, 0, 0.1, -0.02);
  b.box('dark', 0.006, 0.03, 0.006, 0, 0.09, -0.5);
  // poignée, pontet, crosse
  b.box('wood', 0.036, 0.1, 0.046, 0, -0.06, 0.05, -0.3);
  b.triggerGuard(-0.01, 0.02, 0.07, 0.024);
  b.box('wood', 0.04, 0.08, 0.26, 0, -0.005, 0.24, 0.12);
  b.box('dark', 0.042, 0.11, 0.016, 0, -0.02, 0.365, 0.12);
  // grenade glissée dans le tambour pendant le rechargement
  b.magazinePart(() => {
    b.cyl('accent', 0.014, 0.07, 0, -0.03, -0.02);
    b.cyl('metal', 0.014, 0.014, 0, -0.03, 0.025);
  });
  return b.finish(-0.57, 0.045);
}

function buildKnife(b: Builder): WeaponModel {
  // poignée verticale (comme un pistolet), garde, lame et dos de lame
  b.box('dark', 0.032, 0.1, 0.044, 0, -0.04, 0.025, -0.2);
  b.box('accent', 0.034, 0.012, 0.048, 0, -0.09, 0.04, -0.2);
  b.box('metal', 0.014, 0.065, 0.018, 0, 0.035, -0.005);
  b.box('metal', 0.006, 0.05, 0.24, 0, 0.04, -0.13);
  b.box('dark', 0.008, 0.01, 0.24, 0, 0.067, -0.13);
  b.box('metal', 0.006, 0.04, 0.05, 0, 0.035, -0.27, 0.6);
  return b.finish(-0.3, 0.04);
}

const BUILDERS: Record<WeaponId, (b: Builder) => WeaponModel> = {
  pistol: buildPistol,
  ak: buildAk,
  shotgun: buildShotgun,
  sniper: buildSniper,
  bazooka: buildBazooka,
  grenade: buildGrenadeLauncher,
  knife: buildKnife,
};

export function createWeaponModel(id: WeaponId, style: RenderStyle): WeaponModel {
  return BUILDERS[id](new Builder(style));
}
