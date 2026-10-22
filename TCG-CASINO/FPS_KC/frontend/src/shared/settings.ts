export type RenderStyle = 'realistic' | 'toon';
export type BotSkill = 'easy' | 'normal' | 'hard';
export type CameraView = 'third' | 'first';

export interface Settings {
  graphicsQuality: 'auto' | 'performance' | 'quality';
  renderStyle: RenderStyle;
  /** multiplicateur de sensibilité souris */
  sensitivity: number;
  fov: number;
  invertY: boolean;
  /** vue à la troisième personne (défaut) ou à la première personne */
  cameraView: CameraView;
  /** nombre d'adversaires contrôlés par ordinateur (0 = désactivés) */
  bots: number;
  botSkill: BotSkill;
  /** motos, SUV et voitures de course sur la carte */
  vehicles: boolean;
}

export const DEFAULT_SETTINGS: Settings = { graphicsQuality: 'auto', renderStyle: 'toon', sensitivity: 1, fov: 75, invertY: false, cameraView: 'first', bots: 4, botSkill: 'normal', vehicles: true };

const KEY = 'kc-arena.settings.v3';

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const p = JSON.parse(raw) as Partial<Settings>;
    return {
      graphicsQuality: p.graphicsQuality === 'performance' || p.graphicsQuality === 'quality' ? p.graphicsQuality : 'auto',
      renderStyle: p.renderStyle === 'realistic' ? 'realistic' : 'toon',
      sensitivity: clamp(Number(p.sensitivity ?? DEFAULT_SETTINGS.sensitivity), 0.1, 5),
      fov: clamp(Number(p.fov ?? DEFAULT_SETTINGS.fov), 60, 110),
      invertY: Boolean(p.invertY),
      cameraView: p.cameraView === 'third' ? 'third' : 'first',
      bots: Math.round(clamp(Number(p.bots ?? DEFAULT_SETTINGS.bots), 0, 10)),
      botSkill: p.botSkill === 'easy' || p.botSkill === 'hard' ? p.botSkill : 'normal',
      vehicles: p.vehicles !== false,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* stockage indisponible : les réglages restent valables pour la session */
  }
}

function clamp(v: number, min: number, max: number): number {
  return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : min;
}
