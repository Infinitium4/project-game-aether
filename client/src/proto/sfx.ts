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
}
