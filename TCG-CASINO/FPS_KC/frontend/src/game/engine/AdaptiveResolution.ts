export type GraphicsQuality = 'auto' | 'performance' | 'quality';

/** Bound GPU fill cost even on 4K/high-DPI screens. CSS and HUD stay at native resolution. */
export function pixelRatioLimit(width: number, height: number, dpr: number, quality: GraphicsQuality): number {
  const budget = quality === 'quality' ? 8_000_000 : quality === 'performance' ? 1_300_000 : 2_400_000;
  const cap = quality === 'quality' ? 2 : quality === 'performance' ? 1 : 1.5;
  return Math.min(Number.isFinite(dpr) && dpr > 0 ? dpr : 1, cap, Math.sqrt(budget / Math.max(1, width * height)));
}

/** Slow adjustments with hysteresis avoid oscillating resolution and ignore one-off/tab stalls. */
export class AdaptiveResolution {
  ratio = 1;
  private max = 1;
  private elapsed = 0;
  private frames = 0;
  private slow = 0;
  private fast = 0;
  private cooldown = 1;
  constructor(private readonly quality: GraphicsQuality) {}

  resize(width: number, height: number, dpr: number): number {
    const next = pixelRatioLimit(width, height, dpr, this.quality);
    this.ratio = Math.max(Math.min(0.65, next * 0.65), this.ratio / this.max * next);
    this.max = next;
    this.elapsed = this.frames = this.slow = this.fast = 0;
    this.cooldown = 1;
    return this.ratio;
  }
  sample(dt: number): number | null {
    if (this.quality !== 'auto' || dt < 0.001 || dt > 0.5) return null;
    dt = Math.min(dt, 0.1);
    this.elapsed += dt; this.frames++;
    if (this.elapsed < 1) return null;
    const average = this.elapsed / this.frames;
    this.elapsed = this.frames = 0;
    if (this.cooldown > 0) { this.cooldown--; return null; }
    this.slow = average > 1/45 ? this.slow + 1 : 0;
    this.fast = average < 1/58 ? this.fast + 1 : 0;
    const next = this.slow >= 2 ? Math.max(Math.min(0.65, this.max * 0.65), this.ratio * 0.85)
      : this.fast >= 5 ? Math.min(this.max, this.ratio + 0.1) : this.ratio;
    if (Math.abs(next - this.ratio) < 0.01) return null;
    this.ratio = next; this.cooldown = 2; this.slow = this.fast = 0;
    return next;
  }
}
