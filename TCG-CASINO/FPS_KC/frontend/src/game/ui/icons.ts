import * as THREE from 'three';
import type { RenderStyle } from '../../shared/settings';
import { FLAVORS } from '../loot/Loot';
import { createWeaponModel, type WeaponId } from '../weapons/weaponModels';

const W = 192;
const H = 96;

/**
 * Icônes de cases d'inventaire : chaque arme est rendue une fois de profil (canon à droite)
 * dans le même style que le jeu. `null` si WebGL est indisponible.
 */
export function renderWeaponIcons(style: RenderStyle): Record<WeaponId, string> | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch {
    return null;
  }
  renderer.setPixelRatio(1);
  renderer.setSize(W, H);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8899bb, 2.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(2, 3, 2);
  scene.add(sun);

  const out = {} as Record<WeaponId, string>;
  for (const id of ['pistol', 'ak', 'shotgun', 'sniper', 'bazooka', 'grenade', 'knife'] as const) {
    const model = createWeaponModel(id, style);
    scene.add(model.root);
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model.root);
    const c = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const halfW = Math.max(size.z * 0.58, size.y * 1.15);
    const camera = new THREE.OrthographicCamera(-halfW, halfW, halfW / 2, -halfW / 2, 0.1, 10);
    camera.position.set(c.x + 3, c.y, c.z);
    camera.lookAt(c);
    renderer.render(scene, camera);
    out[id] = renderer.domElement.toDataURL('image/png');
    scene.remove(model.root);
    model.dispose();
  }
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
}

/** Icône 2D d'une canette (par nom de parfum) : corps coloré, reflet, couvercles argentés, « KC ». */
export function renderCanIcons(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of FLAVORS) {
    const canvas = document.createElement('canvas');
    canvas.width = 72;
    canvas.height = 144;
    const ctx = canvas.getContext('2d')!;
    const g = ctx.createLinearGradient(14, 0, 58, 0);
    g.addColorStop(0, f.base);
    g.addColorStop(0.35, f.light);
    g.addColorStop(0.6, f.base);
    g.addColorStop(1, f.base);
    ctx.fillStyle = '#d8e0ee';
    ctx.fillRect(16, 6, 40, 132);
    ctx.fillStyle = g;
    ctx.fillRect(14, 14, 44, 116);
    ctx.strokeStyle = '#14182a';
    ctx.lineWidth = 4;
    ctx.strokeRect(14, 14, 44, 116);
    ctx.strokeRect(16, 6, 40, 132);
    ctx.save();
    ctx.translate(36, 72);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'italic 900 40px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('KC', 0, 0);
    ctx.restore();
    out[f.name] = canvas.toDataURL('image/png');
  }
  return out;
}
