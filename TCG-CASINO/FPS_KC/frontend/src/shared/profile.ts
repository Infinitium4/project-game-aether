export type HairStyle = 'bald' | 'short' | 'long';

/**
 * Skin de joueur : uniquement des caractéristiques déduites d'une photo, ramenées à la palette
 * du jeu. La photo elle-même n'est ni conservée ni affichée.
 */
export interface Skin {
  /** teinte de peau, `#rrggbb` */
  tone: string;
  /** couleur de cheveux (et de barbe), `#rrggbb` */
  hair: string;
  /** couleur des yeux, `#rrggbb` */
  eyes: string;
  hairStyle: HairStyle;
  beard: boolean;
  /** largeur relative du visage (1 = standard) */
  width: number;
}

const SKIN_KEY = 'kc-arena.skin.v3';

const HEX = /^#[0-9a-f]{6}$/i;
const STYLES: readonly HairStyle[] = ['bald', 'short', 'long'];

/** Skin conservé uniquement dans ce navigateur. */
export function loadSkin(): Skin | null {
  try {
    const raw = localStorage.getItem(SKIN_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<Skin>;
    if (
      !HEX.test(p.tone ?? '') || !HEX.test(p.hair ?? '') || !HEX.test(p.eyes ?? '') ||
      !STYLES.includes(p.hairStyle as HairStyle) || typeof p.beard !== 'boolean' || !Number.isFinite(p.width)
    ) {
      return null;
    }
    return { tone: p.tone!, hair: p.hair!, eyes: p.eyes!, hairStyle: p.hairStyle!, beard: p.beard, width: Math.min(1.12, Math.max(0.9, p.width!)) };
  } catch {
    return null;
  }
}

export function saveSkin(skin: Skin | null): void {
  try {
    if (skin) localStorage.setItem(SKIN_KEY, JSON.stringify(skin));
    else localStorage.removeItem(SKIN_KEY);
  } catch {
    /* stockage indisponible : le skin reste valable pour la session */
  }
}
