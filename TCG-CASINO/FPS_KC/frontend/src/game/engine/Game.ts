import * as THREE from 'three';
import { Bots } from '../bots/Bots';
import { firstHit } from '../bots/geometry';
import { Vehicles, type Vehicle } from '../vehicles/Vehicles';
import { InputManager } from '../input/InputManager';
import { DrinkView } from '../loot/DrinkView';
import { CIAO_SHIELD, DRINK_HEAL, Loot, MEDKIT_HEAL } from '../loot/Loot';
import type { Aabb } from '../world/collision';
import { PlayerAvatar } from '../player/PlayerAvatar';
import { createPlayerState, stepPlayer, EYE_HEIGHT, MAX_SPEED, type MoveIntent, type PlayerState } from '../player/playerPhysics';
import { HudStore, type HudState } from '../ui/hudStore';
import { renderCanIcons, renderWeaponIcons } from '../ui/icons';
import { Minimap } from '../ui/Minimap';
import { Tracers } from '../weapons/Tracers';
import { Targets } from '../weapons/Targets';
import { BAZOOKA, GRENADE_LAUNCHER, KNIFE, PISTOL, SHOTGUN, SNIPER, TRAINING_RIFLE, WeaponState } from '../weapons/weaponState';
import { BLAST, Projectiles, type ProjectileKind } from '../weapons/Projectiles';
import { rollLootWeapon } from '../loot/weaponCatalog';
import { TRAINING_WEAPONS } from '../loot/trainingCatalog';
import { SkyDrop } from '../intro/SkyDrop';
import { Viewmodel } from '../weapons/Viewmodel';
import { WeaponRacks } from '../weapons/WeaponRacks';
import type { WeaponId } from '../weapons/weaponModels';
import { Arena } from '../world/Arena';
import { solidBoxes, type MapDef } from '../world/mapTypes';
import type { Settings } from '../../shared/settings';
import { createRenderer, type GameRenderer, type RenderBackend } from './createRenderer';
import { AdaptiveResolution } from './AdaptiveResolution';
import { GameLoop } from './GameLoop';

const MOUSE_RAD_PER_PX = 0.0022;
const MAX_PITCH = Math.PI / 2 - 0.01;
const MAX_RANGE = 200;
const VOID_Y = -20;
/** TEST : on commence (et on réapparaît) à moitié vie ; la régénération s'arrête là, seules les boissons soignent au-delà. */
const START_HEALTH = 50;
const MAX_DRINKS = 3;
/** touches des cases de boisson (les deux armes occupent 1 et 2) */
const DRINK_KEYS = ['Digit3', 'Digit4', 'Digit5'] as const;
const DRINK_LABELS = ['3', '4', '5'] as const;
/** nombre d'armes portées en même temps */
const LOADOUT_SIZE = 2;
/** vitesse de transition de la visée (1/s) */
const AIM_SPEED = 12;
/** caméra troisième personne : recul, décalage latéral (épaule droite) et hauteur par rapport aux yeux */
const THIRD_DIST = 3.2;
const THIRD_SHOULDER = 0.55;
const THIRD_LIFT = 0.2;
const DRINK_TIME = 1.7;

const WEAPON_SLOTS = [
  { id: 'pistol', key: 'Digit1', name: 'PISTOLET', recoil: 0.008 },
  { id: 'ak', key: 'Digit2', name: 'AK', recoil: 0.011 },
  { id: 'shotgun', key: 'Digit3', name: 'FUSIL À POMPE', recoil: 0.04 },
  { id: 'sniper', key: 'Digit4', name: 'SNIPER', recoil: 0.03 },
  { id: 'bazooka', key: 'Digit5', name: 'BAZOOKA', recoil: 0.05 },
  { id: 'grenade', key: 'Digit6', name: 'LANCE-GRENADES', recoil: 0.035 },
  { id: 'knife', key: 'Digit7', name: 'COUTEAU', recoil: 0 },
] as const satisfies readonly { id: WeaponId; key: string; name: string; recoil: number }[];
type WeaponSlot = (typeof WEAPON_SLOTS)[number];

export interface GameOptions {
  container: HTMLElement;
  hud: HudStore;
  settings: Settings;
  map: MapDef;
  onLockChange(locked: boolean): void;
}

/**
 * Orchestre rendu, simulation et entrées du mode d'entraînement local.
 * Vit en dehors de React : l'UI ne communique que via `HudStore` et `onLockChange`.
 */
export class Game {
  private readonly resolution: AdaptiveResolution;
  private renderer!: GameRenderer;
  private backend!: RenderBackend;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(85, 1, 0.05, 200);
  private arena!: Arena;
  private targets!: Targets;
  private tracers!: Tracers;
  private minimap!: Minimap;
  private viewmodel!: Viewmodel;
  private avatar!: PlayerAvatar;
  private readonly camRay = new THREE.Raycaster();
  /** vue à la troisième personne active cette image (hors lunette, hors véhicule) */
  private thirdView = false;
  private scoped = false;
  private camDist = 0;
  private bots?: Bots;
  private vehicles?: Vehicles;
  private driving: Vehicle | null = null;
  private camYaw = 0;
  private shake = 0;
  private racks?: WeaponRacks;
  private loot?: Loot;
  private drinkView!: DrinkView;
  private drinks: string[] = [];
  private drinkLeft = 0;
  private slotKey = '';
  private lastFullToast = 0;
  private input!: InputManager;
  private loop!: GameLoop;
  private resizeObserver?: ResizeObserver;
  private disposed = false;

  private player: PlayerState;
  private prevX: number;
  private prevY: number;
  private prevZ: number;
  private yaw = 0;
  private pitch = 0;
  private readonly weapons: Record<WeaponId, WeaponState> = {
    pistol: new WeaponState(PISTOL),
    ak: new WeaponState(TRAINING_RIFLE),
    shotgun: new WeaponState(SHOTGUN),
    sniper: new WeaponState(SNIPER),
    bazooka: new WeaponState(BAZOOKA),
    grenade: new WeaponState(GRENADE_LAUNCHER),
    knife: new WeaponState(KNIFE),
  };
  /** armes portées (cases 1 et 2) et case en main */
  private loadout: WeaponSlot[] = [WEAPON_SLOTS[1], WEAPON_SLOTS[0]];
  private loadoutIndex = 0;
  private slot: WeaponSlot = WEAPON_SLOTS[1];
  private weapon = this.weapons.ak;
  private boxes: Aabb[];
  private destroyed = 0;
  private kills = 0;
  private deaths = 0;
  private health = START_HEALTH;
  private shield = 100;
  private sinceDamage = 0;
  private dead = false;
  private deadLeft = 0;

  private readonly intent: MoveIntent = { forward: 0, strafe: 0, jump: false, sprint: false, yaw: 0 };
  private readonly mouse = { dx: 0, dy: 0 };
  private readonly raycaster = new THREE.Raycaster();
  private readonly muzzle = new THREE.Vector3();
  private readonly endPoint = new THREE.Vector3();
  private readonly camRight = new THREE.Vector3();
  private readonly camDir = new THREE.Vector3();
  private readonly camOffset = new THREE.Vector3();
  private readonly dropAnchor = new THREE.Vector3();
  private readonly pelletDir = new THREE.Vector3();
  private readonly pelletUp = new THREE.Vector3();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');

  /** recul (rad) : relève la visée à chaque tir puis retombe vers 0 */
  private recoil = 0;
  private projectiles!: Projectiles;
  /** entrée en matière de la grande carte (géant, roquette, planeur), `null` sinon */
  private drop: SkyDrop | null = null;
  private fogBase: { near: number; far: number } | null = null;
  /** grossissement courant (1 = pas de visée) et cran de lunette (0 = zoom de base, 1 = double) */
  private zoom = 1;
  private scopeLevel = 0;
  private swayT = 0;
  private bobPhase = 0;
  private bobAmount = 0;

  private fpsFrames = 0;
  private fpsTime = 0;

  constructor(private readonly opts: GameOptions) {
    this.resolution = new AdaptiveResolution(opts.settings.graphicsQuality);
    const { spawn } = opts.map;
    this.player = createPlayerState(spawn.x, spawn.y, spawn.z);
    this.prevX = spawn.x;
    this.prevY = spawn.y;
    this.prevZ = spawn.z;
    this.boxes = solidBoxes(opts.map);
  }

  /** Initialise le renderer (asynchrone à cause de WebGPU) puis la scène. */
  async init(): Promise<void> {
    const handle = await createRenderer(this.opts.settings.renderStyle, this.opts.settings.graphicsQuality);
    if (this.disposed) {
      handle.renderer.dispose();
      return;
    }
    this.renderer = handle.renderer;
    this.backend = handle.backend;
    this.opts.container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';

    this.arena = new Arena(this.scene, this.opts.settings.renderStyle, this.opts.map, this.opts.settings.graphicsQuality);
    this.targets = new Targets(this.scene, this.opts.settings.renderStyle, this.opts.map);
    this.tracers = new Tracers(this.scene, this.opts.settings.renderStyle);
    if (this.opts.settings.bots > 0) {
      this.bots = new Bots({
        scene: this.scene,
        style: this.opts.settings.renderStyle,
        map: this.opts.map,
        boxes: this.boxes,
        count: this.opts.settings.bots,
        skill: this.opts.settings.botSkill,
        tracers: this.tracers,
        onPlayerHit: (damage, headshot) => this.takeDamage(damage, headshot),
      });
      this.opts.hud.patch({ botsTotal: this.bots.count, botsAlive: this.bots.count });
    }
    if (this.opts.settings.vehicles) {
      this.vehicles = new Vehicles({
        scene: this.scene,
        style: this.opts.settings.renderStyle,
        map: this.opts.map,
        boxes: this.boxes,
        onExplosion: (x, z, radius, v) => this.onExplosion(x, z, radius, v),
        onRunOver: (x, z, speed, v) => this.onRunOver(x, z, speed, v),
        onCrash: (v, impact) => {
          if (v === this.driving) this.shake = Math.max(this.shake, Math.min(1, impact / 18));
        },
      });
    }
    this.minimap = new Minimap(this.opts.container, this.opts.settings.renderStyle, this.opts.map);
    this.raycaster.far = MAX_RANGE;
    this.scene.add(this.camera);
    const { weaponRacks } = this.opts.map;
    if (weaponRacks) this.racks = new WeaponRacks(this.scene, this.opts.settings.renderStyle, weaponRacks);
    this.loot = new Loot(this.scene, this.opts.settings.renderStyle, this.opts.map, this.boxes, {
      ground: true,
      manualPickup: true,
      roll: () => rollLootWeapon(Math.random(), Math.random(), TRAINING_WEAPONS),
    });
    if (this.opts.map.id === 'range') {
      // champ de tir : toutes les armes alignées par terre devant le tireur
      const { spawn } = this.opts.map;
      TRAINING_WEAPONS.forEach((w, i) => this.loot!.placeWeapon(w, (i - (TRAINING_WEAPONS.length - 1) / 2) * 3, spawn.y, spawn.z - 3));
    }
    this.projectiles = new Projectiles({
      scene: this.scene,
      style: this.opts.settings.renderStyle,
      solids: this.arena.meshes,
      living: () => [
        ...this.targets.meshes.filter((m) => this.targets.isActive(m)),
        ...(this.bots?.activeMeshes() ?? []),
        ...(this.vehicles?.meshes() ?? []),
      ],
      onExplode: (x, y, z, kind) => this.onBlast(x, y, z, kind),
    });
    this.drinkView = new DrinkView(this.camera, this.opts.settings.renderStyle);
    this.viewmodel = new Viewmodel(this.camera, this.opts.settings.renderStyle, this.slot.id);
    this.avatar = new PlayerAvatar(this.opts.settings.renderStyle);
    this.avatar.setWeapon(this.slot.id);
    this.avatar.root.visible = false;
    this.scene.add(this.avatar.root);

    this.input = new InputManager(this.renderer.domElement, this.opts.onLockChange);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.opts.container);
    this.resize();

    this.opts.hud.patch({
      ammo: this.weapon.ammo,
      magSize: this.weapon.config.magSize,
      weaponName: this.slot.name,
      health: START_HEALTH,
      weaponIcons: renderWeaponIcons(this.opts.settings.renderStyle) ?? {},
      drinkIcons: renderCanIcons(),
      backend: this.backend === 'webgpu' ? 'WebGPU' : 'WebGL2',
    });

    this.loop = new GameLoop({
      update: (dt) => this.update(dt),
      render: (alpha, dt) => this.render(alpha, dt),
    });
    this.loop.start();
    if (this.opts.map.id === 'battle-royale') this.startDrop();
  }

  requestLock(): void {
    this.input?.requestLock();
  }

  applySettings(): void {
    this.applyFov();
  }

  /** Champ de vision réglé, resserré par le grossissement de la visée (le zoom divise la tangente du demi-angle). */
  private applyFov(): void {
    const half = (this.opts.settings.fov * Math.PI) / 360;
    const fov = (2 * Math.atan(Math.tan(half) / this.zoom) * 180) / Math.PI;
    if (Math.abs(fov - this.camera.fov) < 1e-4) return;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.opts.container;
    if (w === 0 || h === 0) return;
    this.renderer.setPixelRatio(this.resolution.resize(w, h, window.devicePixelRatio));
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.applyFov();
  }

  private update(dt: number): void {
    this.prevX = this.player.x;
    this.prevY = this.player.y;
    this.prevZ = this.player.z;
    this.targets.update(dt);
    this.tracers.update(dt);
    this.projectiles.update(dt);
    if (this.drop?.phase === 'landed') {
      this.drop.idle(dt);
      if (this.drop.finished) this.endDrop();
    }
    this.viewmodel.update(dt, this.weapon.reloading, this.weapon.config.reloadTime);
    this.recoil *= Math.exp(-dt * 9);
    // menu ouvert : le monde continue (pas de pause) ; sans verrou, l'InputManager ne remonte aucune touche

    if (this.dead) {
      this.input.consumeMouse(this.mouse);
      this.deadLeft -= dt;
      this.updateAim(dt, false);
      if (this.deadLeft <= 0) this.revive();
      this.vehicles?.update(dt);
      this.bots?.update(dt, { x: this.player.x, y: this.player.y, z: this.player.z, alive: false, fired: false });
      return;
    }

    this.vehicles?.update(dt);
    this.shake *= Math.exp(-dt * 4);
    if (this.drop && this.drop.phase !== 'landed') {
      this.updateDrop(dt);
      return;
    }
    if (this.driving) {
      this.updateAim(dt, false);
      this.drive(dt);
      return;
    }

    const { settings } = this.opts;
    this.input.consumeMouse(this.mouse);
    // en visée, la souris est ralentie du même facteur que le grossissement
    const k = (MOUSE_RAD_PER_PX * settings.sensitivity) / this.zoom;
    this.yaw -= this.mouse.dx * k;
    this.pitch -= this.mouse.dy * k * (settings.invertY ? -1 : 1);
    this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch));

    const i = this.intent;
    i.forward = (this.input.isDown('KeyW') || this.input.isDown('KeyZ') ? 1 : 0) - (this.input.isDown('KeyS') ? 1 : 0);
    i.strafe = (this.input.isDown('KeyD') ? 1 : 0) - (this.input.isDown('KeyA') || this.input.isDown('KeyQ') ? 1 : 0);
    i.jump = this.input.isDown('Space');
    i.sprint = this.input.isDown('ShiftLeft');
    i.yaw = this.yaw;
    stepPlayer(this.player, i, dt, this.boxes);

    // léger balancement de tête, proportionnel à la vitesse au sol
    const speed = this.player.onGround ? Math.hypot(this.player.vx, this.player.vz) : 0;
    this.bobAmount += (Math.min(speed / MAX_SPEED, 1.5) - this.bobAmount) * Math.min(1, dt * 10);
    this.bobPhase += speed * dt * 1.9;

    if (this.player.y < VOID_Y) this.respawn();

    for (let i = 0; i < LOADOUT_SIZE; i++) {
      if (this.input.consumePress(`Digit${i + 1}`)) this.selectIndex(i);
    }
    for (let i = 0; i < MAX_DRINKS; i++) {
      if (this.input.consumePress(DRINK_KEYS[i]!)) this.startDrink(i);
    }
    if (this.input.consumePress('KeyG')) this.startDrink(0);
    this.updateDrink(dt);
    const wheel = this.input.consumeWheel();
    if (wheel !== 0 && this.weapon.config.scope && this.input.aiming) {
      // lunette : la molette change le grossissement au lieu de l'arme
      this.scopeLevel = Math.max(0, Math.min(1, this.scopeLevel - Math.sign(wheel)));
    } else if (wheel !== 0) {
      this.selectIndex((this.loadoutIndex + Math.sign(wheel) + LOADOUT_SIZE) % LOADOUT_SIZE);
    }
    const prompt = this.loot?.update(
      dt,
      { x: this.player.x, y: this.player.y, z: this.player.z, yaw: this.yaw },
      this.input.consumePress('KeyE'),
      true,
      {
        onWeapon: (w) => this.pickUpWeapon(w.model, w.name),
        onDrink: (flavor) => this.collectDrink(flavor),
        onMedkit: () => this.useMedkit(),
        onCiao: () => this.useCiao(),
      },
    );
    if (prompt !== undefined) this.opts.hud.patch({ prompt });
    if (this.vehicles) {
      const near = this.vehicles.nearest(this.player.x, this.player.z, 3.2);
      this.opts.hud.patch({ vehiclePrompt: near?.spec.name ?? '' });
      if (near && this.input.consumePress('KeyF')) this.enterVehicle(near);
    }
    if (this.input.consumePress('KeyR') && this.drinkLeft <= 0 && this.weapon.startReload()) {
      this.opts.hud.patch({ reloading: true });
    }
    this.updateAim(dt, this.input.aiming && !this.weapon.reloading && this.drinkLeft <= 0);
    const fired = this.weapon.update(dt, this.input.firing && this.drinkLeft <= 0);
    if (fired) this.fire();
    this.opts.hud.patch({ ammo: this.weapon.ammo, reloading: this.weapon.reloading });
    this.syncSlots();

    if (this.bots) {
      this.bots.update(dt, { x: this.player.x, y: this.player.y, z: this.player.z, alive: true, fired });
      this.opts.hud.patch({ botsAlive: this.bots.alive });
      this.regenerate(dt);
    }
  }

  /** Dégâts des bots : le bouclier absorbe 70 % jusqu'à épuisement. */
  private takeDamage(damage: number, _headshot: boolean): void {
    if (this.dead) return;
    if (this.driving) {
      // au volant, la carrosserie encaisse à la place du conducteur
      this.vehicles?.damage(this.driving, damage * 1.5);
      this.opts.hud.patch({ damageAt: performance.now() });
      return;
    }
    const absorbed = Math.min(this.shield, damage * 0.7);
    this.shield -= absorbed;
    this.health -= damage - absorbed;
    this.sinceDamage = 0;
    const patch: Partial<HudState> = {
      damageAt: performance.now(),
      shield: Math.round(this.shield),
      health: Math.max(0, Math.round(this.health)),
    };
    if (this.health <= 0) {
      this.dead = true;
      this.cancelDrink();
      this.deadLeft = 3;
      this.deaths++;
      patch.dead = true;
      patch.deaths = this.deaths;
    }
    this.opts.hud.patch(patch);
  }

  /** Régénération lente après quelques secondes sans dégât. */
  private regenerate(dt: number): void {
    this.sinceDamage += dt;
    if (this.sinceDamage < 5) return;
    if (this.health < START_HEALTH) this.health = Math.min(START_HEALTH, this.health + 6 * dt);
    this.shield = Math.min(100, this.shield + 10 * dt);
    this.opts.hud.patch({ health: Math.round(this.health), shield: Math.round(this.shield) });
  }

  private revive(): void {
    this.respawn();
    this.dead = false;
    this.health = START_HEALTH;
    this.shield = 100;
    this.sinceDamage = 0;
    this.opts.hud.patch({ dead: false, health: START_HEALTH, shield: 100 });
  }

  /**
   * Arme ramassée (chargeur plein). Déjà portée : on la recharge et on la prend en main.
   * Sinon elle remplace l'arme en main, qui tombe au sol.
   */
  private pickUpWeapon(id: WeaponId, name: string): void {
    const carried = this.loadout.findIndex((s) => s.id === id);
    if (carried >= 0) {
      this.loadoutIndex = carried;
    } else {
      const dropped = TRAINING_WEAPONS.find((w) => w.model === this.slot.id);
      if (dropped) this.loot?.drop(dropped, this.player.x, this.player.y, this.player.z, this.yaw);
      this.loadout[this.loadoutIndex] = WEAPON_SLOTS.find((s) => s.id === id)!;
    }
    this.weapons[id].refill();
    this.selectWeapon(this.loadout[this.loadoutIndex]!);
    this.slotKey = '';
    this.opts.hud.patch({ ammo: this.weapon.ammo, reloading: false, pickupText: `+ ${name}`, pickupAt: performance.now() });
  }

  private selectIndex(index: number): void {
    this.loadoutIndex = index;
    this.selectWeapon(this.loadout[index]!);
  }

  /** Boisson ramassée : rangée dans une case (3 max), à boire avec 4/5/6 ou G. */
  /** Kit de soin ramassé : rend des PV, reste au sol si les PV sont pleins. */
  private useMedkit(): boolean {
    if (this.health >= 100) return false;
    this.health = Math.min(100, this.health + MEDKIT_HEAL);
    this.opts.hud.patch({ health: Math.round(this.health), pickupText: `+${MEDKIT_HEAL} PV`, pickupAt: performance.now() });
    return true;
  }

  /** CIAO ramassé : rend du bouclier, reste au sol si le bouclier est plein. */
  private useCiao(): boolean {
    if (this.shield >= 100) return false;
    this.shield = Math.min(100, this.shield + CIAO_SHIELD);
    this.opts.hud.patch({ shield: Math.round(this.shield), pickupText: `+${CIAO_SHIELD} BOUCLIER`, pickupAt: performance.now() });
    return true;
  }

  private collectDrink(flavor: string): boolean {
    const now = performance.now();
    if (this.drinks.length >= MAX_DRINKS) {
      if (now - this.lastFullToast > 1500) {
        this.lastFullToast = now;
        this.opts.hud.patch({ pickupText: 'CASES PLEINES', pickupAt: now });
      }
      return false;
    }
    this.drinks.push(flavor);
    this.opts.hud.patch({
      drinks: [...this.drinks],
      pickupText: `+ ${flavor.toUpperCase()} · ${DRINK_LABELS[this.drinks.length - 1]} POUR BOIRE`,
      pickupAt: now,
    });
    return true;
  }

  /** Le joueur sort la canette de sa case et la boit ; les PV montent pendant qu'il boit. */
  private startDrink(index: number): void {
    const flavor = this.drinks[index];
    if (!flavor || this.drinkLeft > 0 || this.dead || this.driving) return;
    if (this.health >= 100) {
      this.opts.hud.patch({ pickupText: 'PV AU MAXIMUM', pickupAt: performance.now() });
      return;
    }
    this.drinks.splice(index, 1);
    this.drinkLeft = DRINK_TIME;
    this.drinkView.start(flavor);
    this.viewmodel.setHidden(true);
    this.opts.hud.patch({ drinks: [...this.drinks], drinking: true, reloading: false });
  }

  private updateDrink(dt: number): void {
    if (this.drinkLeft <= 0) return;
    const step = Math.min(dt, this.drinkLeft);
    this.drinkLeft -= step;
    this.health = Math.min(100, this.health + (DRINK_HEAL * step) / DRINK_TIME);
    this.drinkView.update(1 - this.drinkLeft / DRINK_TIME);
    this.opts.hud.patch({ health: Math.round(this.health) });
    if (this.drinkLeft <= 0) {
      this.cancelDrink();
      this.opts.hud.patch({ pickupText: `+${DRINK_HEAL} PV`, pickupAt: performance.now() });
    }
  }

  private cancelDrink(): void {
    this.drinkLeft = 0;
    this.drinkView.stop();
    if (!this.driving) this.viewmodel.setHidden(false);
    this.opts.hud.patch({ drinking: false });
  }

  /** Munitions de chaque case, mises à jour seulement quand elles changent. */
  private syncSlots(): void {
    const w = this.weapons;
    const key = `${WEAPON_SLOTS.map((s) => w[s.id].ammo).join('|')}|${this.slot.id}|${this.loadout.map((s) => s.id).join()}`;
    if (key === this.slotKey) return;
    this.slotKey = key;
    this.opts.hud.patch({
      weaponAmmo: Object.fromEntries(WEAPON_SLOTS.map((s) => [s.id, w[s.id].ammo])),
      activeWeapon: this.slot.id,
      loadout: this.loadout.map((s) => s.id),
    });
  }

  private selectWeapon(slot: WeaponSlot): void {
    if (slot === this.slot) return;
    this.slot = slot;
    this.weapon = this.weapons[slot.id];
    this.scopeLevel = 0;
    this.viewmodel.select(slot.id);
    this.avatar.setWeapon(slot.id);
    this.opts.hud.patch({
      weaponName: slot.name,
      magSize: this.weapon.config.magSize,
      ammo: this.weapon.ammo,
      reloading: this.weapon.reloading,
    });
  }

  private enterVehicle(v: Vehicle): void {
    this.cancelDrink();
    this.vehicles!.enter(v);
    this.driving = v;
    this.camYaw = v.body.heading;
    this.viewmodel.setHidden(true);
    this.opts.hud.patch({ inVehicle: true, vehicleName: v.spec.name, vehiclePrompt: '', reloading: false });
  }

  /** Descend du véhicule : au sol, du côté dégagé, dans le sens de la marche. */
  private exitVehicle(): void {
    const v = this.driving;
    if (!v || !this.vehicles) return;
    const at = this.vehicles.exit(v);
    this.driving = null;
    this.player.x = at.x;
    this.player.z = at.z;
    this.player.y = this.opts.map.spawn.y;
    this.player.vx = this.player.vy = this.player.vz = 0;
    this.prevX = at.x;
    this.prevY = this.player.y;
    this.prevZ = at.z;
    this.yaw = v.body.heading;
    this.pitch = 0;
    this.viewmodel.setHidden(false);
    this.opts.hud.patch({ inVehicle: false, speedKmh: 0 });
  }

  /** Conduite : ZQSD, Espace = frein à main, F = descendre. Le joueur suit son véhicule. */
  private drive(dt: number): void {
    const v = this.driving!;
    this.input.consumeMouse(this.mouse);
    const inp = v.input;
    inp.throttle = (this.input.isDown('KeyW') || this.input.isDown('KeyZ') ? 1 : 0) - (this.input.isDown('KeyS') ? 1 : 0);
    inp.steer = (this.input.isDown('KeyD') ? 1 : 0) - (this.input.isDown('KeyA') || this.input.isDown('KeyQ') ? 1 : 0);
    inp.handbrake = this.input.isDown('Space');
    if (this.input.consumePress('KeyF')) {
      this.exitVehicle();
      return;
    }
    const p = this.player;
    p.x = v.body.x;
    p.z = v.body.z;
    this.prevX = p.x;
    this.prevY = p.y;
    this.prevZ = p.z;
    this.bots?.update(dt, { x: p.x, y: p.y, z: p.z, alive: true, fired: false });
    this.opts.hud.patch({
      speedKmh: Math.round(Math.abs(v.body.speed) * 3.6),
      vehicleHp: Math.max(0, Math.round((v.hp / v.spec.maxHp) * 100)),
      botsAlive: this.bots?.alive ?? 0,
    });
  }

  /** Explosion d'un véhicule : le joueur (conducteur compris) et les bots proches encaissent. */
  private onExplosion(x: number, z: number, radius: number, v: Vehicle): void {
    const kills = this.bots?.damageArea(x, z, radius, 170, true) ?? 0;
    if (kills > 0) {
      this.kills += kills;
      this.opts.hud.patch({ kills: this.kills, botsAlive: this.bots?.alive ?? 0 });
    }
    const wasDriving = this.driving === v;
    if (wasDriving) this.exitVehicle();
    const d = Math.hypot(this.player.x - x, this.player.z - z);
    const damage = Vehicles.blastDamage(d, radius, 130) + (wasDriving ? 60 : 0);
    if (damage > 0) this.takeDamage(damage, false);
    this.shake = Math.max(this.shake, 1 - Math.min(1, d / (radius * 3)));
  }

  /** Véhicule lancé : renverse les bots devant lui. */
  private onRunOver(x: number, z: number, speed: number, v: Vehicle): void {
    const kills = this.bots?.damageArea(x, z, 1.5, speed * 12, false) ?? 0;
    if (kills > 0) {
      if (this.driving === v) this.kills += kills;
      this.opts.hud.patch({ kills: this.kills, botsAlive: this.bots?.alive ?? 0 });
    }
  }

  private respawn(): void {
    const { spawn } = this.opts.map;
    Object.assign(this.player, createPlayerState(spawn.x, spawn.y, spawn.z));
    this.prevX = this.player.x;
    this.prevY = this.player.y;
    this.prevZ = this.player.z;
  }

  /** Tir hitscan local (ou coup de mêlée, ou projectile) : validation purement visuelle, le serveur sera autoritaire. */
  private fire(): void {
    const config = this.weapon.config;
    this.recoil = Math.min(this.recoil + this.slot.recoil, 0.07);
    if (config.melee) this.viewmodel.slash();
    else this.viewmodel.fire(this.slot.id === 'shotgun' ? 1.5 : config.projectile ? 2 : 1);
    this.syncCamera(1);
    this.camera.getWorldDirection(this.camDir);
    this.camRight.crossVectors(this.camDir, this.camera.up).normalize();
    this.pelletUp.crossVectors(this.camRight, this.camDir);
    this.viewmodel.muzzleWorld(this.muzzle);
    if (config.projectile) {
      this.launchProjectile(config.projectile);
      return;
    }

    const { pellets = 1, damage } = config;
    // lunette : précise seulement une fois la visée terminée
    const spread = config.scope && this.zoom >= (config.aimZoom ?? 1) * 0.9 ? 0 : (config.spread ?? 0);
    const reach = config.melee ?? MAX_RANGE;
    this.raycaster.far = reach;
    const candidates = [
      ...this.arena.meshes,
      ...this.targets.meshes.filter((m) => this.targets.isActive(m)),
      ...(this.bots?.activeMeshes() ?? []),
      ...(this.vehicles?.meshes() ?? []),
    ];
    let targetHit = false;
    for (let p = 0; p < pellets; p++) {
      this.pelletDir.copy(this.camDir);
      if (spread > 0) {
        // dispersion uniforme dans un cône autour de l'axe de visée
        const angle = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * spread;
        this.pelletDir
          .addScaledVector(this.camRight, Math.cos(angle) * r)
          .addScaledVector(this.pelletUp, Math.sin(angle) * r)
          .normalize();
      }
      this.raycaster.set(this.camera.position, this.pelletDir);
      const first = this.raycaster.intersectObjects(candidates, false)[0];
      if (first) this.endPoint.copy(first.point);
      else this.endPoint.copy(this.camera.position).addScaledVector(this.pelletDir, reach);
      if (!config.melee) this.tracers.spawn(this.muzzle, this.endPoint);

      if (first && this.targets.hit(first.object, damage)) {
        this.destroyed++;
        this.opts.hud.patch({ targetsDestroyed: this.destroyed });
      }
      if (first && this.targets.meshes.includes(first.object as THREE.Mesh)) targetHit = true;
      const vehicleHit = first ? this.vehicles?.hit(first.object, damage) : null;
      if (vehicleHit) targetHit = true;
      const botHit = first ? this.bots?.hit(first.object, damage) : null;
      if (botHit) {
        targetHit = true;
        if (botHit.killed) {
          this.kills++;
          this.opts.hud.patch({ kills: this.kills });
        }
      }
    }
    this.raycaster.far = MAX_RANGE;
    if (targetHit) this.opts.hud.patch({ lastHitAt: performance.now() });
  }

  /** Roquette ou grenade : part de la bouche de l'arme dans l'axe de visée (de la caméra si un mur est collé au joueur). */
  private launchProjectile(kind: ProjectileKind): void {
    const from = this.endPoint.copy(this.muzzle);
    const toMuzzle = this.camera.position.distanceTo(this.muzzle);
    this.raycaster.set(this.camera.position, this.camDir);
    this.raycaster.far = toMuzzle + 0.1;
    if (this.raycaster.intersectObjects(this.arena.meshes, false).length > 0) from.copy(this.camera.position);
    this.raycaster.far = MAX_RANGE;
    this.projectiles.launch(kind, from, this.camDir);
  }

  /** Explosion de roquette ou de grenade : bots, véhicules, cibles et joueur dans le rayon. */
  private onBlast(x: number, y: number, z: number, kind: ProjectileKind): void {
    const { radius, damage } = BLAST[kind];
    let hit = false;
    const kills = this.bots?.damageArea(x, z, radius, damage, true) ?? 0;
    if (kills > 0) {
      this.kills += kills;
      hit = true;
      this.opts.hud.patch({ kills: this.kills, botsAlive: this.bots?.alive ?? 0 });
    }
    for (const v of this.vehicles?.list.slice() ?? []) {
      if (v.exploded) continue;
      const dmg = Vehicles.blastDamage(Math.hypot(v.body.x - x, v.body.z - z), radius, damage * 1.3);
      if (dmg > 0 && this.vehicles!.damage(v, dmg)) hit = true;
    }
    for (const mesh of this.targets.meshes) {
      if (!this.targets.isActive(mesh)) continue;
      mesh.getWorldPosition(this.endPoint);
      if (this.endPoint.distanceTo(this.muzzle.set(x, y, z)) >= radius) continue;
      hit = true;
      if (this.targets.hit(mesh, 99)) {
        this.destroyed++;
        this.opts.hud.patch({ targetsDestroyed: this.destroyed });
      }
    }
    const d = Math.hypot(this.player.x - x, this.player.y + 1 - y, this.player.z - z);
    const self = Vehicles.blastDamage(d, radius, damage * 0.55);
    if (self > 0) this.takeDamage(self, false);
    this.shake = Math.max(this.shake, 1 - Math.min(1, d / (radius * 3)));
    if (hit) this.opts.hud.patch({ lastHitAt: performance.now() });
  }

  /** Visée (clic droit) : zoom progressif, lunette plein écran à l'arrivée, léger balancement. */
  private updateAim(dt: number, aiming: boolean): void {
    const { aimZoom = 1, scope } = this.weapon.config;
    const level = aimZoom * (1 + this.scopeLevel);
    const target = aiming && aimZoom > 1 ? level : 1;
    this.zoom += (target - this.zoom) * Math.min(1, dt * AIM_SPEED);
    if (Math.abs(this.zoom - target) < 0.002) this.zoom = target;
    this.swayT += dt;
    this.applyFov();
    const scoped = !!scope && this.zoom >= aimZoom * 0.9;
    this.viewmodel.setScoped(scoped);
    this.scoped = scoped;
    this.opts.hud.patch({ scoped, scopeZoom: scoped ? Math.round(level) : 0 });
  }

  private syncCamera(alpha: number): void {
    const p = this.player;
    this.camera.position.set(
      this.prevX + (p.x - this.prevX) * alpha,
      this.prevY + (p.y - this.prevY) * alpha + EYE_HEIGHT - (this.dead ? 1.1 : 0) + Math.sin(this.bobPhase * 2) * 0.018 * this.bobAmount,
      this.prevZ + (p.z - this.prevZ) * alpha,
    );
    if (this.shake > 0.01) {
      const jitter = this.shake * 0.12;
      this.camera.position.x += (Math.random() - 0.5) * jitter;
      this.camera.position.y += (Math.random() - 0.5) * jitter;
      this.camera.position.z += (Math.random() - 0.5) * jitter;
    }
    // balancement de la lunette (dans la direction réellement tirée), nul hors visée
    const sway = (this.zoom - 1) * 0.0004;
    this.euler.set(
      this.pitch + this.recoil + Math.sin(this.swayT * 1.3) * sway,
      this.yaw + Math.cos(this.swayT * 0.9) * sway,
      Math.sin(this.bobPhase) * 0.0025 * this.bobAmount,
    );
    this.camera.quaternion.setFromEuler(this.euler);
    this.camera.updateMatrixWorld();

    // troisième personne : on recule derrière l'épaule, rapproché si un mur gêne (lunette = vue subjective).
    // Imposée pendant le trajet sur la roquette pour voir son personnage, puis retour à la vue réglée (première personne par défaut).
    this.thirdView = (this.opts.settings.cameraView === 'third' || this.drop?.phase === 'ride') && !this.scoped;
    this.camDist = 0;
    if (!this.thirdView) return;
    this.camera.getWorldDirection(this.camDir);
    this.camRight.crossVectors(this.camDir, this.camera.up).normalize();
    this.camOffset
      .copy(this.camDir)
      .multiplyScalar(-THIRD_DIST)
      .addScaledVector(this.camRight, THIRD_SHOULDER)
      .addScaledVector(this.camera.up, THIRD_LIFT);
    const len = this.camOffset.length();
    this.camOffset.divideScalar(len);
    this.camRay.set(this.camera.position, this.camOffset);
    this.camRay.far = len + 0.25;
    const hit = this.camRay.intersectObjects(this.arena.meshes, false)[0];
    this.camDist = hit ? Math.max(0.2, hit.distance - 0.25) : len;
    this.camera.position.addScaledVector(this.camOffset, this.camDist);
    this.camera.updateMatrixWorld();
  }

  /** Corps du joueur visible à la troisième personne (caché si la caméra est trop près ou au volant). */
  private syncAvatar(alpha: number, dt: number): void {
    this.viewmodel.setThirdPerson(this.thirdView);
    const show = this.thirdView && !this.driving && !this.drop?.cinematic && this.camDist > 0.9;
    this.avatar.root.visible = show;
    if (!show) return;
    const p = this.player;
    this.avatar.sync(
      this.prevX + (p.x - this.prevX) * alpha,
      this.prevY + (p.y - this.prevY) * alpha,
      this.prevZ + (p.z - this.prevZ) * alpha,
      this.yaw,
      this.pitch,
      p.onGround ? Math.hypot(p.vx, p.vz) : 0,
      this.dead,
      dt,
    );
  }

  /** Caméra de poursuite : derrière le véhicule, rapprochée si un mur gêne, secouée par les chocs. */
  private chaseCamera(frameDt: number): void {
    const v = this.driving!;
    const b = v.body;
    const dYaw = Math.atan2(Math.sin(b.heading - this.camYaw), Math.cos(b.heading - this.camYaw));
    this.camYaw += dYaw * Math.min(1, frameDt * 4);
    this.yaw = this.camYaw;
    const dist = v.kind === 'moto' ? 4.6 : v.kind === 'suv' ? 7.6 : 6.6;
    const height = v.kind === 'moto' ? 2.2 : v.kind === 'suv' ? 3.3 : 2.5;
    const sx = Math.sin(this.camYaw);
    const sz = Math.cos(this.camYaw);
    const gy = this.opts.map.spawn.y;
    const ty = gy + (v.kind === 'moto' ? 1.2 : 1.1);
    const dx = sx * dist;
    const dz = sz * dist;
    const dy = height - (ty - gy);
    const len = Math.hypot(dx, dy, dz);
    // le mur le plus proche entre la cible et la caméra raccourcit la perche
    const hit = firstHit(this.boxes, b.x, ty, b.z, dx / len, dy / len, dz / len, len + 0.3);
    const t = Math.min(1, Math.max(0.15, (hit - 0.3) / len));
    const jitter = this.shake * 0.25;
    this.camera.position.set(
      b.x + dx * t + (Math.random() - 0.5) * jitter,
      ty + dy * t + (Math.random() - 0.5) * jitter,
      b.z + dz * t + (Math.random() - 0.5) * jitter,
    );
    this.camera.lookAt(b.x, ty + 0.3, b.z);
    this.camera.updateMatrixWorld();
  }

  /** Prépare l'entrée en matière : vue lointaine (brouillard repoussé) et arme rangée. */
  private startDrop(): void {
    const { halfX, halfZ } = this.opts.map;
    this.drop = new SkyDrop({
      scene: this.scene,
      style: this.opts.settings.renderStyle,
      boxes: this.boxes,
      effects: this.projectiles.effects,
      halfX,
      halfZ,
    });
    const fog = this.scene.fog as THREE.Fog | null;
    if (fog) {
      this.fogBase = { near: fog.near, far: fog.far };
      fog.near = 250;
      fog.far = 900;
    }
    this.camera.far = 1500;
    this.camera.updateProjectionMatrix();
    this.viewmodel.setHidden(true);
    this.opts.hud.patch({ prompt: 'LE GÉANT SE PENCHE…' });
  }

  /** Pilote la cinématique, la roquette, la chute libre puis le planeur. */
  private updateDrop(dt: number): void {
    const d = this.drop!;
    const before = d.phase;
    this.input.consumeMouse(this.mouse);
    if (before !== 'cinematic') {
      const k = MOUSE_RAD_PER_PX * this.opts.settings.sensitivity;
      this.yaw -= this.mouse.dx * k;
      this.pitch -= this.mouse.dy * k * (this.opts.settings.invertY ? -1 : 1);
      this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch));
    }
    this.prevX = this.player.x;
    this.prevY = this.player.y;
    this.prevZ = this.player.z;
    this.bots?.update(dt, { x: this.player.x, y: this.player.y, z: this.player.z, alive: false, fired: false });
    const inp = this.input;
    d.update(
      dt,
      {
        forward: (inp.isDown('KeyW') || inp.isDown('KeyZ') ? 1 : 0) - (inp.isDown('KeyS') ? 1 : 0),
        strafe: (inp.isDown('KeyD') ? 1 : 0) - (inp.isDown('KeyA') || inp.isDown('KeyQ') ? 1 : 0),
        jump: inp.consumePress('Space'),
        yaw: this.yaw,
      },
      this.player,
    );
    if (d.phase !== before) this.onDropPhase(d.phase);
    this.shake = d.shake;
    // chute libre : champ de vision élargi pour sentir la vitesse
    this.zoom += ((d.phase === 'fall' ? 0.85 : 1) - this.zoom) * Math.min(1, dt * 6);
    this.applyFov();
    if (d.phase === 'ride') this.opts.hud.patch({ prompt: 'ESPACE · SAUTER DE LA ROQUETTE (VISE LA CARTE !)' });
    else if (d.phase === 'fall' || d.phase === 'glide') {
      const alt = Math.max(0, Math.round(d.height));
      this.opts.hud.patch({ prompt: `ALTITUDE ${alt} M${d.phase === 'fall' ? ' · PLANEUR AUTOMATIQUE À BASSE ALTITUDE' : ''}` });
    }
  }

  private onDropPhase(phase: string): void {
    const now = performance.now();
    if (phase === 'ride') {
      // on regarde dans le sens de la roquette (+X)
      this.yaw = -Math.PI / 2;
      this.pitch = 0.05;
    } else if (phase === 'glide') {
      this.opts.hud.patch({ pickupText: 'PLANEUR DÉPLOYÉ', pickupAt: now });
    } else if (phase === 'landed') {
      if (this.drop?.lost) this.respawn();
      this.player.vx = this.player.vz = 0;
      this.pitch = 0;
      this.zoom = 1;
      this.applyFov();
      this.restoreSky();
      this.viewmodel.setHidden(false);
      this.opts.hud.patch({ prompt: '', pickupText: 'ATTERRISSAGE', pickupAt: now });
    }
  }

  private restoreSky(): void {
    const fog = this.scene.fog as THREE.Fog | null;
    if (fog && this.fogBase) {
      fog.near = this.fogBase.near;
      fog.far = this.fogBase.far;
    }
    this.camera.far = 200;
    this.camera.updateProjectionMatrix();
  }

  private endDrop(): void {
    this.drop?.dispose();
    this.drop = null;
  }

  private render(alpha: number, frameDt: number): void {
    if (this.drop?.cinematic) this.drop.applyCinematicCamera(this.camera);
    else if (this.driving) this.chaseCamera(frameDt);
    else this.syncCamera(alpha);
    this.syncAvatar(alpha, frameDt);
    // la roquette et le planeur suivent le joueur lui-même, pas la caméra (qui est reculée en troisième personne)
    const p = this.player;
    this.dropAnchor.set(
      this.prevX + (p.x - this.prevX) * alpha,
      this.prevY + (p.y - this.prevY) * alpha + EYE_HEIGHT,
      this.prevZ + (p.z - this.prevZ) * alpha,
    );
    this.drop?.syncRender(this.dropAnchor, this.yaw);
    this.minimap.update(frameDt, this.thirdView ? this.player.x : this.camera.position.x, this.player.y, this.thirdView ? this.player.z : this.camera.position.z, this.yaw, (i) =>
      this.targets.isActive(this.targets.meshes[i]!),
    );
    this.arena.followShadow(this.camera.position.x, this.camera.position.z);
    this.renderer.render(this.scene, this.camera);
    const ratio = this.resolution.sample(frameDt);
    if (ratio !== null) this.renderer.setPixelRatio(ratio);

    this.fpsFrames++;
    this.fpsTime += frameDt;
    if (this.fpsTime >= 0.5) {
      this.opts.hud.patch({ fps: Math.round(this.fpsFrames / this.fpsTime) });
      this.fpsFrames = 0;
      this.fpsTime = 0;
    }
  }

  dispose(): void {
    this.disposed = true;
    if (!this.renderer) return;
    this.loop.stop();
    this.resizeObserver?.disconnect();
    this.input.dispose();
    this.minimap.dispose();
    this.viewmodel.dispose();
    this.avatar.dispose();
    this.bots?.dispose();
    this.vehicles?.dispose();
    this.racks?.dispose();
    this.loot?.dispose();
    this.drinkView.dispose();
    this.drop?.dispose();
    this.projectiles.dispose();
    this.tracers.dispose();
    this.targets.dispose();
    this.arena.dispose();
    this.renderer.domElement.remove();
    this.renderer.dispose();
  }
}
