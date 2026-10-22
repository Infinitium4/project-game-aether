import * as THREE from 'three';
import type { RenderStyle } from '../../shared/settings';
import type { MapDef } from '../world/mapTypes';
import { toonGradient } from '../world/surfaces';

const HITS_TO_DOWN = 4;
const RESPAWN_DELAY = 3;
const FALL_TIME = 0.35;
const WOBBLE_TIME = 0.4;

interface Target {
  group: THREE.Group;
  plate: THREE.Mesh;
  hp: number;
  respawnIn: number;
  /** 0 = debout, 1 = à terre */
  fall: number;
  wobble: number;
}

/** Silhouette de tir en tôle (pieds à l'origine, face vers +Z), agrandissable pour le contour. */
function silhouetteGeometry(grow = 1, depth = 0.03): THREE.ExtrudeGeometry {
  const pts: [number, number][] = [
    [-0.25, 0.35], [0.25, 0.35], [0.27, 1.3], [0.32, 1.45], [0.16, 1.52], [0.13, 1.58],
    [0.14, 1.75], [0, 1.82], [-0.14, 1.75], [-0.13, 1.58], [-0.16, 1.52], [-0.32, 1.45], [-0.27, 1.3],
  ];
  // agrandissement autour du centre de la silhouette (0, 1.08)
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x * grow, 1.08 + (y - 1.08) * grow)));
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
}

/** Cibles d'entraînement purement locales (aucun lien avec le serveur). */
export class Targets {
  readonly meshes: THREE.Mesh[] = [];
  private byMesh = new Map<THREE.Object3D, Target>();
  private plateGeometry = silhouetteGeometry();
  private standGeometry = new THREE.BoxGeometry(0.05, 0.4, 0.05);
  private plateMaterial: THREE.Material;
  private standMaterial: THREE.Material;
  private outlineGeometry: THREE.ExtrudeGeometry | null = null;
  private outlineMaterial: THREE.MeshBasicMaterial | null = null;

  constructor(private readonly scene: THREE.Scene, style: RenderStyle, map: MapDef) {
    const toon = style === 'toon';
    this.plateMaterial = toon
      ? new THREE.MeshToonMaterial({ color: 0xff4d5e, gradientMap: toonGradient() })
      : new THREE.MeshStandardMaterial({ color: 0xd2d0c6, roughness: 0.55, metalness: 0.25 });
    this.standMaterial = toon
      ? new THREE.MeshToonMaterial({ color: 0x2b3350, gradientMap: toonGradient() })
      : new THREE.MeshStandardMaterial({ color: 0x2a2c2e, roughness: 0.7, metalness: 0.6 });
    if (toon) {
      // contour : même silhouette, agrandie, légèrement derrière la plaque
      this.outlineGeometry = silhouetteGeometry(1.14, 0.05);
      this.outlineMaterial = new THREE.MeshBasicMaterial({ color: 0x14182a });
    }

    for (const [x, y, z] of map.targets) {
      const group = new THREE.Group();
      group.position.set(x, y, z);
      group.rotation.y = Math.atan2(map.spawn.x - x, map.spawn.z - z);
      const plate = new THREE.Mesh(this.plateGeometry, this.plateMaterial);
      plate.castShadow = true;
      plate.receiveShadow = true;
      const stand = new THREE.Mesh(this.standGeometry, this.standMaterial);
      stand.position.set(0, 0.2, 0.015);
      stand.castShadow = true;
      group.add(plate, stand);
      if (this.outlineGeometry && this.outlineMaterial) {
        const outline = new THREE.Mesh(this.outlineGeometry, this.outlineMaterial);
        outline.position.z = -0.01;
        group.add(outline);
      }
      scene.add(group);
      this.meshes.push(plate);
      this.byMesh.set(plate, { group, plate, hp: HITS_TO_DOWN, respawnIn: 0, fall: 0, wobble: 0 });
    }
  }

  /** Applique un impact ; retourne `true` si la cible tombe sous ce tir. */
  hit(object: THREE.Object3D, damage: number): boolean {
    const t = this.byMesh.get(object);
    if (!t || t.hp <= 0) return false;
    t.hp -= damage;
    t.wobble = WOBBLE_TIME;
    if (t.hp <= 0) {
      t.respawnIn = RESPAWN_DELAY;
      return true;
    }
    return false;
  }

  isActive(object: THREE.Object3D): boolean {
    const t = this.byMesh.get(object);
    return !!t && t.hp > 0;
  }

  update(dt: number): void {
    for (const t of this.byMesh.values()) {
      if (t.hp <= 0) {
        t.respawnIn -= dt;
        if (t.respawnIn <= 0) t.hp = HITS_TO_DOWN;
      }
      const target = t.hp <= 0 ? 1 : 0;
      const step = dt / FALL_TIME;
      t.fall = t.fall < target ? Math.min(target, t.fall + step) : Math.max(target, t.fall - step);
      if (t.wobble > 0) t.wobble = Math.max(0, t.wobble - dt);
      const wobble = (t.wobble / WOBBLE_TIME) * 0.1 * Math.sin(t.wobble * 45);
      t.group.rotation.x = -t.fall * (Math.PI / 2) + wobble;
    }
  }

  dispose(): void {
    for (const t of this.byMesh.values()) this.scene.remove(t.group);
    this.plateGeometry.dispose();
    this.standGeometry.dispose();
    this.plateMaterial.dispose();
    this.standMaterial.dispose();
    this.outlineGeometry?.dispose();
    this.outlineMaterial?.dispose();
    this.byMesh.clear();
    this.meshes.length = 0;
  }
}
