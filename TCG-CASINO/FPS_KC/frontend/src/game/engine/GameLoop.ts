export interface LoopCallbacks {
  /** View input runs at display refresh rate without changing authoritative simulation cadence. */
  beforeFrame?(): void;
  /** Simulation à pas fixe, indépendante du framerate. */
  update(dt: number): void;
  /** Rendu ; `alpha` ∈ [0,1] = progression entre deux pas de simulation. */
  render(alpha: number, frameDt: number): void;
}

export const FIXED_STEP = 1 / 60;
const MAX_FRAME = 0.25;
const MAX_STEPS = 5;

/** Boucle rAF avec accumulateur : delta time borné, pas de spirale de la mort. */
export class GameLoop {
  private raf = 0;
  private last = 0;
  private acc = 0;
  private running = false;

  constructor(private readonly cb: LoopCallbacks) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    document.addEventListener('visibilitychange', this.visibilityChanged);
    this.last = performance.now();
    if (!document.hidden) this.raf = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    document.removeEventListener('visibilitychange', this.visibilityChanged);
  }

  private visibilityChanged = (): void => {
    if (!this.running) return;
    cancelAnimationFrame(this.raf); this.raf = 0;
    this.last = performance.now(); this.acc = 0;
    if (!document.hidden) this.raf = requestAnimationFrame(this.tick);
  };

  private tick = (now: number): void => {
    if (!this.running) return;
    this.raf = 0;
    const frameDt = Math.min((now - this.last) / 1000, MAX_FRAME);
    this.last = now;
    this.cb.beforeFrame?.();
    this.acc += frameDt;
    let steps = 0;
    while (this.acc >= FIXED_STEP && steps < MAX_STEPS) {
      this.cb.update(FIXED_STEP);
      this.acc -= FIXED_STEP;
      steps++;
    }
    if (steps === MAX_STEPS) this.acc = 0;
    this.cb.render(this.acc / FIXED_STEP, frameDt);
    if (this.running && !document.hidden) this.raf = requestAnimationFrame(this.tick);
  };
}
