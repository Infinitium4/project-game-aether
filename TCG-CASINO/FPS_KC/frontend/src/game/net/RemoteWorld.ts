import * as THREE from 'three';
import type { RenderStyle } from '../../shared/settings';
import type { Flag } from '../network/protocol';
import type { PlayerSample } from '../network/netMath';
import { createWeaponModel, type WeaponModel } from '../weapons/weaponModels';
import { createCosmeticModel, type CosmeticModel } from '../player/CosmeticModel';

/** Couleurs d'équipe : 1 rouge, 2 bleue (CTF / rouge contre bleu), puis une palette. */
export const TEAM_COLORS = [0xff4d5e, 0x3b86ff, 0x3fcf86, 0xffd23f, 0x9b5cff, 0xff9a3c, 0x2ec4c6, 0xff7ad9];
export const teamColor = (teamId: number): number => TEAM_COLORS[(Math.max(1, teamId) - 1) % TEAM_COLORS.length]!;
export const teamCss = (teamId: number): string => `#${teamColor(teamId).toString(16).padStart(6, '0')}`;

/** durée (s) pendant laquelle un tir récent oriente le joueur vers sa cible */
const SHOT_FACING_S = 0.6;

interface Avatar {
  model: CosmeticModel;
  skinId: string;
  group: THREE.Group;
  legs: THREE.Object3D[];
  weapon: WeaponModel;
  label: THREE.Sprite;
  labelTexture: THREE.CanvasTexture;
  yaw: number;
  phase: number;
  shotAt: number;
}

function nameSprite(name: string, color: number): { sprite: THREE.Sprite; texture: THREE.CanvasTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.font = '800 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 8;
  ctx.strokeStyle = '#14182a';
  ctx.strokeText(name, 128, 34, 240);
  ctx.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
  ctx.fillText(name, 128, 34, 240);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, fog: false }));
  sprite.scale.set(1.6, 0.4, 1);
  sprite.position.y = 2.15;
  return { sprite, texture };
}

/**
 * Server-owned outfits with animated legs, team shoulder bands and name labels.
 * Position is interpolated; facing follows movement and recent shots.
 */
export class RemotePlayers {
  private readonly avatars = new Map<string, Avatar>();
  private readonly root = new THREE.Group();

  constructor(private readonly scene: THREE.Scene, private readonly style: RenderStyle) {
    scene.add(this.root);
  }

  private build(name: string, teamId: number, skinId: string): Avatar {
    const color = teamColor(teamId);
    const group = new THREE.Group();
    const model = createCosmeticModel(skinId, null, color);
    model.root.scale.setScalar(0.82);
    model.root.rotation.y = Math.PI;
    group.add(model.root);
    const legs = model.legs;

    const weapon = createWeaponModel('ak', this.style);
    weapon.root.scale.setScalar(0.8);
    weapon.root.position.set(0.1, 1.0, -0.12);
    weapon.root.traverse((o) => {
      o.castShadow = true;
    });
    group.add(weapon.root);

    const { sprite, texture } = nameSprite(name, color);
    group.add(sprite);
    this.root.add(group);
    return { model, skinId, group, legs, weapon, label: sprite, labelTexture: texture, yaw: 0, phase: Math.random() * 6, shotAt: -1 };
  }

  /** Oriente `id` vers `dir` pour un court instant (il vient de tirer). */
  notifyShot(id: string, dir: THREE.Vector3, now: number): void {
    const a = this.avatars.get(id);
    if (!a) return;
    a.yaw = Math.atan2(-dir.x, -dir.z);
    a.shotAt = now;
  }

  /**
   * Met à jour les avatars : crée ceux qui apparaissent, retire ceux qui partent.
   * `info` donne nom, équipe et état vivant ; `skip` = soi-même.
   */
  update(
    dt: number,
    now: number,
    samples: ReadonlyMap<string, PlayerSample>,
    info: ReadonlyMap<string, { name: string; team: number; alive: boolean; skinId?: string }>,
    skip: string,
  ): void {
    for (const [id, avatar] of this.avatars) {
      if (!samples.has(id) || !info.has(id)) {
        this.root.remove(avatar.group);
        this.disposeAvatar(avatar);
        this.avatars.delete(id);
      }
    }
    for (const [id, s] of samples) {
      if (id === skip) continue;
      const meta = info.get(id);
      if (!meta) continue;
      let a = this.avatars.get(id);
      if(a && a.skinId!==(meta.skinId??'scout')) { this.root.remove(a.group);this.disposeAvatar(a);this.avatars.delete(id);a=undefined; }
      if (!a) {
        a = this.build(meta.name, meta.team, meta.skinId ?? 'scout');
        this.avatars.set(id, a);
      }
      a.group.visible = meta.alive;
      if (!meta.alive) continue;
      a.group.position.set(s.x, s.y, s.z);
      const speed = Math.hypot(s.vx, s.vz);
      if (now - a.shotAt > SHOT_FACING_S && speed > 0.3) {
        const target = Math.atan2(-s.vx, -s.vz);
        let d = target - a.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        a.yaw += d * Math.min(1, dt * 10);
      }
      a.group.rotation.y = a.yaw;
      a.phase += speed * dt * 2.2;
      const swing = Math.min(speed / 6, 1) * 0.7;
      a.legs[0]!.rotation.x = Math.sin(a.phase) * swing;
      a.legs[1]!.rotation.x = -Math.sin(a.phase) * swing;
    }
  }

  dispose(): void {
    for (const a of this.avatars.values()) this.disposeAvatar(a);
    this.avatars.clear();
    this.scene.remove(this.root);
  }

  private disposeAvatar(a: Avatar): void {
    a.model.dispose();
    a.weapon.dispose();
    a.labelTexture.dispose();
    (a.label.material as THREE.Material).dispose();
  }
}

/** Drapeaux de capture et zone de la battle royale, pilotés par les snapshots. */
export class ObjectiveViews {
  private readonly flags = new Map<number, THREE.Group>();
  private readonly zone: THREE.Mesh;
  private readonly zoneMaterial: THREE.MeshBasicMaterial;
  private readonly zoneGeometry: THREE.CylinderGeometry;
  private readonly poleGeometry = new THREE.CylinderGeometry(0.05, 0.05, 2.6, 8);
  private readonly clothGeometry = new THREE.BoxGeometry(0.9, 0.55, 0.05);
  private readonly materials: THREE.Material[] = [];

  constructor(private readonly scene: THREE.Scene) {
    this.zoneGeometry = new THREE.CylinderGeometry(1, 1, 40, 96, 1, true);
    this.zoneMaterial = new THREE.MeshBasicMaterial({ color: 0xff4d5e, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false, fog: false });
    this.zone = new THREE.Mesh(this.zoneGeometry, this.zoneMaterial);
    this.zone.visible = false;
    this.zone.position.y = 20;
    scene.add(this.zone);
  }

  setZone(zone: { center: { x: number; z: number }; radius: number } | null): void {
    this.zone.visible = !!zone;
    if (!zone) return;
    this.zone.position.x = zone.center.x;
    this.zone.position.z = zone.center.z;
    this.zone.scale.set(Math.max(zone.radius, 0.01), 1, Math.max(zone.radius, 0.01));
  }

  setFlags(flags: readonly Flag[], time: number): void {
    for (const f of flags) {
      let g = this.flags.get(f.team_id);
      if (!g) {
        g = new THREE.Group();
        const mat = new THREE.MeshBasicMaterial({ color: teamColor(f.team_id), side: THREE.DoubleSide, fog: false });
        const poleMat = new THREE.MeshBasicMaterial({ color: 0xdadde6 });
        this.materials.push(mat, poleMat);
        const pole = new THREE.Mesh(this.poleGeometry, poleMat);
        pole.position.y = 1.3;
        const cloth = new THREE.Mesh(this.clothGeometry, mat);
        cloth.position.set(0.47, 2.25, 0);
        g.add(pole, cloth);
        this.scene.add(g);
        this.flags.set(f.team_id, g);
      }
      // un drapeau porté flotte au-dessus de la tête du porteur
      g.position.set(f.position.x, f.position.y + (f.status === 'carried' ? 1.6 : 0), f.position.z);
      g.rotation.y = Math.sin(time * 2) * 0.15;
    }
  }

  dispose(): void {
    this.scene.remove(this.zone, ...this.flags.values());
    this.zoneGeometry.dispose();
    this.zoneMaterial.dispose();
    this.poleGeometry.dispose();
    this.clothGeometry.dispose();
    this.materials.forEach((m) => m.dispose());
    this.flags.clear();
  }
}
