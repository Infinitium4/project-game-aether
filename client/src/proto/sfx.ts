// Bruitages des défenses, fabriqués par synthèse WebAudio : aucun fichier son, aucun service,
// rien de copié. Chaque son est un petit « instrument » (bruit filtré, oscillateurs, enveloppes)
// joué au moment voulu, avec une réverbération générée et un volume qui baisse avec la distance.

type Pos = { x: number; y: number; z: number };

export interface SfxListener {
  /** Position de la caméra (pour le volume selon la distance et le panoramique). */
  position: () => Pos;
  /** Vecteur « droite » de la caméra (panoramique gauche/droite). */
  right: () => Pos;
}

export class DefenseSfx {
  private ctx?: AudioContext;
  private master?: GainNode;
  private wet?: GainNode;
  private noiseBuf?: AudioBuffer;
  muted = false;
  private readonly unlock = () => { void this.ensure()?.resume(); };

  constructor(private readonly listener: SfxListener, private readonly target: EventTarget = window) {
    // Les navigateurs n'autorisent le son qu'après un geste du joueur (clic, touche).
    target.addEventListener("pointerdown", this.unlock);
    target.addEventListener("keydown", this.unlock);
  }

  dispose() {
    window.clearTimeout(this.ambienceTimer);
    this.target.removeEventListener("pointerdown", this.unlock);
    this.target.removeEventListener("keydown", this.unlock);
    void this.ctx?.close();
    this.ctx = undefined;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  private ensure(): AudioContext | undefined {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return undefined;
    const ctx = new AC();
    this.ctx = ctx;
    // Compresseur final : les explosions restent fortes sans saturer.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 5;
    comp.attack.value = 0.003;
    comp.release.value = 0.25;
    comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    this.master.connect(comp);
    // Réverbération « plein air » : réponse impulsionnelle de bruit qui décroît (2,2 s).
    const len = Math.floor(ctx.sampleRate * 2.2);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    const verb = ctx.createConvolver();
    verb.buffer = ir;
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.35;
    this.wet.connect(verb).connect(this.master);
    // Bruit blanc réutilisé par tous les sons (2 s).
    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const n = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
    return ctx;
  }

  /** Voie de sortie d'un son placé dans le monde : volume selon la distance, panoramique. */
  private voice(at: Pos | undefined, gain: number, wet = 1) {
    const ctx = this.ensure();
    if (!ctx || ctx.state !== "running" || !this.master || !this.wet) return undefined;
    let g = gain, pan = 0;
    if (at) {
      const cam = this.listener.position(), r = this.listener.right();
      const dx = at.x - cam.x, dy = at.y - cam.y, dz = at.z - cam.z;
      const d = Math.hypot(dx, dy, dz);
      g *= 1 / (1 + Math.max(0, d - 60) / 90);
      pan = Math.max(-0.8, Math.min(0.8, (dx * r.x + dy * r.y + dz * r.z) / Math.max(d, 1)));
    }
    const out = ctx.createGain();
    out.gain.value = g;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    out.connect(p);
    p.connect(this.master);
    const send = ctx.createGain();
    send.gain.value = wet;
    p.connect(send).connect(this.wet);
    return { ctx, out, t: ctx.currentTime };
  }

  private noise(ctx: AudioContext, t: number, dur: number) {
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf!;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    s.start(t, Math.random() * 0.5, dur + 0.05);
    return s;
  }

  private env(ctx: AudioContext, t: number, peak: number, attack: number, decay: number) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    return g;
  }

  /** Coup de canon : claquement, souffle grave qui s'assombrit, coup de bélier sous 60 Hz, écho. */
  cannon(at?: Pos) {
    const v = this.voice(at, 1.0, 1.2);
    if (!v) return;
    const { ctx, out, t } = v;
    // 1. Claquement (bruit très aigu, 25 ms)
    const crack = this.noise(ctx, t, 0.05);
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 2500;
    crack.connect(hp).connect(this.env(ctx, t, 0.9, 0.001, 0.05)).connect(out);
    // 2. Souffle : bruit passe-bas qui descend de 3 kHz à 120 Hz
    const blast = this.noise(ctx, t, 1.6);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.Q.value = 0.8;
    lp.frequency.setValueAtTime(3200, t);
    lp.frequency.exponentialRampToValueAtTime(120, t + 1.1);
    blast.connect(lp).connect(this.env(ctx, t, 1.4, 0.004, 1.5)).connect(out);
    // 3. Coup de bélier : sinus qui chute de 110 à 32 Hz
    const thump = ctx.createOscillator();
    thump.type = "sine";
    thump.frequency.setValueAtTime(110, t);
    thump.frequency.exponentialRampToValueAtTime(32, t + 0.45);
    thump.connect(this.env(ctx, t, 1.6, 0.003, 0.7)).connect(out);
    thump.start(t);
    thump.stop(t + 0.8);
    // 4. Écho sur les falaises de l'île (retard filtré)
    const echo = ctx.createDelay(1.0);
    echo.delayTime.value = 0.38;
    const fb = ctx.createGain();
    fb.gain.value = 0.28;
    const elp = ctx.createBiquadFilter();
    elp.type = "lowpass";
    elp.frequency.value = 700;
    lp.connect(echo);
    echo.connect(elp).connect(fb).connect(echo);
    const eg = ctx.createGain();
    eg.gain.value = 0.35;
    elp.connect(eg).connect(out);
  }

  /** Sifflement du boulet qui file (glissando descendant, très discret). */
  whistle(at: Pos | undefined, duration: number) {
    const v = this.voice(at, 0.12, 0.5);
    if (!v) return;
    const { ctx, out, t } = v;
    const o = ctx.createOscillator();
    o.type = "triangle";
    o.frequency.setValueAtTime(1700, t + 0.05);
    o.frequency.exponentialRampToValueAtTime(700, t + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(1, t + 0.15);
    g.gain.setValueAtTime(1, t + duration * 0.8);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + duration + 0.05);
  }

  /** Impact : explosion sourde + craquements de bois + débris qui retombent. */
  impact(at?: Pos, big = false) {
    const v = this.voice(at, big ? 1.3 : 0.9, 1.3);
    if (!v) return;
    const { ctx, out, t } = v;
    const boom = this.noise(ctx, t, big ? 2.2 : 1.2);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(big ? 1800 : 2400, t);
    lp.frequency.exponentialRampToValueAtTime(90, t + (big ? 1.8 : 0.9));
    boom.connect(lp).connect(this.env(ctx, t, 1.5, 0.005, big ? 2.0 : 1.0)).connect(out);
    const sub = ctx.createOscillator();
    sub.frequency.setValueAtTime(80, t);
    sub.frequency.exponentialRampToValueAtTime(28, t + 0.6);
    sub.connect(this.env(ctx, t, big ? 1.8 : 1.1, 0.004, big ? 1.2 : 0.6)).connect(out);
    sub.start(t);
    sub.stop(t + 1.4);
    // Craquements : petites salves de bruit passe-bande à des instants aléatoires
    const n = big ? 14 : 7;
    for (let i = 0; i < n; i++) {
      const tt = t + 0.05 + Math.random() * (big ? 1.6 : 0.7);
      const s = this.noise(ctx, tt, 0.04);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.value = 6;
      bp.frequency.value = 900 + Math.random() * 2600;
      s.connect(bp).connect(this.env(ctx, tt, 0.25 + Math.random() * 0.3, 0.002, 0.05)).connect(out);
    }
  }

  /** Rechargement : écouvillon puis claquement métallique (partiels inharmoniques). */
  reload(at?: Pos) {
    const v = this.voice(at, 0.32, 0.6);
    if (!v) return;
    const { ctx, out, t } = v;
    const swab = this.noise(ctx, t, 0.35);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(600, t);
    bp.frequency.linearRampToValueAtTime(1400, t + 0.3);
    bp.Q.value = 2;
    swab.connect(bp).connect(this.env(ctx, t, 0.5, 0.08, 0.25)).connect(out);
    const tt = t + 0.45;
    for (const [f, a] of [[523, 0.6], [1371, 0.35], [2290, 0.2], [3170, 0.12]] as const) {
      const o = ctx.createOscillator();
      o.frequency.value = f * (0.98 + Math.random() * 0.04);
      o.connect(this.env(ctx, tt, a, 0.002, 0.35)).connect(out);
      o.start(tt);
      o.stop(tt + 0.45);
    }
  }

  /** Cliquetis de la tourelle qui pivote (crémaillère). */
  turn(at?: Pos) {
    const v = this.voice(at, 0.16, 0.3);
    if (!v) return;
    const { ctx, out, t } = v;
    for (let i = 0; i < 4; i++) {
      const tt = t + i * 0.07;
      const s = this.noise(ctx, tt, 0.02);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.value = 9;
      bp.frequency.value = 1900 + i * 120;
      s.connect(bp).connect(this.env(ctx, tt, 0.8, 0.001, 0.03)).connect(out);
    }
  }

  /** Fanfare de la caserne : trois notes de cuivre qui montent (troupe formée). */
  fanfare() {
    const v = this.voice(undefined, 0.14, 0.7);
    if (!v) return;
    const { ctx, out, t } = v;
    const notes: [number, number, number][] = [[392, 0, 0.16], [523, 0.17, 0.16], [659, 0.34, 0.42]];
    for (const [f, dt, len] of notes) {
      const tt = t + dt;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(900, tt);
      lp.frequency.linearRampToValueAtTime(2600, tt + 0.06);
      lp.frequency.linearRampToValueAtTime(1300, tt + len);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, tt);
      g.gain.exponentialRampToValueAtTime(1, tt + 0.03);
      g.gain.setValueAtTime(0.9, tt + len - 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, tt + len + 0.12);
      lp.connect(g).connect(out);
      for (const det of [-5, 4]) {
        const o = ctx.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = f;
        o.detune.value = det;
        o.connect(lp);
        o.start(tt);
        o.stop(tt + len + 0.15);
      }
    }
    // Petit roulement de tambour sous la fanfare.
    for (let i = 0; i < 5; i++) {
      const tt = t + i * 0.07;
      const s = this.noise(ctx, tt, 0.06);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 220;
      bp.Q.value = 1.5;
      s.connect(bp).connect(this.env(ctx, tt, 0.7 - i * 0.08, 0.002, 0.06)).connect(out);
    }
  }

  /** Rugissement de dragon (sons synthétisés) : grondement en dents de scie qui monte puis retombe,
   *  souffle rauque par-dessus. `pitch` < 1 pour un gros dragon, > 1 pour un dragonneau. */
  roar(at?: Pos, pitch = 1) {
    const v = this.voice(at, 0.5, 0.9);
    if (!v) return;
    const { ctx, out, t } = v;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.Q.value = 3;
    lp.frequency.setValueAtTime(300 * pitch, t);
    lp.frequency.linearRampToValueAtTime(1300 * pitch, t + 0.35);
    lp.frequency.exponentialRampToValueAtTime(220 * pitch, t + 1.5);
    lp.connect(this.env(ctx, t, 1, 0.08, 1.5)).connect(out);
    for (const det of [-18, 0, 13]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(70 * pitch, t);
      o.frequency.linearRampToValueAtTime(118 * pitch, t + 0.4);
      o.frequency.exponentialRampToValueAtTime(52 * pitch, t + 1.5);
      o.detune.value = det;
      // Râle : modulation rapide de la hauteur.
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 27;
      const depth = ctx.createGain();
      depth.gain.value = 9 * pitch;
      lfo.connect(depth).connect(o.frequency);
      o.connect(lp);
      o.start(t); o.stop(t + 1.7);
      lfo.start(t); lfo.stop(t + 1.7);
    }
    const breath = this.noise(ctx, t, 1.4);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 700 * pitch;
    bp.Q.value = 0.7;
    breath.connect(bp).connect(this.env(ctx, t, 0.5, 0.1, 1.2)).connect(out);
  }

  /** Souffle de feu : grand « fouff » de bruit filtré qui s'ouvre puis se ferme. */
  fireBreath(at?: Pos) {
    const v = this.voice(at, 0.55, 0.8);
    if (!v) return;
    const { ctx, out, t } = v;
    const n = this.noise(ctx, t, 1.1);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(400, t);
    lp.frequency.exponentialRampToValueAtTime(3500, t + 0.15);
    lp.frequency.exponentialRampToValueAtTime(300, t + 1.0);
    n.connect(lp).connect(this.env(ctx, t, 1.2, 0.05, 1.0)).connect(out);
  }

  /** Éclosion : petits craquements de coquille puis un pépiement aigu. */
  hatch(at?: Pos) {
    const v = this.voice(at, 0.45, 0.6);
    if (!v) return;
    const { ctx, out, t } = v;
    for (let i = 0; i < 5; i++) {
      const tt = t + i * 0.09 + Math.random() * 0.04;
      const c = this.noise(ctx, tt, 0.03);
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 1800 + Math.random() * 1500;
      c.connect(hp).connect(this.env(ctx, tt, 0.9, 0.001, 0.04)).connect(out);
    }
    const o = ctx.createOscillator();
    o.type = "triangle";
    const tt = t + 0.55;
    o.frequency.setValueAtTime(900, tt);
    o.frequency.linearRampToValueAtTime(1500, tt + 0.12);
    o.frequency.linearRampToValueAtTime(1100, tt + 0.25);
    o.connect(this.env(ctx, tt, 0.35, 0.02, 0.25)).connect(out);
    o.start(tt); o.stop(tt + 0.32);
  }

  /** Cor d'alarme du raid : deux notes graves de cuivre, deux fois. */
  alarm() {
    const v = this.voice(undefined, 0.22, 0.9);
    if (!v) return;
    const { ctx, out, t } = v;
    const notes: [number, number][] = [[196, 0], [233, 0.55], [196, 1.2], [262, 1.75]];
    for (const [f, dt] of notes) {
      const tt = t + dt;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(400, tt);
      lp.frequency.linearRampToValueAtTime(1600, tt + 0.15);
      lp.frequency.linearRampToValueAtTime(700, tt + 0.5);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, tt);
      g.gain.exponentialRampToValueAtTime(1, tt + 0.06);
      g.gain.setValueAtTime(1, tt + 0.38);
      g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.52);
      lp.connect(g).connect(out);
      for (const det of [-6, 0, 7]) {
        const o = ctx.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = f;
        o.detune.value = det;
        o.connect(lp);
        o.start(tt);
        o.stop(tt + 0.55);
      }
    }
  }

  // --- Tour d'archers ---------------------------------------------------------------------------
  /** Tir de baliste : claquement sec de la corde, vibration grave des bras, souffle du carreau. */
  bow(at?: Pos) {
    const v = this.voice(at, 0.55, 0.5);
    if (!v) return;
    const { ctx, out, t } = v;
    const snap = this.noise(ctx, t, 0.04);
    const hp = ctx.createBiquadFilter();
    hp.type = "bandpass";
    hp.frequency.value = 3200;
    hp.Q.value = 1.2;
    snap.connect(hp).connect(this.env(ctx, t, 0.9, 0.001, 0.04)).connect(out);
    // Corde qui vibre : dent de scie très courte qui descend, passée au filtre
    const twang = ctx.createOscillator();
    twang.type = "sawtooth";
    twang.frequency.setValueAtTime(190 + Math.random() * 30, t);
    twang.frequency.exponentialRampToValueAtTime(95, t + 0.25);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(1800, t);
    lp.frequency.exponentialRampToValueAtTime(300, t + 0.25);
    twang.connect(lp).connect(this.env(ctx, t, 0.5, 0.002, 0.3)).connect(out);
    twang.start(t);
    twang.stop(t + 0.35);
    // Souffle du carreau qui part
    const whoosh = this.noise(ctx, t + 0.02, 0.3);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 1.5;
    bp.frequency.setValueAtTime(2400, t);
    bp.frequency.exponentialRampToValueAtTime(700, t + 0.3);
    whoosh.connect(bp).connect(this.env(ctx, t + 0.02, 0.35, 0.03, 0.25)).connect(out);
  }

  /** Carreau qui se plante dans la coque : « tchac » de bois + petit tintement de cristal. */
  arrowHit(at?: Pos) {
    const v = this.voice(at, 0.5, 0.7);
    if (!v) return;
    const { ctx, out, t } = v;
    const thud = this.noise(ctx, t, 0.08);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 650 + Math.random() * 300;
    bp.Q.value = 3;
    thud.connect(bp).connect(this.env(ctx, t, 1.0, 0.001, 0.09)).connect(out);
    const ping = ctx.createOscillator();
    ping.type = "sine";
    ping.frequency.value = 2600 + Math.random() * 500;
    ping.connect(this.env(ctx, t, 0.12, 0.002, 0.25)).connect(out);
    ping.start(t);
    ping.stop(t + 0.3);
  }

  /** Cliquetis du treuil qui retend la baliste. */
  crank(at?: Pos) {
    const v = this.voice(at, 0.14, 0.3);
    if (!v) return;
    const { ctx, out, t } = v;
    for (let i = 0; i < 6; i++) {
      const tt = t + i * 0.055;
      const s = this.noise(ctx, tt, 0.015);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.value = 12;
      bp.frequency.value = 3000 - i * 90;
      s.connect(bp).connect(this.env(ctx, tt, 0.7, 0.001, 0.02)).connect(out);
    }
  }

  // --- Mortier ----------------------------------------------------------------------------------
  /** Départ du mortier : « boum » creux et très grave (tube court), souffle sourd. */
  mortar(at?: Pos) {
    const v = this.voice(at, 1.1, 1.4);
    if (!v) return;
    const { ctx, out, t } = v;
    const thump = ctx.createOscillator();
    thump.type = "sine";
    thump.frequency.setValueAtTime(75, t);
    thump.frequency.exponentialRampToValueAtTime(24, t + 0.6);
    thump.connect(this.env(ctx, t, 2.0, 0.004, 0.9)).connect(out);
    thump.start(t);
    thump.stop(t + 1.0);
    // Résonance du tube (« bonk » métallique)
    const tube = ctx.createOscillator();
    tube.type = "triangle";
    tube.frequency.setValueAtTime(210, t);
    tube.frequency.exponentialRampToValueAtTime(150, t + 0.4);
    tube.connect(this.env(ctx, t, 0.35, 0.003, 0.5)).connect(out);
    tube.start(t);
    tube.stop(t + 0.6);
    const blast = this.noise(ctx, t, 1.2);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(1400, t);
    lp.frequency.exponentialRampToValueAtTime(80, t + 0.9);
    blast.connect(lp).connect(this.env(ctx, t, 1.3, 0.005, 1.1)).connect(out);
  }

  /** Obus qui monte puis redescend : sifflement qui grimpe puis plonge (au moment de la chute). */
  shellWhistle(at: Pos | undefined, duration: number) {
    const v = this.voice(at, 0.13, 0.6);
    if (!v) return;
    const { ctx, out, t } = v;
    const o = ctx.createOscillator();
    o.type = "sine";
    const half = duration * 0.5;
    o.frequency.setValueAtTime(900, t + half);
    o.frequency.linearRampToValueAtTime(1500, t + half + duration * 0.15);
    o.frequency.exponentialRampToValueAtTime(420, t + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.setValueAtTime(0.0001, t + half);
    g.gain.exponentialRampToValueAtTime(1, t + half + 0.3);
    g.gain.setValueAtTime(1, t + duration * 0.95);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration + 0.05);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + duration + 0.1);
  }
  // --- Raid : bombardement pirate ---------------------------------------------------------------
  /** Canon pirate au loin : coup plus sourd et plus rauque que nos canons, avec écho long. */
  pirateCannon(at?: Pos) {
    const v = this.voice(at, 0.9, 1.4);
    if (!v) return;
    const { ctx, out, t } = v;
    const blast = this.noise(ctx, t, 1.8);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.Q.value = 1.2;
    lp.frequency.setValueAtTime(1600, t);
    lp.frequency.exponentialRampToValueAtTime(70, t + 1.3);
    blast.connect(lp).connect(this.env(ctx, t, 1.5, 0.006, 1.6)).connect(out);
    const thump = ctx.createOscillator();
    thump.type = "triangle";
    thump.frequency.setValueAtTime(85, t);
    thump.frequency.exponentialRampToValueAtTime(26, t + 0.5);
    thump.connect(this.env(ctx, t, 1.4, 0.004, 0.8)).connect(out);
    thump.start(t);
    thump.stop(t + 0.9);
    const echo = ctx.createDelay(1.0);
    echo.delayTime.value = 0.55;
    const fb = ctx.createGain();
    fb.gain.value = 0.35;
    const elp = ctx.createBiquadFilter();
    elp.type = "lowpass";
    elp.frequency.value = 500;
    lp.connect(echo);
    echo.connect(elp).connect(fb).connect(echo);
    elp.connect(out);
  }

  /** Craquement de charpente touchée : salve de claquements secs et grincement grave. */
  woodCrack(at?: Pos) {
    const v = this.voice(at, 0.55, 0.8);
    if (!v) return;
    const { ctx, out, t } = v;
    for (let i = 0; i < 9; i++) {
      const tt = t + 0.04 + Math.random() * 0.45;
      const s = this.noise(ctx, tt, 0.05);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.value = 4;
      bp.frequency.value = 500 + Math.random() * 1800;
      s.connect(bp).connect(this.env(ctx, tt, 0.5 + Math.random() * 0.4, 0.002, 0.07)).connect(out);
    }
    const groan = ctx.createOscillator();
    groan.type = "sawtooth";
    groan.frequency.setValueAtTime(70 + Math.random() * 30, t + 0.1);
    groan.frequency.linearRampToValueAtTime(45, t + 0.7);
    const glp = ctx.createBiquadFilter();
    glp.type = "lowpass";
    glp.frequency.value = 300;
    groan.connect(glp).connect(this.env(ctx, t + 0.1, 0.25, 0.08, 0.6)).connect(out);
    groan.start(t + 0.1);
    groan.stop(t + 0.9);
  }

  /** Chantier : quelques coups de marteau sur du bois. */
  hammer(at?: Pos) {
    const v = this.voice(at, 0.35, 0.6);
    if (!v) return;
    const { ctx, out, t } = v;
    const hits = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < hits; i++) {
      const tt = t + i * (0.16 + Math.random() * 0.08);
      const s = this.noise(ctx, tt, 0.03);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.value = 6;
      bp.frequency.value = 1500 + Math.random() * 700;
      s.connect(bp).connect(this.env(ctx, tt, 0.6, 0.001, 0.06)).connect(out);
      const knock = ctx.createOscillator();
      knock.frequency.setValueAtTime(190 + Math.random() * 40, tt);
      knock.frequency.exponentialRampToValueAtTime(90, tt + 0.08);
      knock.connect(this.env(ctx, tt, 0.4, 0.002, 0.1)).connect(out);
      knock.start(tt);
      knock.stop(tt + 0.15);
    }
  }

  /** Fin de chantier : carillon clair qui monte. */
  built(at?: Pos) {
    const v = this.voice(at, 0.16, 0.8);
    if (!v) return;
    const { ctx, out, t } = v;
    [784, 988, 1175, 1568].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = f;
      const tt = t + i * 0.07;
      o.connect(this.env(ctx, tt, 0.5, 0.005, 0.9)).connect(out);
      o.start(tt);
      o.stop(tt + 1);
    });
  }

  /** Effondrement d'un bâtiment : grondement long, chute de gravats, craquements. */
  collapse(at?: Pos) {
    const v = this.voice(at, 1.2, 1.2);
    if (!v) return;
    const { ctx, out, t } = v;
    const rumble = this.noise(ctx, t, 2);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(700, t);
    lp.frequency.exponentialRampToValueAtTime(60, t + 1.9);
    rumble.connect(lp).connect(this.env(ctx, t, 1.4, 0.05, 2.2)).connect(out);
    for (let i = 0; i < 22; i++) {
      const tt = t + 0.1 + Math.random() * 1.6;
      const s = this.noise(ctx, tt, 0.06);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.value = 3;
      bp.frequency.value = 300 + Math.random() * 2200;
      s.connect(bp).connect(this.env(ctx, tt, 0.3 + Math.random() * 0.4, 0.003, 0.09)).connect(out);
    }
  }

  /** Cor de guerre de la garde : une longue note grave qui monte d'un ton. */
  warHorn() {
    const v = this.voice(undefined, 0.2, 1.1);
    if (!v) return;
    const { ctx, out, t } = v;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(300, t);
    lp.frequency.linearRampToValueAtTime(1100, t + 0.4);
    lp.frequency.linearRampToValueAtTime(600, t + 2.2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(1, t + 0.25);
    g.gain.setValueAtTime(1, t + 1.9);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
    lp.connect(g).connect(out);
    for (const det of [-8, 0, 5]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(110, t);
      o.frequency.setValueAtTime(110, t + 1.1);
      o.frequency.linearRampToValueAtTime(147, t + 1.3);
      o.detune.value = det;
      o.connect(lp);
      o.start(t);
      o.stop(t + 2.5);
    }
  }

  // --- Voies d'AEDROMA (voies.ts) ---------------------------------------------------------------

  /** Note douce (harpe, carillon) : triangle ou sinus avec une attaque rapide et une longue tenue. */
  private bell(ctx: AudioContext, out: AudioNode, t: number, f: number, len: number, peak: number, type: OscillatorType = "triangle") {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    const g = this.env(ctx, t, peak, 0.008, len);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + len + 0.05);
  }

  /** Coup d'enclume lointain : bruit aigu filtré et deux partiels métalliques. */
  private anvil(ctx: AudioContext, out: AudioNode, t: number, peak: number) {
    const s = this.noise(ctx, t, 0.08);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass"; bp.frequency.value = 3200; bp.Q.value = 6;
    s.connect(bp).connect(this.env(ctx, t, peak * 0.6, 0.001, 0.08)).connect(out);
    for (const f of [1170, 1840, 2630]) this.bell(ctx, out, t, f * (0.98 + Math.random() * 0.04), 0.7, peak * 0.25, "sine");
  }

  /** Serment prêté : cuivres graves et enclumes (Sceau) ou arpège de harpe et chœur doux (Pacte). */
  oath(voie: "sceau" | "pacte") {
    const v = this.voice(undefined, 0.22, 1.2);
    if (!v) return;
    const { ctx, out, t } = v;
    if (voie === "sceau") {
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(260, t);
      lp.frequency.linearRampToValueAtTime(900, t + 1.2);
      lp.frequency.linearRampToValueAtTime(400, t + 3.6);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.9, t + 0.4);
      g.gain.setValueAtTime(0.9, t + 3);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 3.8);
      lp.connect(g).connect(out);
      // Accord mineur grave (ré, fa, la) en dents de scie désaccordées.
      for (const f of [73.4, 87.3, 110, 146.8]) for (const det of [-7, 6]) {
        const o = ctx.createOscillator();
        o.type = "sawtooth"; o.frequency.value = f; o.detune.value = det;
        o.connect(lp); o.start(t); o.stop(t + 3.9);
      }
      [0.15, 0.9, 1.65, 2.4].forEach((d, i) => this.anvil(ctx, out, t + d, 0.9 - i * 0.12));
    } else {
      // Gamme pentatonique de la (harpe), puis un accord tenu (chœur de sinus).
      const notes = [440, 523.3, 587.3, 659.3, 784, 880, 1046.5, 1174.7];
      notes.forEach((f, i) => this.bell(ctx, out, t + i * 0.11, f, 1.8, 0.35));
      for (const f of [220, 277.2, 329.6, 440]) for (const det of [-6, 5]) {
        const o = ctx.createOscillator();
        o.type = "sine"; o.frequency.value = f; o.detune.value = det;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t + 0.6);
        g.gain.exponentialRampToValueAtTime(0.12, t + 1.6);
        g.gain.setValueAtTime(0.12, t + 3.2);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 4.6);
        o.connect(g).connect(out); o.start(t + 0.6); o.stop(t + 4.7);
      }
    }
  }

  private ambienceTimer = 0;
  /** Ambiance sonore de la Voie, très discrète : forge lointaine (Sceau) ou carillons et oiseaux
   *  (Pacte), une petite phrase toutes les 6 à 14 s. undefined ou "aucune" : arrêt. */
  voieAmbience(voie: "aucune" | "sceau" | "pacte" | undefined) {
    window.clearTimeout(this.ambienceTimer);
    if (!voie || voie === "aucune") return;
    const play = () => {
      const v = this.voice(undefined, 0.07, 1.4);
      if (v) {
        const { ctx, out, t } = v;
        if (voie === "sceau") {
          const n = 2 + Math.floor(Math.random() * 3);
          for (let i = 0; i < n; i++) this.anvil(ctx, out, t + i * 0.42, 0.8);
          // Souffle de forge : bruit grave qui gonfle et retombe.
          const s = this.noise(ctx, t, 1.8);
          const lp = ctx.createBiquadFilter();
          lp.type = "lowpass"; lp.frequency.value = 220;
          s.connect(lp).connect(this.env(ctx, t, 0.6, 0.5, 1.2)).connect(out);
        } else {
          const scale = [880, 987.8, 1108.7, 1318.5, 1480, 1760];
          const n = 3 + Math.floor(Math.random() * 3);
          for (let i = 0; i < n; i++) this.bell(ctx, out, t + i * (0.18 + Math.random() * 0.2), scale[Math.floor(Math.random() * scale.length)], 1.6, 0.4, "sine");
          // Gazouillis : deux glissés aigus très courts.
          for (let i = 0; i < 2; i++) {
            const tt = t + 1.2 + i * 0.16;
            const o = ctx.createOscillator();
            o.type = "sine";
            o.frequency.setValueAtTime(3200, tt);
            o.frequency.exponentialRampToValueAtTime(4600, tt + 0.07);
            o.connect(this.env(ctx, tt, 0.18, 0.005, 0.08)).connect(out);
            o.start(tt); o.stop(tt + 0.12);
          }
        }
      }
      this.ambienceTimer = window.setTimeout(play, 6000 + Math.random() * 8000);
    };
    this.ambienceTimer = window.setTimeout(play, 2500);
  }
}
