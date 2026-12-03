// Siège de l'île par la Secte X : points de vie des bâtiments et des défenses, barres de vie,
// dégâts visibles (fumée, feu, teinte noircie), effondrement en ruines, réparation contre des
// ressources, villageois qui courent se mettre à l'abri, bilan du raid à l'écran.
// Tout reste côté client : rien n'est envoyé au serveur, une ruine redevient un bâtiment normal
// au prochain chargement (la sauvegarde ne connaît que les poses).
import type { Material } from "@babylonjs/core/Materials/material";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { RULES, RESOURCE_IDS, RESOURCE_LABELS, type Stock } from "../hud/economy";
import { BUILDINGS, isDefense, RAID, type Difficulty } from "./catalog";
import type { DefenseFx } from "./fx";
import type { DefenseSfx } from "./sfx";
import type { Rect, VillagerCrowd, VillagerInfo } from "./villagers";

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** Barre de vie toujours face caméra (fond sombre + jauge), au-dessus d'un objet. */
export class HealthBar {
  readonly root: TransformNode;
  private readonly fill: Mesh;
  private readonly back: Mesh;
  private readonly fillMat: StandardMaterial;
  private shown = 0;

  constructor(scene: Scene, name: string, private readonly width: number, enemy = false) {
    this.root = new TransformNode(`${name}-vie`, scene);
    this.root.billboardMode = TransformNode.BILLBOARDMODE_ALL;
    const backMat = new StandardMaterial(`${name}-vie-fond`, scene);
    backMat.disableLighting = true;
    backMat.emissiveColor = Color3.FromHexString(enemy ? "#1a0a14" : "#0d1a1c");
    backMat.alpha = 0.8;
    this.back = CreatePlane(`${name}-vie-fond`, { width: width + 0.3, height: 0.75 }, scene);
    this.back.material = backMat;
    this.back.parent = this.root;
    this.fillMat = new StandardMaterial(`${name}-vie-jauge`, scene);
    this.fillMat.disableLighting = true;
    this.fill = CreatePlane(`${name}-vie-jauge`, { width, height: 0.45 }, scene);
    this.fill.material = this.fillMat;
    this.fill.parent = this.root;
    this.fill.position.z = -0.02;
    for (const m of [this.back, this.fill]) { m.isPickable = false; m.renderingGroupId = 1; }
    this.set(1, enemy);
    this.root.setEnabled(false);
  }

  set(frac: number, enemy = false) {
    const f = Math.max(0, Math.min(1, frac));
    this.fill.scaling.x = Math.max(0.001, f);
    this.fill.position.x = -(1 - f) * this.width / 2;
    const c = enemy ? Color3.FromHexString("#c43a6a")
      : f > 0.6 ? Color3.FromHexString("#5fe08a") : f > 0.3 ? Color3.FromHexString("#f2c84b") : Color3.FromHexString("#ef5a44");
    this.fillMat.emissiveColor = c;
    this.shown = 6;
    this.root.setEnabled(true);
  }

  /** Cachée quelques secondes après le dernier coup (sauf si `keep`). */
  update(dt: number, keep: boolean) {
    if (!this.root.isEnabled()) return;
    // Lisible de loin : la barre grossit avec la distance à la caméra.
    const cam = this.root.getScene().activeCamera;
    if (cam) this.root.scaling.setAll(Math.max(1, Vector3.Distance(cam.globalPosition, this.root.position) / 70));
    this.shown -= dt;
    if (this.shown <= 0 && !keep) this.root.setEnabled(false);
  }

  dispose() {
    this.back.material?.dispose();
    this.fillMat.dispose();
    this.root.dispose();
  }
}

interface Target {
  key: string;
  kind: string;
  label: string;
  node: TransformNode;
  fp: Rect;
  hp: number;
  max: number;
  top: number;
  ruined: boolean;
  bar: HealthBar;
  /** Matériaux clonés au premier coup (pour noircir ce bâtiment seulement), avec l'original. */
  mats?: { mesh: AbstractMesh; original: Material | null; clone: Material; base: Color3 }[];
  smoke: number;
  collapse: number;
  rest?: { y: number; rx: number; rz: number; sy: number };
}

export interface SiegeOptions {
  fx: DefenseFx;
  sfx: DefenseSfx;
  crowd: () => VillagerCrowd | undefined;
  onStatus: (text: string) => void;
  /** Paie un coût ; renvoie la raison du refus ou undefined. */
  pay?: (cost: Partial<Stock>) => string | undefined;
  onDestroyed: (key: string, kind: string) => void;
  onRepaired: (key: string, kind: string) => void;
  /** Lance un raid (bouton du bilan). */
  raidNow: () => void;
}

export interface RaidReport {
  victory: boolean;
  difficulty: Difficulty;
  waves: number;
  sunk: number;
  shots: number;
  hits: number;
  seconds: number;
}

const DIFF_LABEL: Record<Difficulty, string> = { facile: "Facile", normal: "Normal", difficile: "Difficile" };

export class SiegeSystem {
  private readonly targets = new Map<string, Target>();
  private readonly hidden = new Map<VillagerInfo, string | undefined>();
  private alertOn = false;
  private threat = Vector3.Zero();
  private fleeTimer = 0;
  private destroyedThisRaid: string[] = [];
  private readonly panel: HTMLDivElement;
  private difficulty: Difficulty;
  private mode: "none" | "wave" | "report" | "repair" = "none";

  constructor(private readonly scene: Scene, private readonly opt: SiegeOptions) {
    const asked = new URLSearchParams(window.location.search).get("difficulte") as Difficulty | null;
    this.difficulty = asked && asked in RAID.difficulty ? asked : "normal";
    this.panel = document.createElement("div");
    this.panel.className = "raid-panel";
    Object.assign(this.panel.style, {
      position: "fixed", top: "116px", left: "50%", transform: "translateX(-50%)", zIndex: "40",
      background: "linear-gradient(180deg, rgba(28,14,30,0.92), rgba(14,22,30,0.92))", color: "#f4ead2",
      border: "2px solid #c9a24a", borderRadius: "14px", padding: "10px 16px", font: "600 14px system-ui, sans-serif",
      boxShadow: "0 6px 24px rgba(0,0,0,0.45)", textAlign: "center", display: "none", maxWidth: "min(92vw, 440px)",
    } satisfies Partial<CSSStyleDeclaration>);
    document.body.appendChild(this.panel);
  }

  get level(): Difficulty { return this.difficulty; }
  get alert() { return this.alertOn; }

  // --- Cibles ---------------------------------------------------------------------------------
  register(key: string, kind: string, node: TransformNode, fp: Rect, maxHp?: number) {
    this.unregister(key);
    const max = maxHp ?? RAID.buildingHp[kind] ?? 80;
    const box = node.getHierarchyBoundingVectors(true);
    const label = BUILDINGS.find(b => b.id === kind)?.label ?? kind;
    const bar = new HealthBar(this.scene, `cible-${key}`, Math.min(9, Math.max(4.5, Math.max(fp.hw, fp.hd) * 1.1)));
    bar.root.position.set(node.position.x, box.max.y + 2.2, node.position.z);
    this.targets.set(key, { key, kind, label, node, fp, hp: max, max, top: box.max.y, ruined: false, bar, smoke: 0, collapse: 0 });
  }

  unregister(key: string) {
    const t = this.targets.get(key);
    if (!t) return;
    this.restoreMaterials(t);
    t.bar.dispose();
    this.targets.delete(key);
  }

  /** Cible vivante la plus intéressante pour un navire en `from` : défenses d'abord, puis le reste. */
  pick(from: Vector3, range: number): { key: string; point: Vector3; radius: number } | undefined {
    let best: Target | undefined, bestScore = Infinity;
    for (const t of this.targets.values()) {
      if (t.ruined) continue;
      const d = Math.hypot(t.node.position.x - from.x, t.node.position.z - from.z);
      if (d > range) continue;
      // Défenses en priorité (elles tirent), puis l'hôtel de ville, puis le plus proche.
      const score = d - (isDefense(t.kind) ? 1000 : t.kind === "hotel-de-ville" ? 300 : 0) + rnd(0, 12);
      if (score < bestScore) { best = t; bestScore = score; }
    }
    if (!best) return undefined;
    return { key: best.key, point: this.aimPoint(best), radius: Math.max(best.fp.hw, best.fp.hd) };
  }

  aimPoint(t: Target | string) {
    const tt = typeof t === "string" ? this.targets.get(t) : t;
    if (!tt) return undefined as unknown as Vector3;
    const h = tt.top - tt.node.position.y;
    return new Vector3(tt.node.position.x + rnd(-1, 1), tt.node.position.y + h * rnd(0.25, 0.55), tt.node.position.z + rnd(-1, 1));
  }

  alive(key: string) { const t = this.targets.get(key); return !!t && !t.ruined; }
  get aliveCount() { return [...this.targets.values()].filter(t => !t.ruined).length; }
  get ruinCount() { return [...this.targets.values()].filter(t => t.ruined).length; }

  /** Coup direct sur une cible précise (épée d'un templier). */
  strike(key: string, damage: number, at: Vector3) {
    const t = this.targets.get(key);
    if (t && !t.ruined) this.damage(t, damage, at);
  }

  /** Un boulet pirate explose en `at` : dégâts au bâtiment touché (le plus proche dans son emprise). */
  impact(at: Vector3, damage: number): boolean {
    let hit: Target | undefined, best = Infinity;
    for (const t of this.targets.values()) {
      if (t.ruined) continue;
      const d = Math.hypot(t.node.position.x - at.x, t.node.position.z - at.z);
      const r = Math.max(t.fp.hw, t.fp.hd) + 1.5;
      if (d < r && d < best && at.y < t.top + 3) { hit = t; best = d; }
    }
    if (!hit) return false;
    this.damage(hit, damage, at);
    return true;
  }

  private damage(t: Target, amount: number, at: Vector3) {
    t.hp = Math.max(0, t.hp - amount);
    t.bar.set(t.hp / t.max);
    this.darken(t);
    this.opt.fx.debris(at);
    this.opt.sfx.woodCrack(at);
    if (t.hp > 0) return;
    // Détruit : effondrement, gros nuage, il reste des ruines noircies qui fument.
    t.ruined = true;
    t.collapse = 0.001;
    t.rest = { y: t.node.position.y, rx: t.node.rotation.x, rz: t.node.rotation.z, sy: t.node.scaling.y };
    this.opt.fx.explosion(at, true);
    this.opt.fx.dust(t.node.position, Math.max(t.fp.hw, t.fp.hd) * 1.2);
    this.opt.sfx.collapse(t.node.position);
    this.destroyedThisRaid.push(t.label);
    this.opt.onStatus(`${t.label} détruit${/e$/.test(t.label) && !/Canon|Mortier/.test(t.label) ? "e" : ""} par la Secte X !`);
    this.opt.onDestroyed(t.key, t.kind);
    // Ceux qui s'y cachaient ressortent en courant.
    for (const [v, key] of this.hidden) if (key === t.key) { this.opt.crowd()?.resetPlan(v); this.hidden.delete(v); }
    this.renderRepairButton();
  }

  /** Teinte noircie selon les dégâts (matériaux clonés pour ce bâtiment seulement). */
  private darken(t: Target) {
    if (!t.mats) {
      t.mats = [];
      for (const mesh of t.node.getChildMeshes(false)) {
        const original = mesh.material;
        if (!original) continue;
        const clone = original.clone(`${original.name}-degats-${t.key}`);
        if (!clone) continue;
        const c = clone as unknown as { albedoColor?: Color3; diffuseColor?: Color3 };
        const base = (c.albedoColor ?? c.diffuseColor ?? Color3.White()).clone();
        mesh.material = clone;
        t.mats.push({ mesh, original, clone, base });
      }
    }
    const k = t.ruined ? 0.3 : 1 - 0.5 * (1 - t.hp / t.max);
    const scorch = Color3.FromHexString("#2a1d18");
    for (const m of t.mats) {
      const c = m.clone as unknown as { albedoColor?: Color3; diffuseColor?: Color3 };
      const col = c.albedoColor ?? c.diffuseColor;
      if (col) Color3.LerpToRef(scorch, m.base, k, col);
    }
  }

  private restoreMaterials(t: Target) {
    t.mats?.forEach(m => { m.mesh.material = m.original; m.clone.dispose(); });
    t.mats = undefined;
  }

  // --- Alerte : villageois à l'abri --------------------------------------------------------------
  setAlert(on: boolean, threat?: Vector3) {
    if (threat) this.threat.copyFrom(threat);
    if (on === this.alertOn) return;
    this.alertOn = on;
    this.fleeTimer = 0;
    if (on) { this.destroyedThisRaid = []; return; }
    // Fin d'alerte : tout le monde ressort.
    const crowd = this.opt.crowd();
    for (const v of this.hidden.keys()) crowd?.resetPlan(v);
    this.hidden.clear();
  }

  private shelterFor(v: VillagerInfo) {
    let best: Target | undefined, bestD = Infinity;
    for (const t of this.targets.values()) {
      if (t.ruined || !["maison", "hotel-de-ville", "caserne"].includes(t.kind)) continue;
      const d = Vector3.Distance(v.pos, t.node.position);
      if (d < bestD) { best = t; bestD = d; }
    }
    return best;
  }

  private flee() {
    const crowd = this.opt.crowd();
    if (!crowd) return;
    for (const v of crowd.all) {
      if (this.hidden.has(v) || !crowd.isFree(v)) continue;
      const shelter = this.shelterFor(v);
      if (shelter) {
        const out = v.pos.subtract(shelter.node.position); out.y = 0;
        if (out.lengthSquared() < 0.01) out.set(1, 0, 0);
        out.normalize();
        const door = crowd.nearestWalkable(shelter.node.position.add(out.scale(Math.max(shelter.fp.hw, shelter.fp.hd) + 1.2)), 0.5);
        if (!door) continue;
        this.hidden.set(v, shelter.key);
        crowd.setPlan(v, [
          { k: "emote", text: "!", t: 1.4 },
          { k: "go", to: door, near: 1.2, fast: 1.9, max: 18 },
          { k: "hide", t: 600, face: shelter.node.position },
        ]);
      } else {
        // Pas d'abri : il court à l'opposé des navires et se tapit.
        const away = v.pos.subtract(this.threat); away.y = 0; away.normalize();
        const spot = crowd.nearestWalkable(v.pos.add(away.scale(rnd(10, 16))), 0.5) ?? v.pos;
        this.hidden.set(v, undefined);
        crowd.setPlan(v, [
          { k: "emote", text: "!!", t: 1.4 },
          { k: "go", to: spot, near: 1, fast: 1.9, max: 10 },
          { k: "until", fn: () => !this.alertOn, max: 600, face: this.threat },
        ]);
      }
    }
  }

  // --- Boucle -----------------------------------------------------------------------------------
  update(dt: number) {
    if (this.alertOn) {
      this.fleeTimer -= dt;
      if (this.fleeTimer <= 0) { this.fleeTimer = 1.2; this.flee(); }
    }
    for (const t of this.targets.values()) {
      t.bar.update(dt, !t.ruined && t.hp < t.max && this.alertOn);
      if (t.collapse > 0 && t.rest) {
        // Effondrement en 1,4 s : il s'affaisse, penche et se tasse.
        t.collapse = Math.min(1, t.collapse + dt / 1.4);
        const e = t.collapse * t.collapse;
        const h = t.top - t.rest.y;
        t.node.position.y = t.rest.y - h * 0.18 * e;
        t.node.scaling.y = t.rest.sy * (1 - 0.55 * e);
        t.node.rotation.x = t.rest.rx + 0.08 * e;
        t.node.rotation.z = t.rest.rz - 0.06 * e;
        if (t.collapse >= 1) { t.collapse = 0; this.darken(t); t.bar.root.setEnabled(false); }
      }
      // Fumée et feu selon l'état (au plus quelques bouffées par seconde par bâtiment).
      const frac = t.hp / t.max;
      if (!t.ruined && frac > 0.6) continue;
      t.smoke -= dt;
      if (t.smoke > 0) continue;
      t.smoke = t.ruined ? 0.45 : frac < 0.3 ? 0.12 : 0.3;
      const p = new Vector3(t.node.position.x + rnd(-t.fp.hw, t.fp.hw) * 0.5, t.ruined ? t.node.position.y + 1 : t.top * 0.6 + t.node.position.y * 0.4,
        t.node.position.z + rnd(-t.fp.hd, t.fp.hd) * 0.5);
      this.opt.fx.burning(p, !t.ruined && frac < 0.3);
    }
  }

  /** Soin ciblé (dragons du Pacte) : bâtiments abîmés à moins de `radius` m (à plat) ; renvoie leurs positions. */
  healNear(at: Vector3, radius: number, share: number): Vector3[] {
    const out: Vector3[] = [];
    for (const t of this.targets.values()) {
      if (t.ruined || t.hp >= t.max) continue;
      const dx = t.node.position.x - at.x, dz = t.node.position.z - at.z;
      if (dx * dx + dz * dz > radius * radius) continue;
      t.hp = Math.min(t.max, t.hp + t.max * share);
      if (t.hp >= t.max) this.restoreMaterials(t);
      else this.darken(t);
      out.push(t.node.position);
    }
    return out;
  }

  /** Après le raid : les bâtiments abîmés (non détruits) se réparent seuls, doucement. */
  heal(dt: number) {
    for (const t of this.targets.values()) {
      if (t.ruined || t.hp >= t.max) continue;
      t.hp = Math.min(t.max, t.hp + t.max * 0.08 * dt);
      if (t.hp >= t.max) this.restoreMaterials(t);
      else this.darken(t);
    }
  }

  // --- Réparation des ruines ------------------------------------------------------------------
  repairCost(): Partial<Stock> {
    const cost: Partial<Stock> = {};
    for (const t of this.targets.values()) {
      if (!t.ruined) continue;
      const c = RULES[t.kind]?.cost ?? {};
      for (const r of RESOURCE_IDS) if (c[r]) cost[r] = (cost[r] ?? 0) + Math.ceil((c[r] ?? 0) * RAID.repairShare);
    }
    return cost;
  }

  repairAll() {
    if (this.alertOn) { this.opt.onStatus("Impossible de réparer pendant le raid."); return; }
    const ruins = [...this.targets.values()].filter(t => t.ruined);
    if (ruins.length === 0) return;
    const refused = this.opt.pay?.(this.repairCost());
    if (refused) { this.opt.onStatus(`Réparation impossible : ${refused}`); return; }
    for (const t of ruins) {
      if (t.rest) {
        t.node.position.y = t.rest.y;
        t.node.scaling.y = t.rest.sy;
        t.node.rotation.x = t.rest.rx;
        t.node.rotation.z = t.rest.rz;
      }
      t.collapse = 0;
      t.ruined = false;
      t.hp = t.max;
      this.restoreMaterials(t);
      t.bar.root.setEnabled(false);
      this.opt.fx.dust(t.node.position, Math.max(t.fp.hw, t.fp.hd));
      this.opt.onRepaired(t.key, t.kind);
    }
    this.opt.sfx.reload(ruins[0].node.position);
    this.opt.onStatus(ruins.length > 1 ? `${ruins.length} bâtiments réparés.` : `${ruins[0].label} réparé.`);
    this.renderRepairButton();
  }

  // --- Panneau à l'écran ------------------------------------------------------------------------
  private costText(cost: Partial<Stock>) {
    return RESOURCE_IDS.filter(r => cost[r]).map(r => `${cost[r]} ${RESOURCE_LABELS[r].toLowerCase()}`).join(", ");
  }

  private button(text: string, onClick: () => void, primary = false) {
    const b = document.createElement("button");
    b.textContent = text;
    Object.assign(b.style, {
      margin: "6px 4px 0", padding: "6px 12px", borderRadius: "9px", cursor: "pointer", font: "700 13px system-ui, sans-serif",
      border: "1px solid #c9a24a", background: primary ? "#c9a24a" : "rgba(255,255,255,0.08)", color: primary ? "#1c1410" : "#f4ead2",
    } satisfies Partial<CSSStyleDeclaration>);
    b.onclick = e => { e.stopPropagation(); onClick(); };
    return b;
  }

  /** Bandeau pendant le raid : vague, navires restants. */
  showWave(wave: number, waves: number, ships: number) {
    this.mode = "wave";
    this.panel.replaceChildren();
    this.panel.style.display = "block";
    this.panel.style.pointerEvents = "none";
    const title = document.createElement("div");
    title.textContent = `⚔ Raid de la Secte X · ${DIFF_LABEL[this.difficulty]}`;
    title.style.color = "#e8b04a";
    const line = document.createElement("div");
    line.style.fontWeight = "500";
    line.textContent = `Vague ${wave}/${waves} · ${ships} navire${ships > 1 ? "s" : ""} en approche`;
    this.panel.append(title, line);
  }

  /** Bilan du raid : victoire ou défaite, chiffres, réparation, difficulté du prochain raid. */
  showReport(r: RaidReport) {
    this.mode = "report";
    this.panel.replaceChildren();
    this.panel.style.display = "block";
    this.panel.style.pointerEvents = "auto";
    const title = document.createElement("div");
    title.style.fontSize = "18px";
    title.style.color = r.victory ? "#8fe6a0" : "#ff8a6a";
    title.textContent = r.victory ? "Victoire ! Le raid est repoussé" : "Défaite : la Secte X a ravagé l'île";
    const stats = document.createElement("div");
    stats.style.fontWeight = "500";
    stats.style.margin = "6px 0 2px";
    const acc = r.shots > 0 ? Math.round(100 * r.hits / r.shots) : 0;
    stats.innerHTML = `Navires coulés : <b>${r.sunk}</b> · vagues : <b>${r.waves}</b> · durée : <b>${Math.round(r.seconds)} s</b><br>`
      + `Boulets pirates : <b>${r.shots}</b> (${acc} % au but) · détruits : <b>${this.destroyedThisRaid.length}</b>`
      + (this.destroyedThisRaid.length ? `<br><span style="opacity:.8">${[...new Set(this.destroyedThisRaid)].join(", ")}</span>` : "");
    this.panel.append(title, stats);
    if (this.ruinCount > 0) {
      const cost = this.repairCost();
      this.panel.append(this.button(`🔨 Réparer tout (${this.costText(cost)})`, () => { this.repairAll(); if (this.ruinCount === 0) this.hidePanel(); }, true));
    }
    const row = document.createElement("div");
    row.style.marginTop = "6px";
    row.style.fontWeight = "500";
    row.append("Prochain raid : ");
    for (const d of Object.keys(RAID.difficulty) as Difficulty[]) {
      const b = this.button(DIFF_LABEL[d], () => { this.difficulty = d; this.showReport(r); }, d === this.difficulty);
      row.append(b);
    }
    this.panel.append(row);
    this.panel.append(this.button("Relancer un raid (T)", () => { this.hidePanel(); this.opt.raidNow(); }));
    this.panel.append(this.button("Fermer", () => this.hidePanel()));
  }

  hidePanel() {
    this.mode = "none";
    this.panel.style.display = "none";
    this.renderRepairButton();
  }

  /** Petit bouton « Réparer » qui reste tant qu'il y a des ruines (panneau fermé). */
  private renderRepairButton() {
    if (this.alertOn || this.mode === "wave" || this.mode === "report") return;
    if (this.ruinCount === 0) { this.mode = "none"; this.panel.style.display = "none"; return; }
    this.mode = "repair";
    this.panel.replaceChildren(this.button(`🔨 Réparer les ruines (${this.costText(this.repairCost())})`, () => this.repairAll(), true));
    this.panel.style.display = "block";
    this.panel.style.pointerEvents = "auto";
  }

  clear() {
    this.setAlert(false);
    for (const key of [...this.targets.keys()]) this.unregister(key);
    this.mode = "none";
    this.panel.style.display = "none";
  }

  dispose() {
    this.clear();
    this.panel.remove();
  }

  debug() {
    return [...this.targets.values()].map(t => ({ key: t.key, kind: t.kind, hp: Math.round(t.hp), max: t.max, ruined: t.ruined }));
  }
}
