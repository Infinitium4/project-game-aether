import type { BotSkill } from '../../shared/settings';
import { createPlayerState, stepPlayer, type MoveIntent, type PlayerState } from '../player/playerPhysics';
import { PISTOL, SHOTGUN, TRAINING_RIFLE, WeaponState, type WeaponConfig } from '../weapons/weaponState';
import type { BotWeaponId } from '../weapons/weaponModels';
import type { Aabb } from '../world/collision';
import { firstHit, lineOfSight, rayBox } from './geometry';
import type { NavGrid, Point2 } from './navGrid';

export type { BotSkill };
export type BotState = 'patrol' | 'combat' | 'hunt';

export const BOT_EYE = 1.55;
/** au-dessus de cette hauteur (depuis les pieds), l'impact compte comme un tir à la tête */
export const BOT_HEAD_Y = 1.45;
const CHEST = 1.2;
const MAX_HEALTH = 100;

interface SkillParams {
  /** délai (s) entre la première vue de l'ennemi et le premier tir */
  reaction: number;
  /** vitesse de rotation max de la visée (rad/s) */
  turnRate: number;
  /** dispersion de base (rad, écart-type) */
  spread: number;
  /** pause moyenne (s) entre deux rafales */
  fireGap: number;
  /** fraction de la vitesse max du joueur */
  speed: number;
  sight: number;
  hearing: number;
}

export const SKILLS: Record<BotSkill, SkillParams> = {
  easy: { reaction: 0.75, turnRate: 3, spread: 0.04, fireGap: 1.1, speed: 0.7, sight: 40, hearing: 25 },
  normal: { reaction: 0.45, turnRate: 4.8, spread: 0.024, fireGap: 0.7, speed: 0.85, sight: 60, hearing: 40 },
  hard: { reaction: 0.22, turnRate: 7.5, spread: 0.012, fireGap: 0.4, speed: 1, sight: 80, hearing: 55 },
};

const WEAPON_CONFIG: Record<BotWeaponId, WeaponConfig> = { pistol: PISTOL, ak: TRAINING_RIFLE, shotgun: SHOTGUN };
/** dégâts infligés au joueur par projectile */
const BOT_DAMAGE: Record<BotWeaponId, number> = { pistol: 13, ak: 8, shotgun: 7 };
/** distance de combat préférée, trop près, portée utile */
const RANGE: Record<BotWeaponId, { pref: number; min: number; max: number }> = {
  pistol: { pref: 12, min: 4, max: 40 },
  ak: { pref: 18, min: 7, max: 60 },
  shotgun: { pref: 5, min: 0, max: 18 },
};

export interface BotTarget {
  x: number;
  y: number;
  z: number;
  alive: boolean;
  /** instant (temps de simulation) du dernier tir du joueur : les bots l'entendent */
  lastShotAt: number;
}

export interface BotWorld {
  target: BotTarget;
  boxes: readonly Aabb[];
  nav: NavGrid;
  time: number;
  rng(): number;
  onTracer(ox: number, oy: number, oz: number, ex: number, ey: number, ez: number): void;
  onHitPlayer(damage: number, headshot: boolean, bot: BotAgent): void;
}

const targetBox: Aabb = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * Cerveau d'un bot : perception (champ de vision, ligne de vue, ouïe), machine à états
 * patrouille / combat / traque, déplacement sur la grille de navigation (A*), visée à vitesse
 * limitée avec dispersion, rafales. Aucune dépendance au rendu : testable seul.
 */
export class BotAgent {
  readonly body: PlayerState = createPlayerState(0, 0, 0);
  alive = true;
  health = MAX_HEALTH;
  deadTime = 0;
  yaw = 0;
  pitch = 0;
  state: BotState = 'patrol';
  weaponId: BotWeaponId = 'ak';
  weapon = new WeaponState(TRAINING_RIFLE);
  walkPhase = 0;
  /** vrai l'espace d'un instant après un tir (animation du modèle) */
  shotAt = -10;
  visible = false;

  private readonly intent: MoveIntent = { forward: 0, strafe: 0, jump: false, sprint: false, yaw: 0 };
  private senseTimer = 0;
  private reactionLeft = 0;
  private sinceSeen = 99;
  private lastKnown: Point2 = { x: 0, z: 0 };
  private huntTime = 0;
  private lookTimer = 0;

  private path: Point2[] = [];
  private pathIdx = 0;
  private pathGoal: Point2 = { x: 0, z: 0 };
  private pathTimer = 0;
  private patrolGoal: Point2 | null = null;
  private patrolPause = 0;

  private strafeSign = 1;
  private strafeTimer = 0;
  private burstLeft = 3;
  private burstPause = 0;
  private triggerHeld = false;

  private stuckTimer = 0;
  private stuckX = 0;
  private stuckZ = 0;
  private jumpTimer = 0;
  private wantMove = false;
  private scanPhase = 0;

  constructor(readonly id: number, readonly skill: SkillParams) {
    this.scanPhase = id * 1.7;
  }

  /** (Ré)apparition à un point donné, arme choisie pour cette vie. */
  spawn(x: number, y: number, z: number, weaponId: BotWeaponId, yaw: number): void {
    Object.assign(this.body, createPlayerState(x, y, z));
    this.alive = true;
    this.health = MAX_HEALTH;
    this.deadTime = 0;
    this.yaw = yaw;
    this.pitch = 0;
    this.state = 'patrol';
    this.weaponId = weaponId;
    this.weapon = new WeaponState(WEAPON_CONFIG[weaponId]);
    this.visible = false;
    this.sinceSeen = 99;
    this.path = [];
    this.pathIdx = 0;
    this.patrolGoal = null;
    this.patrolPause = 0.5;
    this.burstLeft = 3;
    this.burstPause = 0;
    this.stuckX = x;
    this.stuckZ = z;
  }

  /** Retourne `true` si ce coup tue le bot. */
  takeDamage(amount: number, fromX: number, fromZ: number): boolean {
    if (!this.alive) return false;
    this.health -= amount;
    if (this.health <= 0) {
      this.health = 0;
      this.alive = false;
      this.deadTime = 0;
      return true;
    }
    // touché par un tireur invisible : on part à sa recherche
    this.lastKnown = { x: fromX, z: fromZ };
    if (!this.visible && this.state !== 'combat') {
      this.state = 'hunt';
      this.huntTime = 0;
      this.pathTimer = 0;
    }
    return false;
  }

  update(dt: number, w: BotWorld): void {
    if (!this.alive) {
      this.deadTime += dt;
      return;
    }
    const b = this.body;
    const sk = this.skill;

    this.senseTimer -= dt;
    if (this.senseTimer <= 0) {
      this.senseTimer = 0.1;
      this.perceive(w);
    }
    this.sinceSeen += dt;

    // machine à états
    if (this.visible) {
      this.state = 'combat';
    } else if (this.state === 'combat') {
      this.state = 'hunt';
      this.huntTime = 0;
      this.lookTimer = 0;
      this.pathTimer = 0;
    }

    const range = RANGE[this.weaponId];
    let mx = 0;
    let mz = 0;
    let speed = 0;
    let aimYaw = this.yaw;
    let aimPitch = 0;
    let turnScale = 0.5;
    let wantFire = false;
    const t = w.target;
    this.wantMove = false;

    if (this.state === 'combat' && t.alive) {
      const dx = t.x - b.x;
      const dz = t.z - b.z;
      const d = Math.hypot(dx, dz) || 1;
      const nx = dx / d;
      const nz = dz / d;
      aimYaw = Math.atan2(-dx, -dz);
      aimPitch = Math.atan2(t.y + CHEST - (b.y + BOT_EYE), d);
      turnScale = 1;

      this.strafeTimer -= dt;
      if (this.strafeTimer <= 0) {
        this.strafeSign = w.rng() < 0.5 ? -1 : 1;
        this.strafeTimer = 0.7 + w.rng() * 1.3;
      }
      const advance = d > range.pref * 1.3 ? 1 : d < range.min ? -1 : this.weaponId === 'shotgun' && d > 3 ? 1 : 0;
      if (advance === 1 && !w.nav.clearLine(b.x, b.z, t.x, t.z) && this.followPath(t, w, dt)) {
        mx = this.moveX;
        mz = this.moveZ;
      } else {
        const strafe = this.weaponId === 'shotgun' ? 0.35 : 0.9;
        mx = nx * advance * 0.8 - nz * this.strafeSign * strafe;
        mz = nz * advance * 0.8 + nx * this.strafeSign * strafe;
      }
      speed = 0.85;
      this.wantMove = true;

      // tir : réaction passée, visée suffisamment proche, à portée
      this.reactionLeft -= dt;
      const aimErr = Math.hypot(wrapAngle(aimYaw - this.yaw) * Math.cos(this.pitch), aimPitch - this.pitch);
      wantFire = this.reactionLeft <= 0 && aimErr < (d < 8 ? 0.18 : 0.08) && d <= range.max;
    } else if (this.state === 'hunt') {
      this.huntTime += dt;
      const arrived = Math.hypot(this.lastKnown.x - b.x, this.lastKnown.z - b.z) < 1.6;
      if (this.huntTime > 14) this.state = 'patrol';
      else if (arrived) {
        // fouille : balayage du regard puis retour en patrouille
        this.lookTimer += dt;
        aimYaw = this.yaw + Math.sin(w.time * 3 + this.scanPhase) * 1.2;
        turnScale = 0.8;
        if (this.lookTimer > 2.5) this.state = 'patrol';
      } else if (this.followPath(this.lastKnown, w, dt)) {
        mx = this.moveX;
        mz = this.moveZ;
        speed = 0.95;
        this.wantMove = true;
        aimYaw = Math.atan2(-mx, -mz);
      }
    }
    if (this.state === 'patrol') {
      if (this.patrolPause > 0) {
        this.patrolPause -= dt;
        aimYaw = this.yaw + Math.sin(w.time * 1.3 + this.scanPhase) * 0.8;
        turnScale = 0.4;
      } else {
        if (!this.patrolGoal) this.patrolGoal = this.pickPatrolGoal(w);
        if (this.patrolGoal && this.followPath(this.patrolGoal, w, dt)) {
          mx = this.moveX;
          mz = this.moveZ;
          speed = 0.55;
          this.wantMove = true;
          aimYaw = Math.atan2(-mx, -mz);
        } else {
          this.patrolGoal = null;
          this.patrolPause = 0.6 + w.rng() * 2;
        }
      }
    }

    // visée à vitesse limitée
    const maxStep = sk.turnRate * turnScale * dt;
    const yawErr = wrapAngle(aimYaw - this.yaw);
    this.yaw += clamp(yawErr * Math.min(1, dt * 9), -maxStep, maxStep);
    this.pitch += clamp((aimPitch - this.pitch) * Math.min(1, dt * 9), -maxStep, maxStep);

    // déplacement
    const len = Math.hypot(mx, mz);
    if (len > 0.01) {
      this.intent.yaw = Math.atan2(-mx, -mz);
      this.intent.forward = Math.min(1, len) * speed * sk.speed;
    } else {
      this.intent.forward = 0;
    }
    this.jumpTimer = Math.max(0, this.jumpTimer - dt);
    this.intent.jump = this.jumpTimer > 0;
    stepPlayer(b, this.intent, dt, w.boxes);
    this.walkPhase += Math.hypot(b.vx, b.vz) * dt * 2.2;
    this.checkStuck(dt, w);

    // armement
    const seesThreat = this.visible && this.state === 'combat';
    if (!seesThreat && !this.weapon.reloading && this.weapon.ammo < this.weapon.config.magSize * 0.4) this.weapon.startReload();
    this.burstPause = Math.max(0, this.burstPause - dt);
    let pull = wantFire && this.burstPause <= 0;
    if (this.weapon.config.auto === false) {
      const edge = pull && !this.triggerHeld;
      this.triggerHeld = pull;
      pull = edge;
    }
    if (this.weapon.update(dt, pull)) {
      this.shoot(w);
      if (--this.burstLeft <= 0) {
        this.burstLeft = this.weaponId === 'ak' ? 3 + Math.floor(w.rng() * 4) : this.weaponId === 'pistol' ? 1 + Math.floor(w.rng() * 2) : 1;
        this.burstPause = sk.fireGap * (0.5 + w.rng());
      }
    }
  }

  /** Vecteur de déplacement renseigné par `followPath`. */
  private moveX = 0;
  private moveZ = 0;

  private perceive(w: BotWorld): void {
    const t = w.target;
    const b = this.body;
    const sk = this.skill;
    if (!t.alive) {
      this.visible = false;
      return;
    }
    const ex = b.x;
    const ey = b.y + BOT_EYE;
    const ez = b.z;
    const dx = t.x - ex;
    const dz = t.z - ez;
    const d = Math.hypot(dx, dz);

    let sees = false;
    if (d <= sk.sight) {
      // champ de vision de 150° (vision périphérique), omnidirectionnel à bout portant
      const fx = -Math.sin(this.yaw);
      const fz = -Math.cos(this.yaw);
      const inView = d < 4 || (dx * fx + dz * fz) / (d || 1) > Math.cos(1.31);
      sees =
        inView &&
        (lineOfSight(w.boxes, ex, ey, ez, t.x, t.y + CHEST, t.z) || lineOfSight(w.boxes, ex, ey, ez, t.x, t.y + 1.65, t.z));
    }
    if (sees) {
      if (!this.visible) this.reactionLeft = sk.reaction * (0.8 + w.rng() * 0.5);
      this.visible = true;
      this.sinceSeen = 0;
      this.lastKnown = { x: t.x, z: t.z };
      return;
    }
    this.visible = false;

    // ouïe : un tir proche trahit la position (avec une imprécision)
    if (w.time - t.lastShotAt < 0.35 && d < sk.hearing) {
      this.lastKnown = { x: t.x + (w.rng() - 0.5) * 6, z: t.z + (w.rng() - 0.5) * 6 };
      if (this.state === 'patrol') {
        this.state = 'hunt';
        this.huntTime = 0;
        this.lookTimer = 0;
        this.pathTimer = 0;
      }
    }
  }

  /** Suit le chemin A* vers `goal` ; faux si arrivé ou sans chemin. Renseigne `moveX/moveZ`. */
  private followPath(goal: Point2, w: BotWorld, dt: number): boolean {
    const b = this.body;
    this.pathTimer -= dt;
    const goalMoved = Math.hypot(goal.x - this.pathGoal.x, goal.z - this.pathGoal.z) > 3;
    if (this.pathTimer <= 0 || goalMoved || this.pathIdx >= this.path.length) {
      this.path = w.nav.findPath(b.x, b.z, goal.x, goal.z) ?? [];
      this.pathIdx = 0;
      this.pathGoal = { x: goal.x, z: goal.z };
      this.pathTimer = 0.8 + w.rng() * 0.4;
    }
    while (this.pathIdx < this.path.length) {
      const p = this.path[this.pathIdx]!;
      if (Math.hypot(p.x - b.x, p.z - b.z) < 0.6) this.pathIdx++;
      else break;
    }
    if (this.pathIdx >= this.path.length) return false;
    const p = this.path[this.pathIdx]!;
    const dx = p.x - b.x;
    const dz = p.z - b.z;
    const d = Math.hypot(dx, dz) || 1;
    this.moveX = dx / d;
    this.moveZ = dz / d;
    return true;
  }

  private pickPatrolGoal(w: BotWorld): Point2 | null {
    const b = this.body;
    let best: Point2 | null = null;
    for (let i = 0; i < 12; i++) {
      const p = w.nav.randomReachable(w.rng);
      if (!p) return null;
      const d = Math.hypot(p.x - b.x, p.z - b.z);
      if (d >= 8 && d <= 45) return p;
      best = p;
    }
    return best;
  }

  /** Bloqué contre un obstacle : saut, changement de côté, nouveau chemin. */
  private checkStuck(dt: number, w: BotWorld): void {
    this.stuckTimer += dt;
    if (this.stuckTimer < 0.6) return;
    const b = this.body;
    const moved = Math.hypot(b.x - this.stuckX, b.z - this.stuckZ);
    if (this.wantMove && moved < 0.12) {
      this.jumpTimer = 0.35;
      this.strafeSign = -this.strafeSign;
      this.pathTimer = 0;
      if (this.state === 'patrol' && w.rng() < 0.5) this.patrolGoal = null;
    }
    this.stuckTimer = 0;
    this.stuckX = b.x;
    this.stuckZ = b.z;
  }

  private shoot(w: BotWorld): void {
    const b = this.body;
    const sk = this.skill;
    const cfg = this.weapon.config;
    const cy = Math.cos(this.pitch);
    const dirX = -Math.sin(this.yaw) * cy;
    const dirY = Math.sin(this.pitch);
    const dirZ = -Math.cos(this.yaw) * cy;
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);
    const ox = b.x;
    const oy = b.y + BOT_EYE;
    const oz = b.z;
    const moving = Math.hypot(b.vx, b.vz) > 1;
    const sigma = sk.spread * (moving ? 1.6 : 1);
    this.shotAt = w.time;

    const t = w.target;
    targetBox.minX = t.x - 0.4;
    targetBox.maxX = t.x + 0.4;
    targetBox.minY = t.y;
    targetBox.maxY = t.y + 1.8;
    targetBox.minZ = t.z - 0.4;
    targetBox.maxZ = t.z + 0.4;

    const gauss = (): number => (w.rng() + w.rng() + w.rng() - 1.5) * 1.15;
    for (let p = 0; p < (cfg.pellets ?? 1); p++) {
      const spread = sigma + (cfg.spread ?? 0) * (cfg.pellets ? 0.6 : 0);
      const gx = gauss() * spread;
      const gy = gauss() * spread;
      let dx = dirX + rightX * gx;
      let dy = dirY + gy;
      let dz = dirZ + rightZ * gx;
      const n = Math.hypot(dx, dy, dz);
      dx /= n;
      dy /= n;
      dz /= n;

      const wall = firstHit(w.boxes, ox, oy, oz, dx, dy, dz, 120);
      const hit = t.alive ? rayBox(ox, oy, oz, dx, dy, dz, targetBox, wall) : Infinity;
      const reach = Math.min(wall, hit);
      w.onTracer(ox + dx * 0.7, oy - 0.25, oz + dz * 0.7, ox + dx * reach, oy + dy * reach, oz + dz * reach);
      if (hit < wall) {
        const falloff = hit < 15 ? 1 : Math.max(0.45, 1 - (hit - 15) / 80);
        const headshot = oy + dy * hit - t.y > BOT_HEAD_Y;
        w.onHitPlayer(BOT_DAMAGE[this.weaponId] * falloff * (headshot ? 1.6 : 1), headshot, this);
      }
    }
  }
}
