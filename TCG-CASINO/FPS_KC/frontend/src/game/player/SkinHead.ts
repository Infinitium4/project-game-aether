import * as THREE from 'three';
import type { RenderStyle } from '../../shared/settings';
import type { Skin } from '../../shared/profile';
import { toonGradient } from '../world/surfaces';

const R = 0.15;
const HALF_PI = Math.PI / 2;
const OUTLINE_SCALE = 1.045;

export interface SkinHead {
  /** tête de rayon 0,15 m centrée à l'origine, visage vers +Z */
  root: THREE.Group;
  dispose(): void;
}

/** Point de la sphère : `phi` autour de Y (π/2 = devant, +Z), `theta` depuis le sommet. */
function onSphere(phi: number, theta: number, radius: number): THREE.Vector3 {
  return new THREE.Vector3(-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta)).multiplyScalar(radius);
}

/**
 * Tête dessinée dans le style du jeu à partir des caractéristiques du skin : sphère à la teinte
 * de peau, cheveux (aucun / courts / longs), barbe, yeux colorés, sourcils, nez et bouche.
 * Réutilisable pour le joueur ou les bots.
 */
export function createSkinHead(skin: Skin, style: RenderStyle): SkinHead {
  const toon = style === 'toon';
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const outline = toon ? new THREE.MeshBasicMaterial({ color: 0x14182a, side: THREE.BackSide }) : null;
  if (outline) materials.push(outline);

  const material = (color: THREE.ColorRepresentation, double = false): THREE.Material => {
    const m = toon
      ? new THREE.MeshToonMaterial({ color, gradientMap: toonGradient(), side: double ? THREE.DoubleSide : THREE.FrontSide })
      : new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, side: double ? THREE.DoubleSide : THREE.FrontSide });
    materials.push(m);
    return m;
  };

  const head = new THREE.Group();
  head.scale.x = skin.width;

  const add = (geometry: THREE.BufferGeometry, mat: THREE.Material, withOutline = false): THREE.Mesh => {
    geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, mat);
    if (withOutline && outline) {
      const hull = new THREE.Mesh(geometry, outline);
      hull.scale.setScalar(OUTLINE_SCALE);
      head.add(hull);
    }
    head.add(mesh);
    return mesh;
  };

  /** Pose une pièce sur la surface, face (+Z) tournée vers l'extérieur. */
  const place = (mesh: THREE.Mesh, phi: number, theta: number, radius: number): THREE.Mesh => {
    mesh.position.copy(onSphere(phi, theta, radius));
    mesh.lookAt(mesh.position.clone().multiplyScalar(2));
    return mesh;
  };

  const sphere = (radius: number, ...rest: [number?, number?, number?, number?, number?, number?]) =>
    new THREE.SphereGeometry(radius, rest[0] ?? 28, rest[1] ?? 16, rest[2], rest[3], rest[4], rest[5]);

  const skinMat = material(skin.tone);
  const hairMat = material(skin.hair, true);
  add(sphere(R, 32, 20), skinMat, true);

  // oreilles
  for (const side of [-1, 1]) {
    const ear = add(sphere(0.03, 12, 8), skinMat);
    ear.scale.set(0.5, 1, 0.8);
    ear.position.set(side * R * 0.98, -0.005, 0);
  }

  // yeux : blanc aplati, iris de la couleur mesurée, pupille
  const white = material(0xffffff);
  const iris = material(skin.eyes);
  const pupil = material(0x14182a);
  const eyeTheta = HALF_PI - 0.06;
  for (const side of [-1, 1]) {
    const phi = HALF_PI + side * 0.34;
    const w = place(add(sphere(0.026, 14, 10), white), phi, eyeTheta, R - 0.007);
    w.scale.set(1, 1.15, 0.35);
    place(add(sphere(0.016, 14, 10), iris), phi, eyeTheta, R - 0.001).scale.set(1, 1, 0.3);
    place(add(sphere(0.0085, 10, 8), pupil), phi, eyeTheta, R + 0.003).scale.set(1, 1, 0.3);
    // sourcil
    const brow = place(add(new THREE.BoxGeometry(0.05, 0.009, 0.012), skin.hairStyle === 'bald' ? material(0x3a2a1e) : hairMat), phi, HALF_PI - 0.3, R + 0.002);
    brow.rotateZ(side * -0.14);
  }

  // nez et bouche
  const noseColor = new THREE.Color(skin.tone).multiplyScalar(0.92);
  place(add(sphere(0.02, 12, 8), material(noseColor)), HALF_PI, HALF_PI + 0.2, R + 0.004).scale.set(1, 1.1, 0.9);
  const mouth = place(add(new THREE.TorusGeometry(0.03, 0.0045, 6, 14, Math.PI), material(0x7a2e3a)), HALF_PI, HALF_PI + 0.46, R + 0.002);
  mouth.rotateZ(Math.PI);

  // cheveux : calotte sur le dessus, nuque, mèches longues sur les côtés
  if (skin.hairStyle !== 'bald') {
    add(sphere(R * 1.055, 28, 14, 0, Math.PI * 2, 0, 1.1), hairMat, true);
    if (skin.hairStyle === 'long') {
      add(sphere(R * 1.05, 28, 16, Math.PI - 0.5, Math.PI + 1, 0, 2.3), hairMat, true);
    } else {
      add(sphere(R * 1.05, 28, 14, Math.PI - 0.15, Math.PI + 0.3, 0, 1.7), hairMat, true);
    }
  }

  if (skin.beard) add(sphere(R * 1.035, 24, 12, HALF_PI - 1.0, 2.0, HALF_PI + 0.8, 1.4), hairMat);

  const root = new THREE.Group();
  root.add(head);
  return {
    root,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

/** Portrait 2D de la tête (data URL), pour les menus. `null` si WebGL est indisponible. */
export function renderAvatar(skin: Skin, style: RenderStyle, size = 96): string | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch {
    return null;
  }
  renderer.setSize(size, size);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 10);
  camera.position.set(0, 0.02, 1.05);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8899bb, 2.2), new THREE.DirectionalLight(0xffffff, 1.6));
  const head = createSkinHead(skin, style);
  scene.add(head.root);
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  head.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  return url;
}
