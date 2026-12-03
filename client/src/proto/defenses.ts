// Défenses du village : canons, tours d'archers et mortiers visent, tirent et abattent les navires
// de raid de la Secte X qui tournent autour de l'île. Chaque modèle fournit les nœuds TOURELLE
// (lacet), CANON_PIVOT (hausse), MUZZLE (départ du projectile) et le clip « tir » ; ce module ajoute
// la visée, les projectiles (boulet, carreau de baliste, obus en cloche à dégâts de zone), la fumée,
// les explosions, les sons et le raid de test. Réglages par arme : WEAPONS dans catalog.ts.
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { Camera } from "@babylonjs/core/Cameras/camera";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { ARMY, DEFENSE, RAID, TEMPLARS, WEAPONS, type DefenseId, type Difficulty, type WeaponSpec } from "./catalog";
import { DefenseFx } from "./fx";
import { DefenseSfx } from "./sfx";
import { HealthBar, type SiegeSystem } from "./siege";

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

interface Cannon {
  key: string;
  kind: DefenseId;
  spec: WeaponSpec;
  root: TransformNode;
  yawNode: TransformNode;
  pitchNode: TransformNode;
  muzzle: TransformNode;
  /** Toutes les bouches à feu (MUZZLE, MUZZLE_2…) : une salve tire un projectile par fût. */
  muzzles: TransformNode[];
  yawRest: Quaternion;
  pitchRest: Quaternion;
  fire?: AnimationGroup;
  yaw: number;
  pitch: number;
  cooldown: number;
  turnSound: number;
  target?: Raider;
}

/** Canon d'un flanc du navire pirate (tube ajouté par le code, recule à chaque tir). */
interface ShipGun {
  mesh: Mesh;
  side: 1 | -1;
  rest: Vector3;
  len: number;
  recoil: number;
}

interface Raider {
  root: TransformNode;
  body: TransformNode;
  hp: number;
  maxHp: number;
  state: "approach" | "orbit" | "sinking" | "leaving";
  guns: ShipGun[];
  /** Temps avant la prochaine bordée (s). */
  gunCd: number;
  /** Roulis dû au recul de la bordée (rad, s'amortit). */
  roll: number;
  /** Hauteur du haut du navire au-dessus de son origine (barre de vie). */
  top: number;
  bar?: HealthBar;
  angle: number;
  radius: number;
  height: number;
  vel: Vector3;
  heading: number;
  /** Décalage de cap du modèle (le bateau pirate a la proue vers -Z). */
  flip: number;
  sinkT: number;
  clips: AnimationGroup[];
  /** Templiers de la Secte X sur le pont (coulent avec le navire, ou sautent sur l'île). */
  crew: TransformNode[];
  /** Temps avant le prochain saut d'un templier (s). */
  leapCd: number;
}

interface Ball {
  mesh: Mesh;
  from: Vector3;
  v0: Vector3;
  t: number;
  trail: number;
  target?: Raider;
  spec: WeaponSpec;
  /** Obus : explose de lui-même à ce moment (point visé). */
  fuse?: number;
  /** Boulet tiré par un navire pirate (vise l'île), avec ses dégâts. */
  pirate?: number;
}

/** Raid en cours : vagues de navires, statistiques pour le bilan. */
interface RaidState {
  level: Difficulty;
  waves: number[];
  wave: number;
  pause: number;
  t: number;
  shots: number;
  hits: number;
  sunk: number;
  ended?: { victory: boolean; t: number };
  threat: Vector3;
}

export interface DefenseOptions {
  /** Multiplicateur du temps de recharge des défenses (Faveur « Poudre de la Secte », voies.ts). */
  reloadFactor?: () => number;
  /** Autres défenseurs que les armes posées (dragons adultes de la Dragonnerie) : permettent un raid test. */
  extraDefenders?: () => number;
  camera: Camera;
  shadows: ShadowGenerator;
  /** Centre de l'île (sol) et rayon de la zone bâtie, pour la ronde des navires. */
  center: Vector3;
  islandRadius: number;
  islandTop: number;
  /** Charge un modèle de art/exports (même cache que les bâtiments). */
  template: (file: string) => Promise<AssetContainer>;
  onStatus: (text: string) => void;
  /** Vrai si le canon a un servant (troops.ts) ; sans servant, il recharge ARMY.uncrewedReload fois plus lentement. */
  crewed?: (key: string) => boolean;
  /** Appelé à chaque tir (le servant met le feu puis recharge). */
  onFire?: (key: string) => void;
  /** Début (direction des navires) et fin (undefined) de l'alerte : la garde réagit. */
  onAlert?: (threat: Vector3 | undefined) => void;
  /** Un templier saute du pont (position monde) : vrai s'il a pu sauter (templars.ts). */
  onLeap?: (from: Vector3) => boolean;
  /** Templiers encore debout sur l'île : la dernière vague n'est gagnée qu'une fois tous abattus. */
  groundEnemies?: () => number;
  /** Fin du raid (victoire ou défaite) : les templiers survivants repartent. */
  onRaidEnd?: (victory: boolean) => void;
}

function findNode(root: TransformNode, suffix: string): TransformNode | undefined {
  return root.getDescendants(false).find(n => n.name === suffix || n.name.endsWith(`-${suffix}`)) as TransformNode | undefined;
}

export class DefenseSystem {
  private readonly cannons = new Map<string, Cannon>();
  private readonly raiders: Raider[] = [];
  private readonly balls: Ball[] = [];
  readonly fx: DefenseFx;
  readonly sfx: DefenseSfx;
  private readonly ballMat: StandardMaterial;
  private readonly boltMat: StandardMaterial;
  private readonly shellMat: StandardMaterial;
  private raidTimer: number = DEFENSE.firstRaid;
  private shake = 0;
  private shakeOffset = Vector3.Zero();
  private readonly raidsEnabled = new URLSearchParams(window.location.search).get("raids") !== "off";
  private readonly delayed: { t: number; fn: () => void }[] = [];
  private readonly gunMat: StandardMaterial;
  private readonly disabled = new Set<string>();
  private siege?: SiegeSystem;
  private raid?: RaidState;

  constructor(private readonly scene: Scene, private readonly opt: DefenseOptions) {
    this.fx = new DefenseFx(scene);
    this.sfx = new DefenseSfx({
      position: () => opt.camera.globalPosition,
      right: () => opt.camera.getDirection(new Vector3(1, 0, 0)),
    });
    this.ballMat = new StandardMaterial("boulet-mat", scene);
    this.ballMat.diffuseColor = Color3.FromHexString("#2a2a30");
    this.ballMat.specularColor = new Color3(0.4, 0.4, 0.4);
    this.ballMat.emissiveColor = Color3.FromHexString("#1a1208");
    // Carreau : trait clair à pointe de cristal (lumineux pour rester visible de loin).
    this.boltMat = new StandardMaterial("carreau-mat", scene);
    this.boltMat.diffuseColor = Color3.FromHexString("#e9dcb8");
    this.boltMat.emissiveColor = Color3.FromHexString("#3bb8c2");
    this.boltMat.disableLighting = true;
    // Obus : fonte sombre cerclée de turquoise qui luit.
    this.shellMat = new StandardMaterial("obus-mat", scene);
    this.shellMat.diffuseColor = Color3.FromHexString("#25252c");
    this.shellMat.specularColor = new Color3(0.5, 0.5, 0.5);
    this.shellMat.emissiveColor = Color3.FromHexString("#1d5a60");
    // Canons des navires pirates : fonte noire aux reflets pourpres.
    this.gunMat = new StandardMaterial("canon-pirate-mat", scene);
    this.gunMat.diffuseColor = Color3.FromHexString("#1d1820");
    this.gunMat.specularColor = new Color3(0.35, 0.3, 0.35);
    this.gunMat.emissiveColor = Color3.FromHexString("#1a0814");
  }

  /** Bâtiments et défenses que les navires bombardent (points de vie, ruines). */
  attachSiege(siege: SiegeSystem) { this.siege = siege; }

  /** Défense en ruines : elle ne tire plus jusqu'à sa réparation. */
  setDisabled(key: string, off: boolean) {
    if (off) this.disabled.add(key); else this.disabled.delete(key);
    const c = this.cannons.get(key);
    if (c) c.target = undefined;
  }

  get raiding() { return !!this.raid; }

  /** Nombre de défenses prêtes (canons, tours, mortiers). */
  get cannonCount() { return this.cannons.size; }
  get raiderCount() { return this.raiders.filter(r => r.state !== "sinking").length; }

  /** Une défense vient d'être terminée : on récupère ses nœuds animables. `spec` : réglages du
   *  niveau du canon (catalog.ts, cannonSpec), sinon ceux du type. */
  add(key: string, root: TransformNode, kind: DefenseId = "canon", spec: WeaponSpec = WEAPONS[kind]) {
    const yawNode = findNode(root, "TOURELLE");
    const pitchNode = findNode(root, "CANON_PIVOT");
    const muzzle = findNode(root, "MUZZLE");
    if (!yawNode || !pitchNode || !muzzle) {
      console.warn(`${kind}.glb sans TOURELLE / CANON_PIVOT / MUZZLE : la défense ne pourra pas tirer.`);
      return;
    }
    const groups: AnimationGroup[] = root.metadata?.animationGroups ?? [];
    const fire = groups.find(g => /tir$/i.test(g.name));
    const extra = root.getDescendants(false)
      .map(n => ({ n: n as TransformNode, m: /(?:^|-)MUZZLE_(\d+)$/.exec(n.name) }))
      .filter(x => x.m).sort((a, b) => Number(a.m![1]) - Number(b.m![1])).map(x => x.n);
    yawNode.rotationQuaternion ??= Quaternion.Identity();
    pitchNode.rotationQuaternion ??= Quaternion.Identity();
    this.cannons.set(key, {
      key, kind, spec, root, yawNode, pitchNode, muzzle, muzzles: [muzzle, ...extra], fire,
      yawRest: yawNode.rotationQuaternion.clone(), pitchRest: pitchNode.rotationQuaternion.clone(),
      yaw: 0, pitch: spec.restPitch, cooldown: rnd(0.3, 1.2), turnSound: 0,
    });
  }

  remove(key: string) { this.cannons.delete(key); this.disabled.delete(key); }

  /** Réglages de tir actuels d'une défense (panneau d'amélioration). */
  specOf(key: string) { return this.cannons.get(key)?.spec; }

  /** Vider l'île : plus de canons, plus de raid en cours. */
  clear() {
    this.cannons.clear();
    this.raiders.splice(0).forEach(r => this.disposeRaider(r));
    this.balls.splice(0).forEach(b => b.mesh.dispose());
    this.disabled.clear();
    if (this.raid) this.opt.onAlert?.(undefined);
    this.raid = undefined;
    this.raidTimer = DEFENSE.firstRaid;
  }

  dispose() {
    this.clear();
    this.fx.dispose();
    this.sfx.dispose();
    this.ballMat.dispose();
    this.boltMat.dispose();
    this.shellMat.dispose();
    this.gunMat.dispose();
  }

  /** Lance un raid tout de suite (test, touche T). */
  /** Navires de raid encore à flot, pour les dragons de la Dragonnerie (creatures.ts). */
  liveRaiders(): { position: Vector3; hit: (damage: number) => void }[] {
    return this.raiders.filter(r => r.state !== "sinking" && r.state !== "leaving").map(r => ({
      position: r.root.position,
      hit: (damage: number) => { if (this.raiders.includes(r) && r.state !== "sinking") this.hitRaider(r, r.root.position.clone(), damage, "obus"); },
    }));
  }

  raidNow() {
    if (this.raid) { this.opt.onStatus("Un raid est déjà en cours : coule d'abord les navires !"); return; }
    if (this.cannons.size === 0 && !(this.opt.extraDefenders?.() ?? 0)) { this.opt.onStatus("Pose d'abord une défense (canon, tour d'archers ou mortier) pour repousser un raid."); return; }
    this.startRaid();
  }

  /** Raids automatiques (coupés pendant le tutoriel). */
  autoRaids = true;
  /** Raid du tutoriel en cours : navire plus fragile. */
  private gentle = false;
  /** Tutoriel : un seul navire, en difficulté facile. */
  raidTutorial() {
    if (this.raid) return;
    this.gentle = true;
    // L'éclaireur arrive du côté du premier canon : le joueur le voit tirer tout de suite.
    const c = [...this.cannons.values()][0] as unknown as { node?: { position: Vector3 }; root?: { position: Vector3 } } | undefined;
    const p = c?.node?.position ?? c?.root?.position;
    const o = this.opt;
    this.startRaid("facile", [1], p ? Math.atan2(p.x - o.center.x, p.z - o.center.z) : undefined);
  }

  toggleMute() { return this.sfx.toggleMute(); }

  update(dt: number) {
    dt = Math.min(dt, 0.1);
    for (let i = this.delayed.length - 1; i >= 0; i--) {
      const d = this.delayed[i];
      d.t -= dt;
      if (d.t <= 0) { this.delayed.splice(i, 1); d.fn(); }
    }
    this.updateRaid(dt);
    this.raiders.forEach(r => this.updateRaider(r, dt));
    this.cannons.forEach(c => { if (!this.disabled.has(c.key)) this.updateCannon(c, dt); });
    if (!this.raid) this.siege?.heal(dt);
    this.updateBalls(dt);
    this.fx.update(dt);
    this.updateShake(dt);
  }

  private later(t: number, fn: () => void) { this.delayed.push({ t, fn }); }

  // --- Raid de la Secte X ----------------------------------------------------------------------
  private updateRaid(dt: number) {
    const raid = this.raid;
    if (!raid) {
      if (!this.raidsEnabled || !this.autoRaids || this.cannons.size === 0 || this.raiders.length > 0) return;
      this.raidTimer -= dt;
      if (this.raidTimer <= 0) this.startRaid();
      return;
    }
    raid.t += dt;
    if (raid.ended) {
      raid.ended.t -= dt;
      if (raid.ended.t <= 0 && this.raiders.every(r => r.state === "sinking" || r.state === "leaving")) this.finishRaid(raid.ended.victory);
      return;
    }
    const alive = this.raiders.filter(r => r.state !== "sinking" && r.state !== "leaving").length;
    // Défaite : plus rien debout, les navires s'en vont.
    if (this.siege && this.siege.aliveCount === 0 && (alive > 0 || (this.opt.groundEnemies?.() ?? 0) > 0)) {
      raid.ended = { victory: false, t: 3 };
      this.raiders.forEach(r => { if (r.state !== "sinking") r.state = "leaving"; });
      this.opt.onStatus("L'île est en ruines… les navires de la Secte X s'éloignent en ricanant.");
      return;
    }
    if (alive > 0) return;
    if (raid.wave + 1 >= raid.waves.length) {
      if ((this.opt.groundEnemies?.() ?? 0) > 0) return;
      raid.ended = { victory: true, t: 2.5 };
      return;
    }
    raid.pause -= dt;
    if (raid.pause <= 0) this.spawnWave(raid.wave + 1);
  }

  private startRaid(forced?: Difficulty, ships?: number[], angle?: number) {
    const level = forced ?? this.siege?.level ?? "normal";
    const spec = RAID.difficulty[level];
    const o = this.opt;
    const a = angle ?? rnd(0, Math.PI * 2);
    const threat = new Vector3(o.center.x + Math.sin(a) * o.islandRadius * 2, o.islandTop + 25, o.center.z + Math.cos(a) * o.islandRadius * 2);
    this.raid = { level, waves: ships ?? spec.ships, wave: -1, pause: 0, t: 0, shots: 0, hits: 0, sunk: 0, threat };
    this.sfx.alarm();
    this.later(2.2, () => this.sfx.warHorn());
    this.siege?.setAlert(true, threat);
    this.opt.onAlert?.(threat);
    this.spawnWave(0, a);
  }

  private spawnWave(i: number, angle = rnd(0, Math.PI * 2)) {
    const raid = this.raid;
    if (!raid) return;
    raid.wave = i;
    raid.pause = RAID.wavePause;
    const n = raid.waves[i];
    this.opt.onStatus(`Raid de la Secte X, vague ${i + 1}/${raid.waves.length} : ${n > 1 ? `${n} navires noirs approchent` : "un navire noir approche"}, canons parés !`);
    this.siege?.showWave(i + 1, raid.waves.length, n);
    if (i > 0) this.sfx.alarm();
    for (let k = 0; k < n; k++) void this.spawnRaider(angle + (k * Math.PI * 2) / n + rnd(-0.3, 0.3));
  }

  private finishRaid(victory: boolean) {
    const raid = this.raid;
    if (!raid) return;
    this.raid = undefined;
    this.gentle = false;
    this.raidTimer = DEFENSE.raidEvery;
    this.siege?.setAlert(false);
    this.opt.onAlert?.(undefined);
    this.opt.onRaidEnd?.(victory);
    if (victory) this.sfx.fanfare();
    this.opt.onStatus(victory ? "Victoire ! Tous les navires de la Secte X sont coulés." : "Défaite : la Secte X repart. Répare les ruines et renforce tes défenses.");
    this.siege?.showReport({ victory, difficulty: raid.level, waves: raid.wave + 1, sunk: raid.sunk, shots: raid.shots, hits: raid.hits, seconds: raid.t });
  }

  private async spawnRaider(offset: number) {
    const o = this.opt;
    const angle = offset;
    const root = new TransformNode("raid-navire", this.scene);
    const body = new TransformNode("raid-navire-corps", this.scene);
    body.parent = root;
    const hp = DEFENSE.raiderHp * RAID.difficulty[this.raid?.level ?? "normal"].hp * (this.gentle ? 0.4 : 1);
    const raider: Raider = {
      root, body, hp, maxHp: hp, state: "approach", angle, radius: o.islandRadius + DEFENSE.orbitMargin + rnd(-4, 6),
      height: o.islandTop + rnd(7, 14), vel: Vector3.Zero(), heading: 0, flip: 0, sinkT: 0, clips: [],
      guns: [], gunCd: rnd(2, 4), roll: 0, top: 10, crew: [], leapCd: rnd(2, 4),
    };
    const far = raider.radius + 110;
    root.position.set(o.center.x + Math.sin(angle) * far, raider.height + 25, o.center.z + Math.cos(angle) * far);
    this.raiders.push(raider);
    try {
      const c = await o.template(DEFENSE.raiderFile);
      if (!this.raiders.includes(raider)) return;
      const inst = c.instantiateModelsToScene(n => `raid-${n}`, false);
      inst.rootNodes.forEach(n => { (n as TransformNode).parent = body; });
      inst.animationGroups.forEach(g => g.start(true));
      raider.clips = inst.animationGroups;
      // Les bateaux livrés ont tous la proue vers +Z (comme dans airships.ts) : pas de demi-tour.
      raider.flip = 0;
      void this.boardCrew(raider);
    } catch (e) {
      console.warn("Navire de raid provisoire :", e);
      const hull = CreateBox("raid-coque", { width: 6, height: 4, depth: 22 }, this.scene);
      const m = new StandardMaterial("raid-coque-mat", this.scene);
      m.diffuseColor = Color3.FromHexString("#2b2030");
      hull.material = m;
      hull.parent = body;
    }
    body.getChildMeshes(false).forEach((m: AbstractMesh) => { m.isPickable = false; this.opt.shadows.addShadowCaster(m); });
    this.armShip(raider);
  }

  /** Templiers de la Secte X debout sur le pont (modèle statique, sans squelette). */
  private async boardCrew(r: Raider) {
    try {
      const c = await this.opt.template(DEFENSE.crewFile);
      if (!this.raiders.includes(r)) return;
      // Armure noire : léger reflet pourpre pour qu'on les distingue de loin.
      c.materials.forEach(m => {
        const pm = m as unknown as { emissiveColor?: Color3 };
        if (pm.emissiveColor) pm.emissiveColor = Color3.FromHexString("#2a0f33");
      });
      // Places du pont : nœuds CREW_n du modèle s'il en a (nouveaux navires), sinon DEFENSE.crewSpots.
      const marks = this.shipMarkers(r, /CREW_\d+$/);
      const spots: [number, number, number, number][] = marks.length
        ? marks.map(p => [p.x, p.y, p.z, p.x >= 0 ? 1.57 : -1.57])
        : DEFENSE.crewSpots;
      spots.forEach(([x, y, z, yaw], i) => {
        const holder = new TransformNode(`templier-${i}`, this.scene);
        holder.parent = r.body;
        holder.position.set(x, y, z);
        holder.rotation.y = yaw;
        holder.scaling.setAll(DEFENSE.crewScale);
        // Copie complète (son propre squelette) : il attend, l'épée à la main.
        const inst = c.instantiateModelsToScene(n => `templier-${i}-${n}`, false, { doNotInstantiate: true });
        inst.rootNodes.forEach(n => { (n as TransformNode).parent = holder; });
        inst.animationGroups.forEach(g => g.stop());
        const idle = inst.animationGroups.find(g => g.name.endsWith("-attendre"));
        if (idle) { idle.start(true, 1); idle.goToFrame(idle.from + Math.random() * (idle.to - idle.from)); }
        r.clips.push(...inst.animationGroups);
        holder.getChildMeshes(false).forEach(m => { m.isPickable = false; this.opt.shadows.addShadowCaster(m); });
        r.crew.push(holder);
      });
    } catch (e) {
      console.warn("Templiers de la Secte X introuvables :", e);
    }
  }

  /** Positions (repère du corps du navire) des nœuds du modèle dont le nom correspond, triées par nom. */
  private shipMarkers(r: Raider, re: RegExp): Vector3[] {
    r.root.computeWorldMatrix(true);
    r.body.computeWorldMatrix(true);
    const nodes = (r.body.getDescendants(false) as TransformNode[]).filter(n => re.test(n.name));
    if (nodes.length === 0) return [];
    r.body.getDescendants(false).forEach(n => (n as TransformNode).computeWorldMatrix?.(true));
    const inv = r.body.getWorldMatrix().clone().invert();
    return nodes.sort((a, b) => a.name.localeCompare(b.name))
      .map(n => Vector3.TransformCoordinates(n.getAbsolutePosition(), inv));
  }

  /** Ajoute les canons de bordée sur les deux flancs (le modèle du navire n'en a pas d'animables). */
  private armShip(r: Raider) {
    r.root.computeWorldMatrix(true);
    const box = r.body.getHierarchyBoundingVectors(true);
    const p = r.root.position;
    const min = box.min.subtract(p), max = box.max.subtract(p);
    const len = max.z - min.z, height = max.y - min.y;
    const sc = Math.max(0.7, Math.min(1.6, len / 26));
    r.top = max.y + 2;
    const n = RAID.gunsPerSide;
    // Nouveaux navires : sabords GUN_L1..3 / GUN_R1..3 placés dans le modèle (3 par flanc).
    const ports = this.shipMarkers(r, /GUN_[LR]\d+$/);
    for (const p of ports) {
      const side = p.x >= 0 ? 1 : -1;
      const glen = 2.2 * Math.min(sc, 1.1);
      const mesh = CreateCylinder("canon-pirate", { height: glen, diameterTop: 0.42 * sc, diameterBottom: 0.62 * sc, tessellation: 8 }, this.scene);
      mesh.material = this.gunMat;
      mesh.parent = r.body;
      mesh.isPickable = false;
      mesh.rotation.z = -side * Math.PI / 2;
      const rest = new Vector3(p.x + side * glen * 0.3, p.y, p.z);
      mesh.position.copyFrom(rest);
      r.guns.push({ mesh, side, rest, len: glen, recoil: 0 });
    }
    for (const side of (ports.length ? [] : [1, -1]) as (1 | -1)[]) {
      for (let i = 0; i < n; i++) {
        const glen = 2.2 * sc;
        const mesh = CreateCylinder("canon-pirate", { height: glen, diameterTop: 0.42 * sc, diameterBottom: 0.62 * sc, tessellation: 8 }, this.scene);
        mesh.material = this.gunMat;
        mesh.parent = r.body;
        mesh.isPickable = false;
        mesh.rotation.z = -side * Math.PI / 2;
        const z = min.z + len * (0.36 + (n > 1 ? (0.3 * i) / (n - 1) : 0.15));
        const halfW = side > 0 ? max.x : -min.x;
        const rest = new Vector3(side * (halfW * 0.78 + glen * 0.3), min.y + height * 0.3, z);
        mesh.position.copyFrom(rest);
        r.guns.push({ mesh, side, rest, len: glen, recoil: 0 });
      }
    }
    r.bar = new HealthBar(this.scene, "navire", 8, true);
    r.bar.set(r.hp / r.maxHp, true);
  }

  /** Bordée : les canons du flanc tourné vers la cible tirent l'un après l'autre. */
  private broadside(r: Raider) {
    const spec = RAID.difficulty[this.raid?.level ?? "normal"];
    const target = this.siege?.pick(r.root.position, RAID.range);
    if (!target || r.guns.length === 0) { r.gunCd = 1; return; }
    r.gunCd = RAID.reload * spec.reload * rnd(0.85, 1.2);
    const right = new Vector3(Math.cos(r.root.rotation.y), 0, -Math.sin(r.root.rotation.y));
    const to = target.point.subtract(r.root.position);
    const side = Vector3.Dot(right, to) >= 0 ? 1 : -1;
    const guns = r.guns.filter(g => g.side === side);
    guns.forEach((g, i) => this.later(i * rnd(0.16, 0.3), () => this.fireShipGun(r, g, target.key, spec.damage)));
    r.roll += side * 0.05;
  }

  private fireShipGun(r: Raider, g: ShipGun, key: string, dmgMul: number) {
    if (r.state === "sinking" || !this.raiders.includes(r) || !this.raid) return;
    const aimBase = this.siege?.alive(key) ? this.siege.aimPoint(key) : this.siege?.pick(r.root.position, RAID.range)?.point;
    if (!aimBase) return;
    g.mesh.computeWorldMatrix(true);
    const dir = Vector3.TransformNormal(new Vector3(0, 1, 0), g.mesh.getWorldMatrix()).normalize();
    const from = g.mesh.getAbsolutePosition().add(dir.scale(g.len * 0.6));
    const aim = aimBase.add(new Vector3(rnd(-RAID.spread, RAID.spread), rnd(-0.5, 0.5), rnd(-RAID.spread, RAID.spread)));
    const t = Math.min(2.6, Math.max(0.9, Vector3.Distance(from, aim) / 55));
    const gravity = 20;
    const v0 = aim.subtract(from).scale(1 / t);
    v0.y += 0.5 * gravity * t;
    g.recoil = 1;
    this.fx.pirateMuzzle(from, dir);
    this.sfx.pirateCannon(from);
    this.sfx.whistle(from, t);
    const mesh = CreateSphere("boulet-pirate", { diameter: 0.8, segments: 6 }, this.scene);
    mesh.material = this.ballMat;
    mesh.isPickable = false;
    mesh.position.copyFrom(from);
    this.raid.shots++;
    this.balls.push({ mesh, from, v0, t: 0, trail: 0, spec: { ...WEAPONS.canon, gravity }, fuse: t, pirate: RAID.damage * dmgMul });
  }

  /** Boulet pirate arrivé : dégâts au bâtiment touché, sinon il laboure le sol. */
  private pirateImpact(p: Vector3, damage: number) {
    const hit = this.siege?.impact(p, damage) ?? false;
    if (hit && this.raid) this.raid.hits++;
    this.fx.explosion(p, false);
    this.fx.dust(p, hit ? 2.5 : 1.6);
    this.sfx.impact(p, false);
    const near = Vector3.Distance(this.opt.camera.globalPosition, p);
    this.shake = Math.max(this.shake, Math.max(0.05, (hit ? 0.32 : 0.2) - near / 700));
  }

  private updateRaider(r: Raider, dt: number) {
    const o = this.opt;
    const prev = r.root.position.clone();
    if (r.state === "sinking") {
      r.sinkT += dt;
      r.vel.y -= 9 * dt;
      r.vel.scaleInPlace(1 - 0.3 * dt);
      r.root.position.addInPlace(r.vel.scale(dt));
      r.body.rotation.z += dt * 0.35;
      r.body.rotation.x += dt * 0.12;
      this.fx.burning(r.root.position, true);
      r.bar?.root.setEnabled(false);
      if (r.sinkT > 7) this.removeRaider(r);
      return;
    }
    if (r.state === "leaving") {
      // Défaite : le navire repart vers le large en prenant de la hauteur.
      const out = r.root.position.subtract(o.center); out.y = 0; out.normalize();
      r.root.position.addInPlace(out.scale(DEFENSE.raiderSpeed * 2 * dt)).addInPlaceFromFloats(0, 4 * dt, 0);
      r.sinkT += dt;
      if (r.sinkT > 9) this.removeRaider(r);
    }
    else if (r.state === "approach") {
      const entry = new Vector3(o.center.x + Math.sin(r.angle) * r.radius, r.height, o.center.z + Math.cos(r.angle) * r.radius);
      const d = entry.subtract(r.root.position);
      const len = d.length();
      if (len < 3) r.state = "orbit";
      else r.root.position.addInPlace(d.scale(Math.min(1, DEFENSE.raiderSpeed * 2.2 * dt / len)));
    } else {
      r.angle += (DEFENSE.raiderSpeed / r.radius) * dt;
      // Abordage : un templier saute du pont de temps en temps.
      // Pas d'abordage pendant le raid du tutoriel (pas encore de soldats pour repousser les templiers).
      if (o.onLeap && this.raid && !this.raid.ended && !this.gentle) {
        r.leapCd -= dt;
        const next = r.crew.find(h => h.isEnabled());
        if (next && r.leapCd <= 0) {
          r.leapCd = TEMPLARS.leapEvery * rnd(0.7, 1.3);
          if (o.onLeap(next.getAbsolutePosition().clone())) next.setEnabled(false);
        }
      }
      r.root.position.set(o.center.x + Math.sin(r.angle) * r.radius,
        r.height + Math.sin(r.angle * 3) * 1.5, o.center.z + Math.cos(r.angle) * r.radius);
    }
    r.vel = r.root.position.subtract(prev).scale(1 / Math.max(dt, 1e-3));
    if (r.vel.lengthSquared() > 0.01) {
      const want = Math.atan2(r.vel.x, r.vel.z);
      const delta = wrap(want - r.heading);
      r.heading += delta * Math.min(1, dt * 1.5);
      r.body.rotation.z = -delta * 0.3 + r.roll;
    }
    r.roll *= Math.max(0, 1 - 2.5 * dt);
    r.root.rotation.y = r.heading + r.flip;
    // Canons de bordée : recul puis remise en batterie.
    for (const g of r.guns) {
      if (g.recoil <= 0) continue;
      g.recoil = Math.max(0, g.recoil - dt * 1.6);
      const k = g.recoil > 0.8 ? (1 - g.recoil) / 0.2 : g.recoil / 0.8;
      g.mesh.position.x = g.rest.x - g.side * g.len * 0.35 * k;
    }
    if (r.bar) {
      r.bar.root.position.set(r.root.position.x, r.root.position.y + r.top, r.root.position.z);
      r.bar.update(dt, true);
    }
    if (r.state !== "leaving" && this.raid && !this.raid.ended) {
      r.gunCd -= dt;
      const flat = Math.hypot(r.root.position.x - o.center.x, r.root.position.z - o.center.z);
      if (r.gunCd <= 0 && flat < r.radius + 30) this.broadside(r);
    }
    if (r.hp <= 2) this.fx.burning(r.root.position.add(new Vector3(0, 3, 0)), false);
  }

  private hitRaider(r: Raider, at: Vector3, damage = 1, kind: Ball["spec"]["projectile"] = "boulet") {
    r.hp -= damage;
    r.bar?.set(Math.max(0, r.hp) / r.maxHp, true);
    if (kind === "carreau") {
      this.fx.arrowHit(at);
      this.sfx.arrowHit(at);
      r.body.rotation.x += rnd(-0.02, 0.02);
    } else if (kind === "boulet") {
      this.fx.explosion(at);
      this.sfx.impact(at);
      r.body.rotation.x += rnd(-0.08, 0.08);
    } else {
      r.body.rotation.x += rnd(-0.12, 0.12);
    }
    if (r.hp > 0 || r.state === "sinking") return;
    // Coulé : grosse explosion, il pique du nez et tombe dans le vide en brûlant.
    r.state = "sinking";
    r.clips.forEach(g => g.stop());
    r.vel = r.vel.scale(0.6).add(new Vector3(0, 2, 0));
    this.fx.explosion(r.root.position, true);
    this.sfx.impact(r.root.position, true);
    this.later(0.35, () => this.fx.explosion(r.root.position.add(new Vector3(rnd(-6, 6), 2, rnd(-6, 6))), false));
    this.later(0.8, () => { this.fx.explosion(r.root.position, true); this.sfx.impact(r.root.position, false); });
    this.shake = Math.max(this.shake, 0.5);
    if (this.raid) this.raid.sunk++;
    const left = this.raiderCount;
    const last = !this.raid || this.raid.wave + 1 >= this.raid.waves.length;
    this.opt.onStatus(left > 0 ? `Navire de la Secte X abattu ! Encore ${left}…`
      : last ? "Le dernier navire de la Secte X tombe dans le vide !" : "Vague repoussée ! Une autre approche…");
  }

  private removeRaider(r: Raider) {
    const i = this.raiders.indexOf(r);
    if (i >= 0) this.raiders.splice(i, 1);
    this.disposeRaider(r);
  }

  private disposeRaider(r: Raider) {
    r.clips.forEach(g => g.dispose());
    r.bar?.dispose();
    r.root.dispose();
  }

  // --- Canons ----------------------------------------------------------------------------------
  /** Choix de la cible : le navire le plus proche à portée, qui ne coule pas déjà. */
  private pickTarget(c: Cannon) {
    const p = c.root.getAbsolutePosition();
    let best: Raider | undefined, bestD = c.spec.range;
    for (const r of this.raiders) {
      if (r.state === "sinking") continue;
      const d = Vector3.Distance(p, r.root.position);
      if (d < bestD) { best = r; bestD = d; }
    }
    return best;
  }

  /** Vitesse de départ du projectile pour toucher la cible là où elle sera (tir anticipé).
   *  Tir tendu : durée de vol = distance / vitesse. Tir en cloche : durée fixée par la distance. */
  private solve(from: Vector3, r: Raider, spec: WeaponSpec) {
    let aim = r.root.position.clone();
    let t = 1;
    for (let i = 0; i < 3; i++) {
      const d = Vector3.Distance(from, aim);
      t = spec.lob ? spec.lob.base + d * spec.lob.perMeter : Math.min(3.2, Math.max(0.3, d / spec.speed));
      aim = r.root.position.add(r.vel.scale(t));
    }
    const v0 = aim.subtract(from).scale(1 / t);
    v0.y += 0.5 * spec.gravity * t;
    return { v0, t };
  }

  private updateCannon(c: Cannon, dt: number) {
    c.cooldown -= dt;
    if (c.target && (c.target.state === "sinking" || !this.raiders.includes(c.target))) c.target = undefined;
    c.target ??= this.pickTarget(c);
    const spec = c.spec;
    let wantYaw = c.yaw, wantPitch = spec.restPitch;
    let shot: { v0: Vector3; t: number } | undefined;
    if (c.target) {
      c.muzzle.computeWorldMatrix(true);
      shot = this.solve(c.muzzle.getAbsolutePosition(), c.target, spec);
      // Direction de tir exprimée dans le repère du socle (parent de TOURELLE) puis de TOURELLE.
      const parent = c.yawNode.parent as TransformNode;
      const inv = parent.getWorldMatrix().clone().invert();
      const local = Vector3.TransformNormal(shot.v0, inv);
      wantYaw = Math.atan2(local.x, local.z);
      const horiz = Math.hypot(local.x, local.z);
      wantPitch = Math.max(spec.minPitch, Math.min(spec.maxPitch, Math.atan2(local.y, horiz)));
    }
    const dy = wrap(wantYaw - c.yaw);
    const stepY = Math.sign(dy) * Math.min(Math.abs(dy), spec.turnSpeed * dt);
    c.yaw = wrap(c.yaw + stepY);
    c.pitch += Math.sign(wantPitch - c.pitch) * Math.min(Math.abs(wantPitch - c.pitch), spec.turnSpeed * 0.6 * dt);
    c.yawNode.rotationQuaternion = c.yawRest.multiply(Quaternion.RotationAxis(Vector3.Up(), c.yaw));
    // Hausse : rotation autour de X local ; +Z local tourne vers -Y pour un angle positif.
    c.pitchNode.rotationQuaternion = c.pitchRest.multiply(Quaternion.RotationAxis(Vector3.Right(), -c.pitch));
    c.turnSound -= dt;
    if (Math.abs(stepY) > 0.004 && c.turnSound <= 0) {
      this.sfx.turn(c.root.getAbsolutePosition());
      c.turnSound = 0.3;
    }
    if (!shot || c.cooldown > 0 || Math.abs(dy) > 0.05 || Math.abs(wantPitch - c.pitch) > 0.05) return;
    this.fire(c, shot.v0, shot.t, c.target);
  }

  private fire(c: Cannon, v0: Vector3, flight: number, target?: Raider) {
    const spec = c.spec;
    const crew = this.opt.crewed ? this.opt.crewed(c.key) : true;
    c.cooldown = (spec.reload * rnd(0.9, 1.1)) * (crew ? 1 : ARMY.uncrewedReload) * (this.opt.reloadFactor?.() ?? 1);
    this.opt.onFire?.(c.key);
    c.fire?.stop();
    c.fire?.start(false, 1.0);
    // Plusieurs fûts (tourelle double, artillerie navale) : salve, un projectile par fût, les
    // dégâts de la salve partagés entre eux, un petit décalage entre deux coups.
    if (c.muzzles.length > 1) {
      const n = c.muzzles.length;
      const share = { ...spec, damage: spec.damage / n };
      c.muzzles.forEach((m, i) => {
        const shoot = () => { if (c.root.isDisposed()) return; this.shoot(c, m, share, v0, flight, target, i === 0); };
        if (i === 0) shoot(); else this.later(i * 0.13, shoot);
      });
      return;
    }
    this.shoot(c, c.muzzle, spec, v0, flight, target, true);
  }

  /** Un projectile part de la bouche `muzzle` (effets, son, boulet). */
  private shoot(c: Cannon, muzzle: TransformNode, spec: WeaponSpec, v0: Vector3, flight: number, target: Raider | undefined, first: boolean) {
    muzzle.computeWorldMatrix(true);
    const from = muzzle.getAbsolutePosition().clone();
    // Petite imprécision : certains projectiles manquent la cible.
    const spread = v0.length() * spec.spread;
    const v = v0.add(new Vector3(rnd(-spread, spread), rnd(-spread, spread), rnd(-spread, spread)));
    const base = c.root.getAbsolutePosition();
    const cam = this.opt.camera.globalPosition;
    const near = Vector3.Distance(cam, from);
    let mesh: Mesh;
    if (spec.projectile === "carreau") {
      this.fx.bowRelease(from, v);
      this.sfx.bow(from);
      this.later(0.35, () => this.sfx.crank(base));
      mesh = CreateBox("carreau", { width: 0.12, height: 0.12, depth: 2.0 }, this.scene);
      mesh.material = this.boltMat;
    } else if (spec.projectile === "obus") {
      this.fx.mortarBlast(from, v, base);
      this.sfx.mortar(from);
      this.sfx.shellWhistle(from, flight);
      this.later(1.6, () => this.sfx.reload(base));
      this.shake = Math.max(this.shake, Math.max(0.12, 0.5 - near / 500));
      mesh = CreateSphere("obus", { diameter: 1.2, segments: 8 }, this.scene);
      mesh.material = this.shellMat;
    } else {
      this.fx.muzzleBlast(from, v);
      if (first) this.fx.dust(base, 4.6);
      this.sfx.cannon(from);
      if (first) {
        this.sfx.whistle(from, Math.min(2.5, Vector3.Distance(from, target?.root.position ?? from) / spec.speed));
        this.later(1.0, () => this.sfx.reload(base));
      }
      this.shake = Math.max(this.shake, Math.max(0.08, 0.35 - near / 600));
      mesh = CreateSphere("boulet", { diameter: 0.7, segments: 6 }, this.scene);
      mesh.material = this.ballMat;
    }
    mesh.isPickable = false;
    mesh.position.copyFrom(from);
    this.balls.push({ mesh, from, v0: v, t: 0, trail: 0, target, spec, fuse: spec.splash > 0 ? flight : undefined });
  }

  private updateBalls(dt: number) {
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      const kind = b.spec.projectile;
      b.t += dt;
      const p = b.from.add(b.v0.scale(b.t));
      p.y -= 0.5 * b.spec.gravity * b.t * b.t;
      b.mesh.position.copyFrom(p);
      if (b.pirate !== undefined) {
        b.mesh.rotation.x += dt * 4;
        b.trail -= dt;
        if (b.trail <= 0) { this.fx.pirateTrail(p); b.trail = 0.03; }
        if (b.t >= (b.fuse ?? 3)) {
          this.pirateImpact(p, b.pirate);
          b.mesh.dispose();
          this.balls.splice(i, 1);
        }
        continue;
      }
      if (kind === "carreau") {
        // Le carreau suit sa trajectoire (pointe vers l'avant).
        const vel = b.v0.add(new Vector3(0, -b.spec.gravity * b.t, 0));
        b.mesh.lookAt(p.add(vel));
      } else b.mesh.rotation.x += dt * 4;
      b.trail -= dt;
      if (b.trail <= 0) {
        if (kind === "carreau") { this.fx.arrowTrail(p); b.trail = 0.012; }
        else if (kind === "obus") { this.fx.shellTrail(p); b.trail = 0.03; }
        else { this.fx.trail(p); b.trail = 0.025; }
      }
      const reach = kind === "obus" ? DEFENSE.hitRadius * 0.7 : DEFENSE.hitRadius;
      const hit = this.raiders.find(r => r.state !== "sinking" && Vector3.Distance(r.root.position, p) < reach);
      if (b.spec.splash > 0 && (hit || (b.fuse !== undefined && b.t >= b.fuse))) {
        this.shellExplode(p, b.spec);
        b.mesh.dispose();
        this.balls.splice(i, 1);
      } else if (hit) {
        this.hitRaider(hit, p, b.spec.damage, kind);
        b.mesh.dispose();
        this.balls.splice(i, 1);
      } else if (b.t > 6 || p.y < this.opt.islandTop - 160) {
        b.mesh.dispose();
        this.balls.splice(i, 1);
      }
    }
  }

  /** Obus : explosion en l'air, dégâts à tous les navires dans le rayon (moins au bord). */
  private shellExplode(at: Vector3, spec: WeaponSpec) {
    this.fx.shellBlast(at, spec.splash);
    this.sfx.impact(at, true);
    const near = Vector3.Distance(this.opt.camera.globalPosition, at);
    this.shake = Math.max(this.shake, Math.max(0.1, 0.45 - near / 700));
    for (const r of [...this.raiders]) {
      if (r.state === "sinking") continue;
      const d = Vector3.Distance(r.root.position, at);
      if (d > spec.splash) continue;
      this.hitRaider(r, at, spec.damage * (d < spec.splash * 0.5 ? 1 : 0.5), "obus");
    }
  }

  /** Secousse de caméra : petit décalage de la cible, retiré à l'image suivante. */
  private updateShake(dt: number) {
    const cam = this.opt.camera as Camera & { target?: Vector3 };
    if (!cam.target) return;
    cam.target.subtractInPlace(this.shakeOffset);
    this.shakeOffset.setAll(0);
    if (this.shake <= 0.001) return;
    const s = this.shake;
    this.shakeOffset.set(rnd(-s, s), rnd(-s, s) * 0.6, rnd(-s, s));
    cam.target.addInPlace(this.shakeOffset);
    this.shake *= Math.max(0, 1 - 9 * dt);
  }

  /** Pour les tests : état lisible depuis la console. */
  debug() {
    return {
      cannons: [...this.cannons.values()].map(c => ({ key: c.key, kind: c.kind, yaw: c.yaw, pitch: c.pitch, target: !!c.target, fireClip: !!c.fire, cooldown: c.cooldown, muzzles: c.muzzles.length, damage: c.spec.damage, range: c.spec.range, reload: c.spec.reload })),
      raiders: this.raiders.map(r => ({ hp: r.hp, state: r.state, pos: r.root.position.asArray(), guns: r.guns.length })),
      raid: this.raid && { ...this.raid, threat: undefined },
      disabled: [...this.disabled],
      balls: this.balls.length,
    };
  }
}
