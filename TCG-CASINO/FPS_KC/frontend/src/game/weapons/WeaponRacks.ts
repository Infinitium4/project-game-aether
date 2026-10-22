import * as THREE from 'three';
import type { RenderStyle } from '../../shared/settings';
import { createWeaponModel, type WeaponId, type WeaponModel } from './weaponModels';

/** Position le long de la table et centre de l'arme (en z local) pour la centrer sur son emplacement. */
const SLOTS: { id: WeaponId; x: number; centerZ: number }[] = [
  { id: 'pistol', x: -1.4, centerZ: -0.065 },
  { id: 'ak', x: -0.35, centerZ: -0.23 },
  { id: 'shotgun', x: 1.1, centerZ: -0.16 },
];

/** Armes posées sur le flanc, canon vers -X, sur chaque table d'armurerie de la carte. */
export class WeaponRacks {
  private readonly groups: THREE.Group[] = [];
  private readonly models: WeaponModel[] = [];

  constructor(
    private readonly scene: THREE.Scene,
    style: RenderStyle,
    racks: readonly { x: number; y: number; z: number }[],
  ) {
    for (const rack of racks) {
      for (const slot of SLOTS) {
        const model = createWeaponModel(slot.id, style);
        model.root.rotation.z = Math.PI / 2;
        model.root.traverse((o) => {
          o.castShadow = true;
        });
        const pivot = new THREE.Group();
        pivot.rotation.y = Math.PI / 2;
        pivot.position.set(rack.x + slot.x - slot.centerZ, rack.y + 0.03, rack.z);
        pivot.add(model.root);
        scene.add(pivot);
        this.groups.push(pivot);
        this.models.push(model);
      }
    }
  }

  dispose(): void {
    this.scene.remove(...this.groups);
    this.models.forEach((m) => m.dispose());
  }
}
