import * as THREE from 'three';
import type { Settings } from '../../shared/settings';
import { createRenderer, type GameRenderer } from '../engine/createRenderer';
import { GameLoop } from '../engine/GameLoop';
import { AdaptiveResolution } from '../engine/AdaptiveResolution';
import { InputManager } from '../input/InputManager';
import { moveAxes, reconcile, ServerClock, SnapshotBuffer, stepPredicted, INTERP_DELAY_MS, type NetWorld, type PlayerSample, type Predicted } from '../network/netMath';
import type { NetClient } from '../network/NetClient';
import { SERVER, type NetPlayer, type Shot, type Snapshot } from '../network/protocol';
import type { HudStore } from '../ui/hudStore';
import { Loot } from '../loot/Loot';
import { netChestSpots, netChestWeapon } from '../loot/netChests';
import { RARITY } from '../loot/rarity';
import { LOOT_WEAPONS, type LootWeapon } from '../loot/weaponCatalog';
import { Tracers } from '../weapons/Tracers';
import { Viewmodel } from '../weapons/Viewmodel';
import { WeaponState, type WeaponConfig } from '../weapons/weaponState';
import { Arena } from '../world/Arena';
import { solidBoxes, type MapDef } from '../world/mapTypes';
import { getMap } from '../world/maps';
import { netMapId } from '../world/maps/serverMaps';
import { MODE_LABEL, type NetStore, type ScoreRow, type TeamView } from './netStore';
import { ObjectiveViews, RemotePlayers, teamCss } from './RemoteWorld';

const MOUSE_RAD_PER_PX = 0.0022;
const MAX_PITCH = Math.PI / 2 - 0.01;
/** le serveur reçoit les entrées à 30 Hz (un pas de simulation sur deux) */
const INPUT_EVERY_STEPS = 2;
/** cadence locale : jamais plus rapide que le serveur, pour ne jamais envoyer de tir refusé */
const netConfig = (w: LootWeapon): WeaponConfig => ({
  magSize: 1_000_000,
  fireInterval: Math.max(w.config.fireInterval, SERVER.fireIntervalS),
  reloadTime: 2,
  damage: 0,
  auto: w.config.auto,
});
const UNARMED: WeaponConfig = { magSize: 1_000_000, fireInterval: SERVER.fireIntervalS, reloadTime: 2, damage: 0 };
const SEEN_SHOTS_MAX = 256;

export interface NetGameOptions {
  container: HTMLElement;
  hud: HudStore;
  net: NetStore;
  client: NetClient;
  /** snapshot reçu avec `joined` */
  initial: Snapshot;
  settings: Settings;
  onLockChange(locked: boolean): void;
}

/**
 * Partie multijoueur : le serveur est autoritaire. Ce moteur envoie les intentions (axes de
 * déplacement, saut, tir, rechargement), prédit localement le joueur avec la même cinématique,
 * se recale sur chaque snapshot et affiche les autres joueurs interpolés.
 */
export class NetGame {
  private renderer!: GameRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(85, 1, 0.05, 220);
  private arena!: Arena;
  private tracers!: Tracers;
  private viewmodel!: Viewmodel;
  private remote!: RemotePlayers;
  private objectives!: ObjectiveViews;
  private loot!: Loot;
  private input!: InputManager;
  private loop!: GameLoop;
  private resizeObserver?: ResizeObserver;
  private unsubscribe?: () => void;
  private disposed = false;
  private readonly resolution: AdaptiveResolution;

  private readonly me: Predicted = { x: 0, y: 0, z: 0, vy: 0, grounded: true };
  private prev = { x: 0, y: 0, z: 0 };
  private yaw = 0;
  private pitch = 0;
  private recoil = 0;
  private bobPhase = 0;
  private bobAmount = 0;
  private stepCount = 0;
  private jumpQueued = false;
  /** arme en main : aucune au départ, elle vient des coffres */
  private equipped: LootWeapon | null = null;
  private weapon = new WeaponState(UNARMED);

  private snapshot: Snapshot;
  private readonly buffer = new SnapshotBuffer();
  private readonly clock = new ServerClock();
  private readonly samples = new Map<string, PlayerSample>();
  private info = new Map<string, { name: string; team: number; alive: boolean; skinId: string }>();
  private readonly knownNames = new Map<string, string>();
  private readonly seenShots = new Set<string>();
  private lastHealth = -1;
  private lastRowsKey = '';
  private lastTeamsKey = '';
  private fpsFrames = 0;
  private fpsTime = 0;

  private readonly mouse = { dx: 0, dy: 0 };
  private readonly raycaster = new THREE.Raycaster();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly dir = new THREE.Vector3();
  private readonly muzzle = new THREE.Vector3();
  private readonly end = new THREE.Vector3();
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();

  /** carte tirée au sort pour la partie (déduite de son identifiant, comme côté serveur) */
  private readonly map: MapDef;
  private readonly world: NetWorld;

  constructor(private readonly opts: NetGameOptions) {
    this.resolution = new AdaptiveResolution(opts.settings.graphicsQuality);
    this.snapshot = opts.initial;
    this.map = getMap(opts.initial.game.map_id ?? netMapId(opts.initial.match_id));
    this.world = { boxes: solidBoxes(this.map), halfX: this.map.halfX, halfZ: this.map.halfZ };
  }

  async init(): Promise<void> {
    const style = this.opts.settings.renderStyle;
    const handle = await createRenderer(style, this.opts.settings.graphicsQuality);
    if (this.disposed) {
      handle.renderer.dispose();
      return;
    }
    this.renderer = handle.renderer;
    this.opts.container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';

    this.arena = new Arena(this.scene, style, this.map, this.opts.settings.graphicsQuality);
    this.tracers = new Tracers(this.scene, style);
    this.remote = new RemotePlayers(this.scene, style);
    this.objectives = new ObjectiveViews(this.scene);
    this.scene.add(this.camera);
    this.viewmodel = new Viewmodel(this.camera, style, 'ak');
    this.viewmodel.setHidden(true);
    this.loot = new Loot(this.scene, style, this.map, this.world.boxes, {
      spots: netChestSpots(this.map, this.world.boxes),
      manualPickup: true,
      drinks: false,
      roll: (i) => netChestWeapon(this.opts.initial.match_id, i),
    });
    this.input = new InputManager(this.renderer.domElement, this.opts.onLockChange);
    this.raycaster.far = SERVER.hitscanRange;

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.opts.container);
    this.resize();

    this.opts.hud.patch({ mode: 'multiplayer', magSize: 0, weaponName: 'AUCUNE ARME', weaponColor: '', backend: handle.backend === 'webgpu' ? 'WebGPU' : 'WebGL2' });
    this.equip(LOOT_WEAPONS.find(weapon => weapon.id === 'ak')!);
    this.opts.net.patch({ matchName: '' });
    this.unsubscribe = this.opts.client.onSnapshot((s) => this.onSnapshot(s, true));
    this.onSnapshot(this.opts.initial, false);
    const mine = this.myPlayer();
    if (mine) {
      Object.assign(this.me, { x: mine.position.x, y: mine.position.y, z: mine.position.z, vy: 0, grounded: true });
      this.prev = { x: this.me.x, y: this.me.y, z: this.me.z };
    }

    this.loop = new GameLoop({ beforeFrame: () => this.look(), update: (dt) => this.update(dt), render: (alpha, dt) => this.render(alpha, dt) });
    this.loop.start();
  }

  requestLock(): void {
    if (this.snapshot.game.phase === 'finished') return;
    this.input?.requestLock();
  }

  applySettings(): void {
    this.camera.fov = this.opts.settings.fov;
    this.camera.updateProjectionMatrix();
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.opts.container;
    if (w === 0 || h === 0) return;
    this.renderer.setPixelRatio(this.resolution.resize(w, h, window.devicePixelRatio));
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.fov = this.opts.settings.fov;
    this.camera.updateProjectionMatrix();
  }

  private myPlayer(): NetPlayer | undefined {
    return this.snapshot.players.find((p) => p.player_id === this.opts.client.playerId);
  }

  private serverNow(): number {
    return this.clock.now(performance.now());
  }

  private iAmAlive(): boolean {
    const r = this.snapshot.game.roster.find((e) => e.player_id === this.opts.client.playerId);
    return r ? r.alive : true;
  }

  private canAct(): boolean {
    return this.snapshot.game.phase === 'running' && this.iAmAlive();
  }

  // ---------------------------------------------------------------- réseau

  private onSnapshot(s: Snapshot, live: boolean): void {
    if (s.tick < this.snapshot.tick && live) return;
    this.snapshot = s;
    const now = performance.now();
    this.clock.observe(s.server_time_ms, now);

    const frame = new Map<string, PlayerSample>();
    for (const p of s.players) {
      this.knownNames.set(p.player_id, p.display_name);
      frame.set(p.player_id, {
        x: p.position.x, y: p.position.y, z: p.position.z,
        vx: p.velocity.x, vy: p.velocity.y, vz: p.velocity.z,
      });
    }
    this.buffer.push(s.server_time_ms, frame);

    const g = s.game;
    const teamOf = new Map(g.roster.map((r) => [r.player_id, r]));
    this.info = new Map(
      s.players.map((p) => {
        const r = teamOf.get(p.player_id);
        return [p.player_id, { name: p.display_name, team: r?.team_id ?? 1, skinId: r?.skin_id ?? 'scout', alive: r ? r.alive : true }];
      }),
    );

    const mine = this.myPlayer();
    if (mine) {
      const lag = this.opts.client.rttMs / 2000 + 0.03;
      reconcile(this.me, mine.position, mine.velocity, lag, this.world);
      this.syncHud(mine);
    }
    this.handleShots(g.recent_shots);
    this.objectives.setZone(g.zone);
    this.objectives.setFlags(g.flags, now / 1000);
    this.syncNet();
  }

  private syncHud(mine: NetPlayer): void {
    const r = this.snapshot.game.roster.find((e) => e.player_id === mine.player_id);
    const damaged = this.lastHealth >= 0 && mine.health + mine.shield < this.lastHealth;
    this.lastHealth = mine.health + mine.shield;
    this.opts.hud.patch({
      health: Math.round(mine.health),
      shield: Math.round(mine.shield),
      ammo: mine.ammo,
      reloading: !!r?.reload_ends_at_ms,
      kills: r?.kills ?? 0,
      deaths: r?.deaths ?? 0,
      dead: r ? !r.alive : false,
      ...(damaged ? { damageAt: performance.now() } : {}),
    });
  }

  /** Traînées et marqueurs d'impact, dédupliqués par (tireur, numéro de tir). */
  private handleShots(shots: readonly Shot[]): void {
    const now = performance.now() / 1000;
    for (const shot of shots) {
      const key = `${shot.shooter_id}:${shot.shot_sequence}`;
      if (this.seenShots.has(key)) continue;
      this.seenShots.add(key);
      if (this.seenShots.size > SEEN_SHOTS_MAX) this.seenShots.delete(this.seenShots.values().next().value!);

      const mineShot = shot.shooter_id === this.opts.client.playerId;
      if (mineShot) {
        if (shot.hit_player_id) this.opts.hud.patch({ lastHitAt: performance.now() });
        continue; // la traînée de mes tirs est déjà dessinée à la détente
      }
      this.tmpA.set(shot.origin.x, shot.origin.y, shot.origin.z);
      this.dir.set(shot.direction.x, shot.direction.y, shot.direction.z).normalize();
      const hit = shot.hit_player_id ? this.samples.get(shot.hit_player_id) : undefined;
      if (hit) this.tmpB.set(hit.x, hit.y + 1, hit.z);
      else this.tmpB.copy(this.tmpA).addScaledVector(this.dir, SERVER.hitscanRange);
      this.tracers.spawn(this.tmpA, this.tmpB);
      this.remote.notifyShot(shot.shooter_id, this.dir, now);
    }
  }

  /** Alimente le HUD de partie ; ne notifie que sur changement réel. */
  private syncNet(): void {
    const g = this.snapshot.game;
    const myId = this.opts.client.playerId;
    const me = g.roster.find((r) => r.player_id === myId);
    const names = this.knownNames;
    const sizeOf = g.squad_size;

    const teams: TeamView[] = g.teams.map((t) => ({
      id: t.team_id,
      name: t.color === 'red' ? 'ROUGE' : t.color === 'blue' ? 'BLEU' : `ÉQUIPE ${t.team_id}`,
      css: teamCss(t.team_id),
      score: t.score,
      alive: t.alive_count,
      size: sizeOf,
    }));
    const teamsKey = teams.map((t) => `${t.id}:${t.score}:${t.alive}`).join('|');
    const rows: ScoreRow[] = g.roster
      .map((r) => ({
        name: names.get(r.player_id) ?? '…',
        team: r.team_id,
        css: teamCss(r.team_id),
        kills: r.kills,
        deaths: r.deaths,
        alive: r.alive,
        connected: r.connected,
        me: r.player_id === myId,
      }))
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    const rowsKey = rows.map((r) => `${r.name}:${r.team}:${r.kills}:${r.deaths}:${r.alive}:${r.connected}`).join('|');

    const now = this.serverNow();
    const secs = (ms: number | null): number | null => (ms === null ? null : Math.max(0, Math.ceil((ms - now) / 1000)));
    let resultText = '';
    let resultWin: boolean | null = null;
    if (g.result) {
      const w = g.result.winner_team_id;
      resultWin = w === null ? null : w === me?.team_id;
      resultText = w === null ? 'MATCH NUL' : resultWin ? 'VICTOIRE' : 'DÉFAITE';
    }

    this.opts.net.patch({
      mode: g.mode,
      phase: g.phase,
      matchName: MODE_LABEL[g.mode],
      playerCount: g.roster.filter((r) => r.connected).length,
      countdownS: g.phase === 'countdown' ? secs(g.countdown_ends_at_ms) : null,
      remainingS: g.phase === 'running' ? secs(g.ends_at_ms) : null,
      scoreLimit: g.score_limit,
      ...(teamsKey !== this.lastTeamsKey ? { teams } : {}),
      ...(rowsKey !== this.lastRowsKey ? { rows } : {}),
      myTeam: me?.team_id ?? 0,
      respawnS: me && !me.alive && g.phase === 'running' ? secs(me.respawn_at_ms) : null,
      zoneRadius: g.zone ? Math.round(g.zone.radius) : null,
      resultText,
      resultWin,
      pingMs: Math.round(this.opts.client.rttMs),
    });
    this.lastTeamsKey = teamsKey;
    this.lastRowsKey = rowsKey;
  }

  // ------------------------------------------------------------ simulation

  private look(): void {
    if (!this.input.locked) return;
    this.input.consumeMouse(this.mouse);
    const settings = this.opts.settings;
    const k = MOUSE_RAD_PER_PX * settings.sensitivity;
    this.yaw -= this.mouse.dx * k;
    this.pitch -= this.mouse.dy * k * (settings.invertY ? -1 : 1);
    this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch));
  }

  private update(dt: number): void {
    this.prev.x = this.me.x; this.prev.y = this.me.y; this.prev.z = this.me.z;
    this.tracers.update(dt);
    this.viewmodel.update(dt, this.weapon.reloading || !!this.myRoster()?.reload_ends_at_ms, this.weapon.config.reloadTime);
    this.recoil *= Math.exp(-dt * 9);
    this.opts.net.patch({ showScores: this.input.isDown('Tab') });
    if (!this.input.locked) return;

    const alive = this.iAmAlive();
    const fwd = alive ? (this.input.isDown('KeyW') || this.input.isDown('KeyZ') ? 1 : 0) - (this.input.isDown('KeyS') ? 1 : 0) : 0;
    const str = alive ? (this.input.isDown('KeyD') ? 1 : 0) - (this.input.isDown('KeyA') || this.input.isDown('KeyQ') ? 1 : 0) : 0;
    if (this.input.consumePress('Space') && alive) this.jumpQueued = true;
    const axes = moveAxes(this.yaw, fwd, str);

    // prédiction locale + envoi au serveur à 30 Hz
    stepPredicted(this.me, axes.x, axes.z, this.jumpQueued, dt, this.world);
    if (++this.stepCount % INPUT_EVERY_STEPS === 0) {
      this.opts.client.sendInput(axes.x, axes.z, this.jumpQueued);
      this.jumpQueued = false;
    }

    const speed = this.me.grounded ? Math.hypot(axes.x, axes.z) * SERVER.speed : 0;
    this.bobAmount += (Math.min(speed / SERVER.speed, 1.5) - this.bobAmount) * Math.min(1, dt * 10);
    this.bobPhase += speed * dt * 1.9;

    if (this.input.consumePress('KeyR') && alive && this.equipped && this.snapshot.game.phase === 'running') this.opts.client.reload();

    const prompt = this.loot.update(
      dt,
      { x: this.me.x, y: this.me.y, z: this.me.z, yaw: this.yaw },
      this.input.consumePress('KeyE'),
      this.canAct(),
      { onWeapon: (w) => this.equip(w), onDrink: () => false },
    );
    this.opts.hud.patch({ prompt });

    const mine = this.myPlayer();
    const canShoot = !!this.equipped && this.canAct() && !!mine && mine.ammo > 0 && !this.myRoster()?.reload_ends_at_ms;
    if (this.weapon.update(dt, this.input.firing && canShoot)) this.fire();
  }

  /** Arme ramassée : prise en main (la précédente est lâchée, pas reposée au sol). */
  private equip(w: LootWeapon): void {
    this.equipped = w;
    this.weapon = new WeaponState(netConfig(w));
    this.viewmodel.select(w.model);
    this.viewmodel.setHidden(false);
    const rarity = RARITY[w.rarity];
    this.opts.hud.patch({
      weaponName: `${w.name} · ${rarity.label}`,
      weaponColor: rarity.color,
      magSize: SERVER.magSize,
      pickupText: `+ ${w.name} [${rarity.label}]`,
      pickupAt: performance.now(),
    });
  }

  private myRoster() {
    return this.snapshot.game.roster.find((r) => r.player_id === this.opts.client.playerId);
  }

  /** Détente : demande de tir au serveur (qui tranche) + retour visuel immédiat. */
  private fire(): void {
    this.recoil = Math.min(this.recoil + 0.011, 0.07);
    this.viewmodel.fire(1);
    this.syncCamera(1);
    this.camera.getWorldDirection(this.dir);
    this.opts.client.fire(this.dir, this.equipped?.model, this.equipped?.rarity);

    this.viewmodel.muzzleWorld(this.muzzle);
    this.raycaster.set(this.camera.position, this.dir);
    const wall = this.raycaster.intersectObjects(this.arena.meshes, false)[0];
    if (wall) this.end.copy(wall.point);
    else this.end.copy(this.camera.position).addScaledVector(this.dir, SERVER.hitscanRange);
    this.tracers.spawn(this.muzzle, this.end);
  }

  private updateFps(dt: number): void {
    this.fpsFrames++;
    this.fpsTime += dt;
    if (this.fpsTime >= 0.5) {
      this.opts.hud.patch({ fps: Math.round(this.fpsFrames / this.fpsTime) });
      this.fpsFrames = 0;
      this.fpsTime = 0;
    }
  }

  private syncCamera(alpha: number): void {
    const p = this.me;
    const dead = !this.iAmAlive();
    this.camera.position.set(
      this.prev.x + (p.x - this.prev.x) * alpha,
      this.prev.y + (p.y - this.prev.y) * alpha + SERVER.eyeHeight - (dead ? 1.1 : 0) + Math.sin(this.bobPhase * 2) * 0.018 * this.bobAmount,
      this.prev.z + (p.z - this.prev.z) * alpha,
    );
    this.euler.set(this.pitch + this.recoil, this.yaw, Math.sin(this.bobPhase) * 0.0025 * this.bobAmount);
    this.camera.quaternion.setFromEuler(this.euler);
    this.camera.updateMatrixWorld();
  }

  private render(alpha: number, frameDt: number): void {
    this.syncCamera(alpha);
    const now = performance.now();
    this.buffer.sample(this.clock.now(now) - INTERP_DELAY_MS, this.samples);
    this.remote.update(frameDt, now / 1000, this.samples, this.info, this.opts.client.playerId);
    this.objectives.setFlags(this.snapshot.game.flags, now / 1000);
    this.arena.followShadow(this.camera.position.x, this.camera.position.z);
    this.renderer.render(this.scene, this.camera);
    this.updateFps(frameDt);
    const ratio = this.resolution.sample(frameDt);
    if (ratio !== null) this.renderer.setPixelRatio(ratio);
    // les minuteurs (départ, fin, réapparition) avancent entre deux snapshots
    if (Math.floor(now / 250) !== Math.floor((now - frameDt * 1000) / 250)) this.syncNet();
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribe?.();
    if (!this.renderer) return;
    this.loop.stop();
    this.resizeObserver?.disconnect();
    this.input.dispose();
    this.viewmodel.dispose();
    this.remote.dispose();
    this.loot.dispose();
    this.objectives.dispose();
    this.tracers.dispose();
    this.arena.dispose();
    this.renderer.domElement.remove();
    this.renderer.dispose();
  }
}
