import * as THREE from 'three';
import type { RenderStyle } from '../../shared/settings';
import { createWeaponModel, type WeaponId } from '../weapons/weaponModels';
import type { Aabb } from '../world/collision';
import type { MapDef } from '../world/mapTypes';
import { toonGradient } from '../world/surfaces';
import { findChestSpots, findGroundSpots, type ChestSpot } from './chestSpots';
import { RARITY } from './rarity';
import { rollLootWeapon, type LootWeapon } from './weaponCatalog';

const CHEST_COUNT = 4;
const CHEST_SCALE = 1.3;
const INTERACT_RANGE = 2.4;
const INTERACT_DOT = 0.5;
const PICKUP_RANGE = 1.3;
/** délai avant ramassage : l'objet doit d'abord retomber */
const PICKUP_DELAY = 0.7;
const LID_OPEN = -1.9;
const GRAVITY = 12;
const OUTLINE = 0x14182a;

export const DRINK_HEAL = 30;
/** kit de soin : rend des PV ; CIAO : rend du bouclier */
export const MEDKIT_HEAL = 50;
export const CIAO_SHIELD = 50;
/** objets posés au sol dès le début de la partie (bien plus nombreux que les coffres) */
const GROUND_COUNT = 18;

/** décalage en z qui centre chaque modèle (origine à la poignée) sur son milieu */
const WEAPON_CENTER_Z: Record<WeaponId, number> = {
  pistol: 0.065,
  ak: 0.23,
  shotgun: 0.16,
  sniper: 0.33,
  bazooka: 0.3,
  grenade: 0.17,
  knife: 0.07,
};

function itemLabel(it: Item): string {
  switch (it.kind) {
    case 'weapon':
      return `${it.weapon!.name} [${RARITY[it.weapon!.rarity].label}]`;
    case 'drink':
      return `BOISSON · ${it.flavor!.toUpperCase()}`;
    case 'medkit':
      return 'TROUSSE DE SOINS';
    default:
      return 'BOUCLIER CIAO';
  }
}

/** Boisson énergisante : une canette colorée par parfum. */
export const FLAVORS = [
  { name: 'Pomme rhubarbe', base: '#8e2f9e', light: '#d9a3e6' },
  { name: 'Kiwi concombre', base: '#2a6a52', light: '#9fd9bf' },
  { name: 'Pêche blanche', base: '#dd6f26', light: '#ffc79a' },
  { name: 'Abricot framboise', base: '#b2224d', light: '#ffa6bf' },
] as const;
export type Flavor = (typeof FLAVORS)[number];

export interface LootEvents {
  onWeapon(weapon: LootWeapon): void;
  /** `false` = inventaire plein : la boisson reste au sol */
  onDrink(flavor: string): boolean;
  /** `false` = PV déjà pleins : le kit reste au sol */
  onMedkit?(): boolean;
  /** `false` = bouclier déjà plein : le CIAO reste au sol */
  onCiao?(): boolean;
}

export interface LootPlayer {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface LootOptions {
  /** emplacements imposés (sinon cherchés autour du point d'apparition) */
  spots?: readonly ChestSpot[];
  /** `true` = tout objet au sol (arme, boisson, soin, bouclier) se ramasse avec E au lieu de se ramasser en marchant dessus */
  manualPickup?: boolean;
  /** `false` = les coffres ne donnent pas de boisson */
  drinks?: boolean;
  /** arme tirée à l'ouverture du coffre `index` (défaut : aléatoire local) */
  roll?(index: number): LootWeapon;
  /** `true` = objets communs (soins, boucliers, armes communes) posés un peu partout au sol */
  ground?: boolean;
}

interface Chest {
  spot: ChestSpot;
  group: THREE.Group;
  lid: THREE.Group;
  /** 0 = fermé, 1 = ouvert */
  open: number;
  opened: boolean;
}

interface Item {
  group: THREE.Group;
  kind: 'weapon' | 'drink' | 'medkit' | 'ciao';
  weapon?: LootWeapon;
  flavor?: string;
  vx: number;
  vy: number;
  vz: number;
  landed: boolean;
  age: number;
  groundY: number;
  restY: number;
  spin: number;
  bobPhase: number;
  dispose(): void;
}

/** Fabrique de matériaux et de géométries partagés, avec contour en mode toon. */
export class Kit {
  readonly geometries: THREE.BufferGeometry[] = [];
  readonly materials: THREE.Material[] = [];
  readonly textures: THREE.Texture[] = [];
  readonly outline: THREE.MeshBasicMaterial | null;

  constructor(readonly toon: boolean) {
    this.outline = toon ? new THREE.MeshBasicMaterial({ color: OUTLINE, side: THREE.BackSide }) : null;
    if (this.outline) this.materials.push(this.outline);
  }

  material(color: THREE.ColorRepresentation, metal = 0, map?: THREE.Texture): THREE.Material {
    const m = this.toon
      ? new THREE.MeshToonMaterial({ color, map, gradientMap: toonGradient() })
      : new THREE.MeshStandardMaterial({ color, map, roughness: metal > 0.5 ? 0.35 : 0.75, metalness: metal });
    this.materials.push(m);
    return m;
  }

  mesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, outlineGrow = 1.06): THREE.Mesh {
    this.geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    if (this.outline) {
      const hull = new THREE.Mesh(geometry, this.outline);
      hull.scale.setScalar(outlineGrow);
      mesh.add(hull);
    }
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }

  dispose(): void {
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
    this.textures.forEach((t) => t.dispose());
  }
}

function canTexture(flavor: (typeof FLAVORS)[number]): THREE.CanvasTexture {
  const w = 512;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, flavor.base);
  g.addColorStop(0.5, flavor.light);
  g.addColorStop(0.62, flavor.base);
  g.addColorStop(1, flavor.base);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // marque « KC » (originale, propre au jeu) en très gros, couchée sur la canette
  ctx.save();
  ctx.translate(w * 0.5, h * 0.44);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'italic 900 380px "Arial Black", Impact, sans-serif';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 14;
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.strokeText('KC', 6, 8);
  const chrome = ctx.createLinearGradient(0, -190, 0, 190);
  chrome.addColorStop(0, '#ffffff');
  chrome.addColorStop(0.5, '#e4e8ef');
  chrome.addColorStop(1, '#a9b0bd');
  ctx.fillStyle = chrome;
  ctx.fillText('KC', 0, 0);
  ctx.restore();

  // ENERGY en bas, nom du parfum le long du flanc
  ctx.fillStyle = flavor.light;
  ctx.textAlign = 'center';
  ctx.font = 'italic 900 78px "Arial Black", Impact, sans-serif';
  ctx.fillText('ENERGY', w * 0.5, h * 0.9);
  ctx.save();
  ctx.translate(w * 0.84, h * 0.44);
  ctx.rotate(-Math.PI / 2);
  ctx.font = '800 34px sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`GOÛT ${flavor.name.toUpperCase()}`, 0, 0);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  // le milieu du dessin tombe sur la génératrice avant du cylindre
  tex.offset.x = 0.5;
  return tex;
}

/** Hauteur de la canette (m) : volontairement surdimensionnée pour être vue de loin. */
const CAN_HEIGHT = 0.5;
const CAN_RADIUS = 0.095;

export function buildCan(kit: Kit, flavor: (typeof FLAVORS)[number]): THREE.Group {
  const can = new THREE.Group();
  const r = CAN_RADIUS;
  const h = CAN_HEIGHT;
  const tex = canTexture(flavor);
  kit.textures.push(tex);
  kit.mesh(can, new THREE.CylinderGeometry(r, r, h * 0.88, 28), kit.material(0xffffff, 0.3, tex));
  const silver = kit.material(0xd8e0ee, 0.95);
  for (const side of [-1, 1]) {
    const cap = kit.mesh(can, new THREE.CylinderGeometry(r * (side > 0 ? 0.88 : 0.92), r, h * 0.06, 28), silver);
    cap.position.y = side * h * 0.47;
    if (side < 0) cap.rotation.x = Math.PI;
  }
  return can;
}

export function buildMedkit(kit: Kit): THREE.Group {
  const g = new THREE.Group();
  const shell = kit.material(0xf4f6fa);
  const red = kit.material(0xe0262f);
  const box = kit.mesh(g, new THREE.BoxGeometry(0.46, 0.28, 0.32), shell);
  box.position.y = 0.14;
  kit.mesh(g, new THREE.BoxGeometry(0.28, 0.02, 0.09), red, 1).position.set(0, 0.285, 0);
  kit.mesh(g, new THREE.BoxGeometry(0.09, 0.02, 0.28), red, 1).position.set(0, 0.285, 0);
  const handle = kit.mesh(g, new THREE.BoxGeometry(0.2, 0.05, 0.05), kit.material(0x8a93a3, 0.6));
  handle.position.set(0, 0.31, 0.12);
  return g;
}

/** CIAO : flacon bleu lumineux. */
export function buildCiao(kit: Kit): THREE.Group {
  const g = new THREE.Group();
  const glass = kit.material(0x37b6ff, 0.2);
  const cap = kit.material(0xf4f6fa, 0.6);
  kit.mesh(g, new THREE.CylinderGeometry(0.12, 0.14, 0.34, 20), glass).position.y = 0.17;
  kit.mesh(g, new THREE.CylinderGeometry(0.06, 0.12, 0.1, 20), glass).position.y = 0.39;
  kit.mesh(g, new THREE.CylinderGeometry(0.06, 0.06, 0.07, 20), cap).position.y = 0.47;
  return g;
}

/** Anneau et rayon de lumière à la couleur de la rareté, pour repérer l'arme de loin. */
function buildHalo(kit: Kit, color: string): THREE.Group {
  const halo = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
  kit.materials.push(mat);
  const ringGeo = new THREE.RingGeometry(0.35, 0.5, 32);
  const beamGeo = new THREE.CylinderGeometry(0.28, 0.28, 2.4, 20, 1, true);
  kit.geometries.push(ringGeo, beamGeo);
  const ring = new THREE.Mesh(ringGeo, mat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = -0.1;
  const beam = new THREE.Mesh(beamGeo, mat.clone());
  kit.materials.push(beam.material as THREE.Material);
  (beam.material as THREE.MeshBasicMaterial).opacity = 0.18;
  beam.position.y = 1.1;
  halo.add(ring, beam);
  return halo;
}

function buildChest(kit: Kit): { group: THREE.Group; lid: THREE.Group } {
  const group = new THREE.Group();
  const wood = kit.material(kit.toon ? 0xf0b25e : 0x6b4527);
  const band = kit.material(kit.toon ? 0x8a9bbd : 0x4a4d52, 0.9);
  const gold = kit.material(kit.toon ? 0xffd23f : 0xb08a2e, 0.8);

  const base = kit.mesh(group, new THREE.BoxGeometry(0.9, 0.42, 0.56), wood);
  base.position.y = 0.21;
  for (const x of [-0.3, 0.3]) kit.mesh(group, new THREE.BoxGeometry(0.07, 0.43, 0.58), band).position.set(x, 0.21, 0);

  // couvercle articulé à l'arrière
  const lid = new THREE.Group();
  lid.position.set(0, 0.42, -0.28);
  group.add(lid);
  const top = kit.mesh(lid, new THREE.BoxGeometry(0.92, 0.18, 0.58), wood);
  top.position.set(0, 0.09, 0.28);
  for (const x of [-0.3, 0.3]) kit.mesh(lid, new THREE.BoxGeometry(0.075, 0.19, 0.6), band).position.set(x, 0.09, 0.28);
  kit.mesh(group, new THREE.BoxGeometry(0.09, 0.11, 0.04), gold).position.set(0, 0.4, 0.29);

  group.scale.setScalar(CHEST_SCALE);
  return { group, lid };
}

/**
 * Coffres posés autour du point d'apparition : on les ouvre (E), ils éjectent une arme et une
 * boisson énergisante qui retombent au sol. Ramassage en marchant dessus.
 */
export class Loot {
  private readonly kit: Kit;
  private readonly chests: Chest[] = [];
  private readonly items: Item[] = [];
  private readonly root = new THREE.Group();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly style: RenderStyle,
    map: MapDef,
    boxes: readonly Aabb[],
    private readonly opts: LootOptions = {},
  ) {
    this.kit = new Kit(style === 'toon');
    const chestSpots = opts.spots ?? findChestSpots(map, boxes, CHEST_COUNT);
    for (const spot of chestSpots) {
      const { group, lid } = buildChest(this.kit);
      group.position.set(spot.x, spot.y, spot.z);
      group.rotation.y = spot.yaw;
      this.root.add(group);
      this.chests.push({ spot, group, lid, open: 0, opened: false });
    }
    if (opts.ground) for (const spot of findGroundSpots(map, boxes, GROUND_COUNT, chestSpots)) this.spawnGround(spot);
    scene.add(this.root);
  }

  get chestCount(): number {
    return this.chests.length;
  }

  /**
   * Avance l'animation et renvoie l'invite à afficher (vide si rien à proximité).
   * `interact` = touche d'ouverture pressée pendant ce pas.
   */
  update(dt: number, p: LootPlayer, interact: boolean, alive: boolean, events: LootEvents): string {
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);

    for (const c of this.chests) {
      if (c.opened) {
        c.open = Math.min(1, c.open + dt * 3);
        c.lid.rotation.x = LID_OPEN * (1 - (1 - c.open) * (1 - c.open));
      }
    }

    const manual = !!this.opts.manualPickup;
    let nearest: Item | null = null;
    let nearestDist = PICKUP_RANGE;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i]!;
      this.stepItem(it, dt);
      if (!alive || !it.landed || it.age < PICKUP_DELAY) continue;
      const d = Math.hypot(it.group.position.x - p.x, it.group.position.z - p.z);
      if (d > PICKUP_RANGE || Math.abs(it.group.position.y - p.y) > 1.5) continue;
      if (manual) {
        if (d < nearestDist) {
          nearest = it;
          nearestDist = d;
        }
        continue;
      }
      if (this.collect(it, events)) this.removeItem(it);
    }

    if (!alive) return '';
    if (nearest) {
      if (!interact) return `E · RAMASSER ${itemLabel(nearest)}`;
      if (this.collect(nearest, events)) this.removeItem(nearest);
      return '';
    }
    let target: Chest | null = null;
    let best = INTERACT_RANGE;
    for (const c of this.chests) {
      if (c.opened) continue;
      const dx = c.spot.x - p.x;
      const dz = c.spot.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > best || Math.abs(c.spot.y - p.y) > 1.5) continue;
      if (d > 0.01 && (dx * fx + dz * fz) / d < INTERACT_DOT) continue;
      best = d;
      target = c;
    }
    if (!target) return '';
    if (interact) {
      this.openChest(target);
      return '';
    }
    return 'E · OUVRIR LE COFFRE';
  }

  /** Arme lâchée par le joueur : jetée devant lui (`yaw` = sa direction de regard), à ramasser de nouveau. */
  drop(weapon: LootWeapon, x: number, y: number, z: number, yaw: number): void {
    this.spawnItem({ x, y, z, yaw: yaw + Math.PI }, 'weapon', weapon.id, weapon);
  }

  /** Remet l'objet au joueur ; `false` = refusé (inventaire plein, déjà au maximum) : il reste au sol. */
  private collect(it: Item, events: LootEvents): boolean {
    switch (it.kind) {
      case 'weapon':
        events.onWeapon(it.weapon!);
        return true;
      case 'drink':
        return events.onDrink(it.flavor!);
      case 'medkit':
        return !!events.onMedkit?.();
      default:
        return !!events.onCiao?.();
    }
  }

  private removeItem(it: Item): void {
    this.root.remove(it.group);
    it.dispose();
    this.items.splice(this.items.indexOf(it), 1);
  }

  private openChest(c: Chest): void {
    c.opened = true;
    const weapon = this.opts.roll?.(this.chests.indexOf(c)) ?? rollLootWeapon(Math.random(), Math.random());
    this.spawnItem(c.spot, 'weapon', weapon.id, weapon);
    if (this.opts.drinks === false) return;
    const flavor = FLAVORS[Math.floor(Math.random() * FLAVORS.length)]!;
    this.spawnItem(c.spot, 'drink', flavor.name, undefined, flavor);
  }

  /** Objet commun posé au sol : soin, bouclier, boisson ou arme commune. */
  /** Pose une arme à terre, immobile, à ramasser. */
  placeWeapon(weapon: LootWeapon, x: number, y: number, z: number): void {
    this.spawnItem({ x, y, z, yaw: 0 }, 'weapon', weapon.id, weapon, undefined, false);
  }

  private spawnGround(spot: ChestSpot): void {
    const r = Math.random();
    if (r < 0.28) this.spawnItem(spot, 'medkit', 'medkit', undefined, undefined, false);
    else if (r < 0.56) this.spawnItem(spot, 'ciao', 'ciao', undefined, undefined, false);
    else if (r < 0.8) {
      const flavor = FLAVORS[Math.floor(Math.random() * FLAVORS.length)]!;
      this.spawnItem(spot, 'drink', flavor.name, undefined, flavor, false);
    } else {
      const weapon = rollLootWeapon(0, Math.random());
      this.spawnItem(spot, 'weapon', weapon.id, weapon, undefined, false);
    }
  }

  private spawnItem(
    c: ChestSpot,
    kind: Item['kind'],
    id: string,
    weapon?: LootWeapon,
    flavor?: (typeof FLAVORS)[number],
    toss = true,
  ): void {
    const kit = new Kit(this.kit.toon);
    const group = new THREE.Group();
    let restY: number;
    let extraDispose: (() => void) | undefined;
    if (kind === 'drink') {
      group.add(buildCan(kit, flavor!));
      restY = CAN_HEIGHT / 2;
    } else if (kind === 'medkit') {
      group.add(buildMedkit(kit), buildHalo(kit, '#ff4d5a'));
      restY = 0.1;
    } else if (kind === 'ciao') {
      group.add(buildCiao(kit), buildHalo(kit, '#37b6ff'));
      restY = 0.1;
    } else {
      // arme posée sur le flanc, canon vers l'avant, centrée sur son milieu
      const model = createWeaponModel(weapon!.model, this.style);
      model.root.rotation.z = Math.PI / 2;
      model.root.position.z = WEAPON_CENTER_Z[weapon!.model];
      model.root.traverse((o) => {
        o.castShadow = true;
      });
      group.add(model.root);
      const halo = buildHalo(kit, RARITY[weapon!.rarity].color);
      group.add(halo);
      extraDispose = model.dispose;
      restY = 0.12;
    }

    const angle = c.yaw + (Math.random() - 0.5) * 1.8 + (kind === 'weapon' ? -0.5 : 0.5);
    const speed = toss ? 1.8 + Math.random() * 0.6 : 0;
    group.position.set(c.x, toss ? c.y + 0.55 : c.y + restY, c.z);
    group.rotation.y = Math.random() * Math.PI * 2;
    this.root.add(group);
    this.items.push({
      group,
      kind,
      weapon,
      flavor: kind === 'drink' ? id : undefined,
      vx: Math.sin(angle) * speed,
      vy: toss ? 4.2 : 0,
      vz: Math.cos(angle) * speed,
      landed: !toss,
      age: toss ? 0 : PICKUP_DELAY,
      groundY: c.y,
      restY,
      spin: 3 + Math.random() * 4,
      bobPhase: Math.random() * 6,
      dispose: () => {
        kit.dispose();
        extraDispose?.();
      },
    });
  }

  private stepItem(it: Item, dt: number): void {
    it.age += dt;
    const g = it.group;
    if (!it.landed) {
      it.vy -= GRAVITY * dt;
      g.position.x += it.vx * dt;
      g.position.y += it.vy * dt;
      g.position.z += it.vz * dt;
      g.rotation.x += it.spin * dt;
      g.rotation.z += it.spin * 0.6 * dt;
      if (g.position.y <= it.groundY + it.restY && it.vy < 0) {
        g.position.y = it.groundY + it.restY;
        if (it.vy < -2.5) {
          it.vy *= -0.3;
          it.vx *= 0.5;
          it.vz *= 0.5;
        } else {
          it.landed = true;
          g.rotation.x = 0;
          g.rotation.z = 0;
        }
      }
      return;
    }
    // au sol : rotation lente et léger flottement pour qu'on le repère
    it.bobPhase += dt * 2.5;
    g.rotation.y += dt * 1.2;
    g.position.y = it.groundY + it.restY + 0.08 + Math.sin(it.bobPhase) * 0.03;
  }

  dispose(): void {
    this.scene.remove(this.root);
    for (const it of this.items) it.dispose();
    this.items.length = 0;
    this.kit.dispose();
  }
}

/** Canette autonome (en main, icônes…) : `dispose` libère géométries, matériaux et texture. */
export function createCanModel(style: RenderStyle, flavorName: string): { root: THREE.Group; dispose(): void } {
  const kit = new Kit(style === 'toon');
  const flavor = FLAVORS.find((f) => f.name === flavorName) ?? FLAVORS[0];
  return { root: buildCan(kit, flavor), dispose: () => kit.dispose() };
}
