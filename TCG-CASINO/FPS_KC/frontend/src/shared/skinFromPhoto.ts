import type { HairStyle, Skin } from './profile';

const SAMPLE_SIZE = 192;
/** marge autour du visage détecté (1 = boîte serrée) : le visage occupe le tiers central x 2 */
const FACE_MARGIN = 1.5;

type Source = HTMLVideoElement | HTMLImageElement;
type Rgb = readonly [number, number, number];
type Pt = readonly [number, number];

/** Palettes du jeu : toute couleur mesurée est ramenée à la plus proche. */
const SKIN_TONES = ['#ffdcc0', '#f5c9a0', '#e8b088', '#c98f62', '#9c6a43', '#6b4527'];
const HAIR_COLORS = ['#1d1a1a', '#3a2a1e', '#6b4527', '#8a3f24', '#d9b34a', '#9a9a9a', '#eeeeee'];
const EYE_COLORS = { brown: '#6b4527', blue: '#3b86ff', green: '#3fae5a', gray: '#8a9bbd' };
const DEFAULT_HAIR = '#3a2a1e';

interface FaceDetectorLike {
  detect(image: Source): Promise<
    { boundingBox: { x: number; y: number; width: number; height: number }; landmarks?: { type: string; locations: { x: number; y: number }[] }[] }[]
  >;
}

interface Detected {
  x: number;
  y: number;
  side: number;
  /** largeur / hauteur de la boîte du visage, 1 si inconnue */
  ratio: number;
  /** yeux en coordonnées relatives au carré d'analyse */
  eyes: [Pt, Pt] | null;
}

function sourceSize(src: Source): [number, number] {
  return src instanceof HTMLVideoElement ? [src.videoWidth, src.videoHeight] : [src.naturalWidth, src.naturalHeight];
}

/** Détecteur de visage du navigateur s'il existe (Chrome/Edge), sinon `null`. */
async function detectFace(src: Source): Promise<Detected | null> {
  const Ctor = (window as unknown as { FaceDetector?: new (o?: { fastMode: boolean }) => FaceDetectorLike }).FaceDetector;
  if (!Ctor) return null;
  try {
    const [face] = await new Ctor({ fastMode: false }).detect(src);
    if (!face) return null;
    const { x, y, width, height } = face.boundingBox;
    const side = Math.max(width, height) * FACE_MARGIN;
    const ox = x + width / 2 - side / 2;
    const oy = y + height / 2 - side / 2;
    const pts = (face.landmarks ?? []).filter((l) => l.type === 'eye').flatMap((l) => l.locations.slice(0, 1));
    const eyes: [Pt, Pt] | null =
      pts.length >= 2
        ? ([[(pts[0]!.x - ox) / side, (pts[0]!.y - oy) / side], [(pts[1]!.x - ox) / side, (pts[1]!.y - oy) / side]] as [Pt, Pt])
        : null;
    return { x: ox, y: oy, side, ratio: width / height, eyes };
  } catch {
    return null;
  }
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
}

/** Couleur médiane d'un rectangle (coordonnées relatives 0..1) de l'image. */
function sample(img: ImageData, x0: number, y0: number, x1: number, y1: number): Rgb {
  const ch: [number[], number[], number[]] = [[], [], []];
  const w = img.width;
  const ya = Math.max(0, Math.floor(y0 * img.height));
  const yb = Math.min(img.height, Math.ceil(y1 * img.height));
  const xa = Math.max(0, Math.floor(x0 * w));
  const xb = Math.min(w, Math.ceil(x1 * w));
  for (let y = ya; y < yb; y++) {
    for (let x = xa; x < xb; x++) {
      const i = (y * w + x) * 4;
      ch[0].push(img.data[i]!);
      ch[1].push(img.data[i + 1]!);
      ch[2].push(img.data[i + 2]!);
    }
  }
  return [median(ch[0]), median(ch[1]), median(ch[2])];
}

const hexToRgb = (h: string): Rgb => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

const dist = (a: Rgb, b: Rgb): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const luma = (c: Rgb): number => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;

function nearest(color: Rgb, palette: readonly string[]): string {
  let best = palette[0]!;
  let bestD = Infinity;
  for (const p of palette) {
    const d = dist(color, hexToRgb(p));
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/** Couleur d'iris : teinte dominante d'un petit carré autour de l'œil. */
function eyeColor(img: ImageData, eyes: [Pt, Pt] | null): string {
  const centers: Pt[] = eyes ?? [[0.36, 0.43], [0.64, 0.43]];
  const [r, g, b] = [0, 1, 2].map((c) =>
    median(centers.map(([x, y]) => sample(img, x - 0.015, y - 0.015, x + 0.015, y + 0.015)[c]!)),
  ) as [number, number, number];
  const sat = Math.max(r, g, b) - Math.min(r, g, b);
  if (sat < 28) return luma([r, g, b]) > 0.45 ? EYE_COLORS.gray : EYE_COLORS.brown;
  if (b > r + 12 && b >= g - 6) return EYE_COLORS.blue;
  if (g > r + 8 && g > b) return EYE_COLORS.green;
  return EYE_COLORS.brown;
}

/**
 * Déduit un skin d'une photo, sans intervention : teinte de peau (joues), cheveux (couleur,
 * longueur), barbe, yeux, largeur du visage. Chaque mesure est ramenée à la palette du jeu ;
 * l'image n'est pas conservée.
 */
export async function skinFromPhoto(src: Source): Promise<Skin> {
  const [w, h] = sourceSize(src);
  const centered = Math.min(w, h) * 0.8;
  const found = await detectFace(src);
  const area = found ?? { x: (w - centered) / 2, y: (h - centered) / 2 - h * 0.03, side: centered, ratio: 1, eyes: null };

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SAMPLE_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, area.x, area.y, area.side, area.side, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
  const img = ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);

  const skinRgb = sample(img, 0.4, 0.52, 0.6, 0.68);
  const tone = nearest(skinRgb, SKIN_TONES);

  const background = sample(img, 0.0, 0.0, 0.12, 0.3);
  const top = sample(img, 0.35, 0.09, 0.65, 0.17);
  const side = [sample(img, 0.07, 0.38, 0.15, 0.6), sample(img, 0.85, 0.38, 0.93, 0.6)];
  const chin = sample(img, 0.4, 0.74, 0.6, 0.8);

  const nearSkin = dist(top, skinRgb) < 45;
  const nearBackground = dist(top, background) < 30;
  const hairStyle: HairStyle = nearSkin ? 'bald' : 'short';
  // couleur : fond identique au haut du cadre = mesure peu fiable, on garde le brun par défaut
  const hair = nearSkin || nearBackground ? DEFAULT_HAIR : nearest(top, HAIR_COLORS);
  const hairRgb = hexToRgb(hair);

  const longHair =
    hairStyle !== 'bald' && side.every((s) => dist(s, skinRgb) > 50 && dist(s, background) > 40 && dist(s, hairRgb) < 80);
  const beard = luma(chin) < luma(skinRgb) - 0.2 && dist(chin, skinRgb) > 50;

  return {
    tone,
    hair,
    eyes: eyeColor(img, area.eyes),
    hairStyle: longHair ? 'long' : hairStyle,
    beard,
    width: Math.min(1.1, Math.max(0.92, area.ratio / 0.8)),
  };
}
