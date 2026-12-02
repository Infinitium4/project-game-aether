// Altercations entre les gardes du village et des villageois, sur un ton léger (dessin animé) :
//  - contrôle : le garde interpelle un passant (« ! »), le passant s'étonne (« ? »), proteste en
//    gesticulant (« ?! »), se fait sermonner puis repart, penaud (« … ») ;
//  - fuite : le passant détale en voyant le garde arriver, le garde le rattrape en courant (« !! »),
//    l'escorte jusqu'au poste (devant la caserne) et lui fait la leçon, puis le relâche ;
//  - querelle : deux villageois se disputent en gesticulant, le garde accourt et les sépare, chacun
//    repart de son côté.
// Un garde à la fois (le chef d'une ronde de gardes) ; son coéquipier reste en retrait et regarde.
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Step, VillagerCrowd, VillagerInfo } from "./villagers";

export type IncidentKind = "controle" | "fuite" | "querelle";

/** Ce que les incidents voient d'une ronde de gardes. */
export interface Patrol {
  guard: VillagerInfo;
  /** Halte de la ronde : le coéquipier s'arrête et regarde `look` (undefined = reprend la ronde). */
  hold(look: Vector3 | undefined): void;
}

export interface IncidentOptions {
  civilians: VillagerCrowd;
  guards: VillagerCrowd;
  /** Où le garde emmène un fuyard (devant la caserne, sinon la place). */
  station: () => Vector3;
}

interface Incident {
  kind: IncidentKind;
  patrol: Patrol;
  people: VillagerInfo[];
  finished: Set<VillagerInfo>;
  phase: string;
  t: number;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const flat = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.z - b.z);

export class Incidents {
  private current?: Incident;
  private nextIn = rand(10, 16);

  constructor(private readonly opt: IncidentOptions) {}

  get active() { return this.current?.kind; }

  update(dt: number, patrols: Patrol[]) {
    const c = this.current;
    if (c) {
      c.t += dt;
      // Le garde a été réaffecté (nouvelle escouade…) ou ça traîne : on arrête la scène.
      if (c.patrol.guard.data.scene !== c || c.t > 75) this.finish(c);
      return;
    }
    this.nextIn -= dt;
    if (this.nextIn > 0) return;
    const r = Math.random();
    // Personne à portée : on réessaie un peu plus tard.
    this.nextIn = this.start(r < 0.4 ? "controle" : r < 0.72 ? "fuite" : "querelle", patrols) ? rand(20, 34) : 3;
  }

  /** Lance une scène (pour essayer : __aetherProto.troops.incident("fuite")). Renvoie vrai si lancée. */
  start(kind: IncidentKind, patrols: Patrol[]): boolean {
    if (this.current) return false;
    const civ = this.opt.civilians;
    const free = civ.all.filter(v => civ.isFree(v));
    for (const patrol of patrols.sort(() => Math.random() - 0.5)) {
      const g = patrol.guard.pos;
      const near = free.filter(v => flat(v.pos, g) > 3 && flat(v.pos, g) < 30).sort((a, b) => flat(a.pos, g) - flat(b.pos, g));
      if (kind === "querelle") {
        for (const a of near) {
          const b = near.find(o => o !== a && flat(o.pos, a.pos) < 9);
          if (b) { this.querelle(patrol, a, b); return true; }
        }
        continue;
      }
      const v = near[0];
      if (!v) continue;
      if (kind === "fuite") this.fuite(patrol, v); else this.controle(patrol, v);
      return true;
    }
    return false;
  }

  private begin(kind: IncidentKind, patrol: Patrol, people: VillagerInfo[]): Incident {
    const inc: Incident = { kind, patrol, people, finished: new Set(), phase: "", t: 0 };
    this.current = inc;
    patrol.guard.data.scene = inc;
    people.forEach(p => { p.data.scene = inc; });
    patrol.hold(people[0].pos);
    return inc;
  }

  /** Fin d'un rôle : le villageois reprend sa vie (son plan suivant). */
  private release(inc: Incident, v: VillagerInfo): Step {
    return { k: "call", fn: () => { inc.finished.add(v); if (v.data.scene === inc) v.data.scene = undefined; } };
  }

  /** Scène interrompue : tout le monde reprend sa vie normale. */
  private finish(inc: Incident) {
    if (this.current !== inc) return;
    this.current = undefined;
    for (const p of inc.people) {
      if (p.data.scene === inc) p.data.scene = undefined;
      if (!inc.finished.has(p)) this.opt.civilians.resetPlan(p);
    }
    if (inc.patrol.guard.data.scene === inc) {
      inc.patrol.guard.data.scene = undefined;
      this.opt.guards.resetPlan(inc.patrol.guard);
    }
    inc.patrol.hold(undefined);
  }

  /** Le garde a fini : il reprend sa ronde, les villageois finissent leur rôle tout seuls. */
  private end(inc: Incident): Step {
    return {
      k: "call", fn: () => {
        if (this.current !== inc) return;
        this.current = undefined;
        inc.patrol.guard.data.scene = undefined;
        inc.patrol.hold(undefined);
      },
    };
  }

  // --- Scènes ----------------------------------------------------------------------------------
  private controle(patrol: Patrol, v: VillagerInfo) {
    const inc = this.begin("controle", patrol, [v]);
    const g = patrol.guard;
    this.opt.guards.setPlan(g, [
      { k: "emote", text: "!" },
      { k: "go", to: v.pos, track: true, near: 1.6, fast: 1.15, max: 25 },
      { k: "call", fn: () => { inc.phase = "parle"; } },
      { k: "play", clip: "discuter", t: 2.4, face: v.pos, rate: 1.1 },
      { k: "wait", t: 1.3, face: v.pos },
      { k: "play", clip: "discuter", t: 1.8, face: v.pos, rate: 0.8 },
      { k: "wait", t: 1.4, face: v.pos },
      this.end(inc),
    ]);
    this.opt.civilians.setPlan(v, [
      { k: "until", fn: () => inc.phase === "parle" || flat(g.pos, v.pos) < 2.2, max: 25, face: g.pos },
      { k: "emote", text: "?" },
      { k: "wait", t: 2.1, face: g.pos },
      { k: "emote", text: "?!" },
      { k: "work", style: "discuter", t: 2.6, rate: 1.6, face: g.pos },
      { k: "wait", t: 0.7, face: g.pos },
      { k: "emote", text: "…" },
      { k: "wait", t: 1.1, face: g.pos },
      this.release(inc, v),
    ]);
  }

  private fuite(patrol: Patrol, v: VillagerInfo) {
    const inc = this.begin("fuite", patrol, [v]);
    const g = patrol.guard;
    const civ = this.opt.civilians;
    // Il détale à l'opposé du garde.
    const away = v.pos.subtract(g.pos); away.y = 0;
    away.normalize();
    const flee = civ.nearestWalkable(v.pos.add(away.scale(rand(9, 13))), 0.5) ?? v.pos.add(away.scale(4));
    const station = this.opt.station();
    this.opt.guards.setPlan(g, [
      { k: "emote", text: "!" },
      { k: "go", to: v.pos, track: true, near: 2, fast: 1.1, max: 25, until: () => inc.phase !== "" },
      { k: "emote", text: "!!" },
      { k: "go", to: v.pos, track: true, near: 1.4, fast: 1.8, max: 16, stay: () => inc.phase === "fuite" },
      { k: "call", fn: () => { inc.phase = inc.phase === "fuite" ? "pris" : inc.phase; } },
      { k: "play", clip: "discuter", t: 1.6, face: v.pos, rate: 1.3 },
      { k: "go", to: v.pos, track: true, near: 1.9, fast: 0.95, max: 40, stay: () => inc.phase === "pris" || inc.phase === "escorte" },
      { k: "wait", t: 0.4, face: v.pos },
      { k: "play", clip: "discuter", t: 2.6, face: v.pos, rate: 0.9 },
      { k: "wait", t: 1.2, face: v.pos },
      this.end(inc),
    ]);
    civ.setPlan(v, [
      { k: "until", fn: () => flat(g.pos, v.pos) < 6.5, max: 25, face: g.pos },
      { k: "emote", text: "!" },
      { k: "wait", t: 0.45, face: g.pos },
      { k: "call", fn: () => { inc.phase = "fuite"; } },
      { k: "go", to: flee, near: 0.8, fast: 1.85, max: 9 },
      { k: "call", fn: () => { inc.phase = "pris"; } },
      { k: "until", fn: () => flat(g.pos, v.pos) < 2.3, max: 10, face: g.pos },
      { k: "emote", text: "…" },
      { k: "wait", t: 1.6, face: g.pos },
      { k: "call", fn: () => { inc.phase = "escorte"; } },
      { k: "go", to: station, near: 1.2, fast: 0.8, max: 35 },
      { k: "call", fn: () => { inc.phase = "sermon"; } },
      { k: "wait", t: 0.6, face: g.pos },
      { k: "work", style: "discuter", t: 2.4, rate: 0.7, face: g.pos },
      { k: "emote", text: "…" },
      { k: "wait", t: 1.2, face: g.pos },
      this.release(inc, v),
    ]);
  }

  private querelle(patrol: Patrol, a: VillagerInfo, b: VillagerInfo) {
    const inc = this.begin("querelle", patrol, [a, b]);
    const g = patrol.guard;
    const civ = this.opt.civilians;
    const m = a.pos.add(b.pos).scale(0.5);
    const u = b.pos.subtract(a.pos); u.y = 0;
    if (u.lengthSquared() < 1e-4) u.set(1, 0, 0);
    u.normalize();
    const pa = civ.nearestWalkable(m.subtract(u.scale(0.75)), 0.25) ?? a.pos.clone();
    const pb = civ.nearestWalkable(m.add(u.scale(0.75)), 0.25) ?? b.pos.clone();
    const outA = civ.nearestWalkable(m.subtract(u.scale(7)), 0.5) ?? pa;
    const outB = civ.nearestWalkable(m.add(u.scale(7)), 0.5) ?? pb;
    const there = (v: VillagerInfo, p: Vector3) => flat(v.pos, p) < 0.9;
    patrol.hold(m);
    const side = (me: VillagerInfo, spot: Vector3, other: VillagerInfo, otherSpot: Vector3, out: Vector3, first: boolean): Step[] => [
      { k: "go", to: spot, near: 0.3, fast: 1.1, max: 15 },
      { k: "until", fn: () => there(other, otherSpot) || inc.phase !== "", max: 12, face: other.pos },
      ...(first ? [{ k: "call", fn: () => { inc.phase = "dispute"; } } as Step] : [{ k: "wait", t: 0.7, face: other.pos } as Step]),
      { k: "emote", text: first ? "?!" : "!", t: 2.6 },
      { k: "play", clip: "discuter", t: 30, rate: first ? 1.8 : 1.5, face: other.pos, until: () => inc.phase === "separe" },
      { k: "emote", text: "…" },
      { k: "wait", t: first ? 0.9 : 1.4, face: g.pos },
      { k: "go", to: out, near: 0.8, max: 14 },
      this.release(inc, me),
    ];
    civ.setPlan(a, side(a, pa, b, pb, outA, true));
    civ.setPlan(b, side(b, pb, a, pa, outB, false));
    this.opt.guards.setPlan(g, [
      { k: "until", fn: () => inc.phase === "dispute", max: 25, face: m },
      { k: "wait", t: 1.2, face: m },
      { k: "emote", text: "!" },
      { k: "go", to: m, near: 1.9, fast: 1.45, max: 20 },
      { k: "play", clip: "discuter", t: 1.4, face: m, rate: 1.2 },
      { k: "call", fn: () => { inc.phase = "separe"; } },
      { k: "play", clip: "discuter", t: 1.2, face: m, rate: 0.9 },
      { k: "wait", t: 2.4, face: m },
      this.end(inc),
    ]);
  }
}
