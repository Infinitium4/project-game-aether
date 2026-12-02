// Templiers de la Secte X : pendant un raid, ils sautent des navires noirs sur l'île, marchent vers
// les défenses et les bâtiments et les frappent à l'épée. Soldats de terre et gardes du village
// viennent les combattre (troops.ts) ; un templier abattu tombe, puis disparaît dans une fumée.
// - Modèle : art/exports/personnages/templier-secte-x.glb (squelette des soldats, clips attendre,
//   marcher, attaquer, mourir).
// - Ils marchent avec la même foule que les villageois (VillagerCrowd) : chemins autour des murs.
// - À la fin du raid, les survivants repartent d'un bond vers le vide.
// Tout est côté client.
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import { ASSET_ROOT, SOLDIER_FIGHT, TEMPLARS } from "./catalog";
import type { DefenseFx } from "./fx";
import type { DefenseSfx } from "./sfx";
import { HealthBar, type SiegeSystem } from "./siege";
import type { Foe, TroopSystem } from "./troops";
import { VillagerCrowd, type CrowdOptions, type Step, type VillagerInfo } from "./villagers";

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const flat = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.z - b.z);

interface Leap { from: Vector3; to: Vector3; t: number; time: number; height: number; away?: boolean; trail: number }

interface Templar extends Foe {
  info: VillagerInfo;
  max: number;
  bar: HealthBar;
  leap?: Leap;
  /** Bâtiment frappé (clé du siège) et son centre, une fois arrivé au pied. */
  target?: { key: string; point: Vector3; reach: number };
  /** Soldat combattu au corps à corps. */
  duel?: VillagerInfo;
  swing: number;
  dying: boolean;
  shownHp: number;
}

export interface TemplarOptions {
  crowd: Omit<CrowdOptions, "nextPlan" | "clipMap" | "speedRange" | "name">;
  siege: SiegeSystem;
  troops: TroopSystem;
  fx: DefenseFx;
  sfx: DefenseSfx;
  onStatus: (text: string) => void;
}

export class TemplarSystem {
  readonly crowd: VillagerCrowd;
  private readonly list: Templar[] = [];
  private readonly byInfo = new Map<VillagerInfo, Templar>();
  private ready = false;
  private nextId = 1;
  private scanIn = 0;

  constructor(private readonly scene: Scene, private readonly opt: TemplarOptions) {
    this.crowd = new VillagerCrowd(scene, {
      ...opt.crowd,
      name: "templier",
      speedRange: [TEMPLARS.speed, TEMPLARS.speed],
      nextPlan: v => this.plan(v),
    });
  }

  async load() {
    await this.crowd.load(ASSET_ROOT + TEMPLARS.file);
    this.ready = true;
  }

  /** Templiers vivants à terre (ou en plein saut) : le raid n'est gagné qu'une fois tous abattus. */
  get count() { return this.list.filter(t => !t.dying && !t.leap?.away).length; }

  /** Ennemis à combattre, pour les soldats. */
  foes(): Foe[] { return this.list.filter(t => !t.dying && !t.leap); }

  /** Un templier saute du pont (position monde `from`) vers le bord de l'île le plus proche. */
  leap(from: Vector3): boolean {
    if (!this.ready || this.count >= TEMPLARS.maxOnIsland) return false;
    const to = this.landingSpot(from);
    if (!to) return false;
    const [info] = this.crowd.spawn(1, to, [0, 0.4]);
    if (!info) return false;
    const bar = new HealthBar(this.scene, `templier-${this.nextId}`, 1.4, true);
    const t: Templar = {
      id: this.nextId++, info, pos: info.pos, hp: TEMPLARS.hp, max: TEMPLARS.hp, bar, swing: 0, dying: false, shownHp: TEMPLARS.hp,
      leap: { from: from.clone(), to: info.pos.clone(), t: 0, time: TEMPLARS.leapTime, height: rand(4, 6), trail: 0 },
    };
    bar.root.setEnabled(false);
    this.list.push(t);
    this.byInfo.set(info, t);
    this.crowd.setPlan(info, [{ k: "until", fn: () => !t.leap }]);
    return true;
  }

  /** Fin du raid : les survivants repartent d'un bond vers le vide. */
  recall() {
    for (const t of this.list) {
      if (t.dying || t.leap) continue;
      const out = t.info.pos.subtract(this.opt.crowd.center); out.y = 0;
      if (out.lengthSquared() < 1e-3) out.set(1, 0, 0);
      out.normalize();
      t.target = undefined; t.duel = undefined;
      t.leap = { from: t.info.pos.clone(), to: t.info.pos.add(out.scale(30)).addInPlaceFromFloats(0, -40, 0), t: 0, time: 2.2, height: 7, away: true, trail: 0 };
      this.crowd.setPlan(t.info, [{ k: "until", fn: () => false }]);
    }
  }

  // --- Plans -----------------------------------------------------------------------------------
  private plan(info: VillagerInfo): Step[] | undefined {
    const t = this.byInfo.get(info);
    if (!t || t.dying) return [{ k: "wait", t: 1 }];
    if (t.leap) return [{ k: "until", fn: () => !t.leap }];
    t.target = undefined;
    t.duel = undefined;
    // Un soldat le frappe : il se retourne et se bat.
    const foe = this.attacker(t, SOLDIER_FIGHT.reach + 0.6);
    if (foe) {
      t.duel = foe;
      return [{ k: "play", clip: "attaquer", t: 2.2, face: foe.pos, until: () => !this.opt.troops.isAlive(foe) || flat(foe.pos, info.pos) > SOLDIER_FIGHT.reach + 1 }];
    }
    const pick = this.opt.siege.pick(info.pos, 600);
    if (!pick) return [{ k: "wait", t: 1.5 }];
    const key = pick.key;
    const center = pick.point;
    // Au pied du bâtiment, du côté du templier.
    const dir = info.pos.subtract(center); dir.y = 0;
    if (dir.lengthSquared() < 1e-3) dir.set(1, 0, 0);
    dir.normalize();
    const spot = this.crowd.nearestWalkable(center.add(dir.scale(pick.radius + 0.9)), 0.5) ?? center;
    const reach = pick.radius + 3;
    const stop = () => !this.opt.siege.alive(key) || !!this.attacker(t, SOLDIER_FIGHT.reach);
    return [
      { k: "go", to: spot, near: 1.5, max: 12, until: () => stop() || flat(info.pos, center) <= pick.radius + 1.5 },
      { k: "call", fn: () => { if (flat(info.pos, center) <= reach) t.target = { key, point: center, reach }; } },
      { k: "play", clip: "attaquer", t: 8, face: center, until: () => stop() || !t.target },
    ];
  }

  /** Le soldat le plus proche qui combat ce templier, à moins de `range` m. */
  private attacker(t: Templar, range: number): VillagerInfo | undefined {
    let best: VillagerInfo | undefined, bd = range;
    for (const f of this.opt.troops.fighters()) {
      if (f.foe !== t) continue;
      const d = flat(f.info.pos, t.info.pos);
      if (d < bd) { best = f.info; bd = d; }
    }
    return best;
  }

  /** Bord de l'île du côté du navire : dernier point praticable en partant du centre. */
  private landingSpot(from: Vector3): Vector3 | undefined {
    const c = this.opt.crowd.center;
    const dir = from.subtract(c); dir.y = 0;
    if (dir.lengthSquared() < 1e-3) dir.set(1, 0, 0);
    dir.normalize();
    const side = new Vector3(dir.z, 0, -dir.x).scale(rand(-4, 4));
    let last: Vector3 | undefined;
    for (let r = 0; r < this.opt.crowd.roamRadius; r += 1) {
      const x = c.x + dir.x * r + side.x, z = c.z + dir.z * r + side.z;
      if (this.crowd.walkable(x, z)) last = new Vector3(x, 0, z);
    }
    const back = last ? last.subtract(dir.scale(2.5)) : c.clone();
    return this.crowd.nearestWalkable(back, 0.5) ?? this.crowd.nearestWalkable(c, 1);
  }

  // --- Boucle ----------------------------------------------------------------------------------
  update(dt: number) {
    dt = Math.min(dt, 0.1);
    this.crowd.update(dt);
    const o = this.opt;
    this.scanIn -= dt;
    const scan = this.scanIn <= 0;
    if (scan) this.scanIn = 0.4;
    for (const t of [...this.list]) {
      const root = this.crowd.rootOf(t.info);
      // Saut : parabole du pont jusqu'au sol (après le placement par la foule).
      if (t.leap) {
        const L = t.leap;
        L.t += dt;
        const k = Math.min(1, L.t / L.time);
        const p = Vector3.Lerp(L.from, L.to, k);
        p.y += Math.sin(Math.PI * k) * L.height;
        root.position.copyFrom(p);
        root.rotation.y = Math.atan2(L.to.x - L.from.x, L.to.z - L.from.z);
        L.trail -= dt;
        if (L.trail <= 0) { o.fx.pirateTrail(p.add(new Vector3(0, 1, 0))); L.trail = 0.06; }
        if (k >= 1) {
          if (L.away) { this.remove(t); continue; }
          t.leap = undefined;
          o.fx.dust(L.to, 1.6);
          o.sfx.impact(L.to);
          this.crowd.resetPlan(t.info);
        }
        continue;
      }
      if (t.dying) continue;
      // Barre de vie au-dessus de la tête.
      t.bar.root.position.set(t.info.pos.x, t.info.pos.y + 2.7, t.info.pos.z);
      t.bar.update(dt, false);
      if (t.hp < t.shownHp) {
        t.shownHp = t.hp;
        t.bar.set(t.hp / t.max, true);
        o.fx.arrowHit(t.info.pos.add(new Vector3(0, 1.3, 0)));
      }
      if (t.hp <= 0) { this.die(t); continue; }
      // Un soldat arrive au contact : il change d'adversaire.
      if (scan && !t.duel && this.attacker(t, SOLDIER_FIGHT.reach)) this.crowd.resetPlan(t.info);
      // Coups d'épée au rythme du clip « attaquer ».
      if (t.duel) {
        if (!o.troops.isAlive(t.duel)) { t.duel = undefined; continue; }
        if (flat(t.duel.pos, t.info.pos) > SOLDIER_FIGHT.reach + 0.8) continue;
        t.swing += dt;
        if (t.swing >= TEMPLARS.swing) {
          t.swing = 0;
          o.sfx.arrowHit(t.info.pos);
          if (o.troops.wound(t.duel, TEMPLARS.soldierDamage)) t.duel = undefined;
        }
      } else if (t.target) {
        if (!o.siege.alive(t.target.key)) { t.target = undefined; continue; }
        t.swing += dt;
        if (t.swing >= TEMPLARS.swing) {
          t.swing = 0;
          const at = Vector3.Lerp(t.info.pos, t.target.point, 0.6);
          o.siege.strike(t.target.key, TEMPLARS.buildingDamage, at);
        }
      } else t.swing = 0;
    }
  }

  private die(t: Templar) {
    t.dying = true;
    t.target = undefined; t.duel = undefined;
    t.bar.root.setEnabled(false);
    this.opt.sfx.impact(t.info.pos);
    this.crowd.setPlan(t.info, [
      { k: "play", clip: "mourir", t: 3.2 },
      { k: "call", fn: () => { this.opt.fx.dust(t.info.pos, 1.2); this.remove(t); } },
    ]);
    const left = this.count;
    this.opt.onStatus(left > 0 ? `Templier de la Secte X abattu ! Encore ${left} sur l'île.` : "Le dernier templier de la Secte X est tombé !");
  }

  private remove(t: Templar) {
    const i = this.list.indexOf(t);
    if (i >= 0) this.list.splice(i, 1);
    this.byInfo.delete(t.info);
    t.bar.dispose();
    this.crowd.removeOne(t.info);
  }

  clear() {
    for (const t of [...this.list]) this.remove(t);
  }

  debug() {
    return this.list.map(t => ({ id: t.id, hp: t.hp, leap: !!t.leap, dying: t.dying, target: t.target?.key, duel: t.duel?.id, pos: t.info.pos.asArray().map(n => Math.round(n * 10) / 10) }));
  }

  dispose() {
    this.clear();
    this.crowd.dispose();
  }
}
