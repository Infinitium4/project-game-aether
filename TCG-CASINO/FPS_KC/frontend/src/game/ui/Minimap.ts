import type { RenderStyle } from '../../shared/settings';
import type { MapDef, Surface } from '../world/mapTypes';

const SIZE = 180;
/** rayon visible autour du joueur (m) */
const RADIUS = 28;
const REDRAW_EVERY = 1 / 30;

const COLORS: Record<RenderStyle, { bg: string; ring: string; arrow: string; target: string; surfaces: Partial<Record<Surface, string>>; fallback: string }> = {
  toon: {
    bg: '#2a3256',
    ring: '#141836',
    arrow: '#ffd23f',
    target: '#ff4d5e',
    surfaces: {
      containerBlue: '#3b86ff', containerRust: '#ff7b45', containerGreen: '#3fcf86', containerGrey: '#a4b2cc',
      wood: '#f0b25e', glass: '#9fe3ff', hedge: '#3fae5a', leaf: '#3fae5a', grass: '#3fae5a',
    },
    fallback: '#efe3c8',
  },
  realistic: {
    bg: '#16181a',
    ring: '#050606',
    arrow: '#d9a441',
    target: '#c8503c',
    surfaces: {
      containerBlue: '#2d4258', containerRust: '#74402e', containerGreen: '#3b5239', containerGrey: '#5d6266',
      wood: '#7d6140', glass: '#587087', hedge: '#2f5a2c', leaf: '#2f5a2c', grass: '#2f5a2c',
    },
    fallback: '#8b8a85',
  },
};

/**
 * Mini-carte vue de dessus, centrée sur le joueur et orientée dans son sens de regard.
 * Dessinée en 2D (canvas) hors React, à 30 Hz. Seuls les blocs à hauteur du joueur sont tracés,
 * ce qui donne la coupe de l'étage où il se trouve.
 */
export class Minimap {
  private readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly palette: (typeof COLORS)[RenderStyle];
  private acc = REDRAW_EVERY;

  constructor(parent: HTMLElement, style: RenderStyle, private readonly map: MapDef) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.className = 'minimap';
    this.canvas.width = this.canvas.height = Math.round(SIZE * dpr);
    this.canvas.style.width = this.canvas.style.height = `${SIZE}px`;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.scale(dpr, dpr);
    this.palette = COLORS[style];
    parent.appendChild(this.canvas);
  }

  /**
   * @param yaw  cap du joueur (0 = regarde vers -Z)
   * @param isTargetActive  état des cibles, dans l'ordre de `map.targets`
   */
  update(dt: number, x: number, y: number, z: number, yaw: number, isTargetActive: (index: number) => boolean): void {
    this.acc += dt;
    if (this.acc < REDRAW_EVERY) return;
    this.acc = 0;

    const { ctx, palette } = this;
    const scale = SIZE / 2 / RADIUS;
    const c = SIZE / 2;
    ctx.save();
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.beginPath();
    ctx.arc(c, c, c - 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, SIZE, SIZE);

    // monde -> écran : le sens de regard pointe vers le haut
    ctx.translate(c, c);
    ctx.rotate(yaw);
    ctx.scale(scale, scale);
    ctx.translate(-x, -z);

    for (const { box, surface } of this.map.blocks) {
      if (box.maxY < y + 0.5 || box.minY > y + 1.5) continue;
      if (box.maxX < x - RADIUS || box.minX > x + RADIUS || box.maxZ < z - RADIUS || box.minZ > z + RADIUS) continue;
      ctx.fillStyle = palette.surfaces[surface] ?? palette.fallback;
      ctx.fillRect(box.minX, box.minZ, box.maxX - box.minX, box.maxZ - box.minZ);
    }

    ctx.fillStyle = palette.target;
    const r = 0.9;
    this.map.targets.forEach(([tx, ty, tz], i) => {
      if (Math.abs(ty - y) > 3 || !isTargetActive(i)) return;
      ctx.beginPath();
      ctx.arc(tx, tz, r, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();

    // joueur : flèche fixe au centre
    ctx.save();
    ctx.translate(c, c);
    ctx.fillStyle = palette.arrow;
    ctx.strokeStyle = palette.ring;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = palette.ring;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(c, c, c - 2, 0, Math.PI * 2);
    ctx.stroke();
  }

  dispose(): void {
    this.canvas.remove();
  }
}
