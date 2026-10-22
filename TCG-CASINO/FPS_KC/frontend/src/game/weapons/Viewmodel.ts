import * as THREE from 'three';
import type { RenderStyle } from '../../shared/settings';
import { addHands } from './hands';
import { createReloadRig, type ReloadRig } from './reloadAnim';
import { createWeaponModel, type WeaponId, type WeaponModel } from './weaponModels';

/** Position de la poignée dans le repère caméra. */
const POSE: Record<WeaponId, [number, number, number]> = {
  pistol: [0.12, -0.12, -0.36],
  ak: [0.15, -0.17, -0.45],
  shotgun: [0.15, -0.17, -0.45],
  sniper: [0.15, -0.17, -0.45],
  bazooka: [0.2, -0.19, -0.42],
  grenade: [0.15, -0.17, -0.45],
  knife: [0.13, -0.14, -0.36],
};

/** Arme tenue en vue subjective, rattachée à la caméra (qui doit être dans la scène). */
export class Viewmodel {
  private readonly models = new Map<WeaponId, WeaponModel>();
  private readonly disposeHands: (() => void)[] = [];
  private readonly rigs = new Map<WeaponId, ReloadRig>();
  private current: WeaponId;
  private kick = 0;
  private swap = 0;
  private reload = 0;
  private reloadT = -1;
  private hidden = false;
  private scoped = false;
  private thirdPerson = false;
  private slashT = 0;

  constructor(private readonly camera: THREE.Camera, private readonly style: RenderStyle, initial: WeaponId) {
    this.current = initial;
    this.ensureModel(initial).root.visible = true;
    this.place();
  }

  private ensureModel(id: WeaponId): WeaponModel {
    const cached = this.models.get(id);
    if (cached) return cached;
    const model = createWeaponModel(id, this.style);
    const hands = addHands(model.root, id, this.style);
    this.disposeHands.push(hands.dispose);
    const rig = createReloadRig(id, model.magazine, hands.support);
    rig.update(-1);
    this.rigs.set(id, rig);
    model.root.visible = false;
    model.root.traverse((o) => { o.frustumCulled = false; });
    this.camera.add(model.root);
    this.models.set(id, model);
    return model;
  }

  select(id: WeaponId): void {
    if (id === this.current) return;
    this.ensureModel(id);
    this.models.get(this.current)!.root.visible = false;
    this.rigs.get(this.current)!.update(-1);
    this.reloadT = -1;
    this.current = id;
    this.models.get(id)!.root.visible = this.shown();
    this.swap = 1;
  }

  /** Masque l'arme et les mains (au volant, par exemple). */
  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    this.models.get(this.current)!.root.visible = this.shown();
  }

  /** Vue à la troisième personne : l'arme tenue vient du corps du joueur, pas de la caméra. */
  setThirdPerson(on: boolean): void {
    if (on === this.thirdPerson) return;
    this.thirdPerson = on;
    this.models.get(this.current)!.root.visible = this.shown();
  }

  private shown(): boolean {
    return !this.hidden && !this.scoped && !this.thirdPerson;
  }

  /** Cache l'arme quand la lunette occupe tout l'écran. */
  setScoped(scoped: boolean): void {
    this.scoped = scoped;
    this.models.get(this.current)!.root.visible = this.shown();
  }

  /** Coup de couteau : balayage de gauche à droite. */
  slash(): void {
    this.slashT = 1;
  }

  /** `strength` ≈ 1 pour un tir standard. */
  fire(strength: number): void {
    this.kick = Math.min(1.5, this.kick + strength);
  }

  /** `reloadTime` : durée (s) du rechargement, pour caler le retrait / la remise du chargeur. */
  update(dt: number, reloading: boolean, reloadTime = 1.6): void {
    this.kick *= Math.exp(-dt * 14);
    this.swap = Math.max(0, this.swap - dt * 4);
    this.slashT = Math.max(0, this.slashT - dt * 4.5);
    this.reload += ((reloading ? 1 : 0) - this.reload) * Math.min(1, dt * 10);
    if (!reloading) this.reloadT = -1;
    else this.reloadT = this.reloadT < 0 ? 0 : this.reloadT + dt / Math.max(0.3, reloadTime);
    this.rigs.get(this.current)!.update(this.reloadT);
    this.place();
  }

  muzzleWorld(out: THREE.Vector3): THREE.Vector3 {
    const m = this.models.get(this.current)!;
    m.root.updateWorldMatrix(true, true);
    return m.muzzle.getWorldPosition(out);
  }

  private place(): void {
    const root = this.models.get(this.current)!.root;
    const [x, y, z] = POSE[this.current];
    // rechargement : l'arme monte et se couche sur le côté pour montrer le chargeur à la main gauche
    const dip = this.swap * this.swap * 0.25 - this.reload * 0.15;
    const swing = this.slashT > 0 ? Math.sin((1 - this.slashT) * Math.PI) : 0;
    root.position.set(x - this.reload * 0.03 - swing * 0.16, y - dip + swing * 0.03, z + this.kick * 0.035 + this.reload * 0.04 - swing * 0.12);
    root.rotation.set(this.kick * 0.05 + this.reload * 0.35 + this.swap * 0.6 + swing * 0.2, 0.03 + this.reload * 0.15 + swing * 0.9, this.reload * -0.55 - swing * 0.6);
  }

  dispose(): void {
    for (const m of this.models.values()) {
      this.camera.remove(m.root);
      m.dispose();
    }
    this.models.clear();
    this.rigs.clear();
    this.disposeHands.forEach((d) => d());
    this.disposeHands.length = 0;
  }
}
