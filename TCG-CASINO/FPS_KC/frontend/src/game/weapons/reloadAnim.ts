import * as THREE from 'three';
import type { WeaponId } from './weaponModels';

const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

interface ReloadSpec {
  /** `mag` : la main gauche retire puis remet un chargeur ; `shells` : elle glisse des cartouches une à une */
  kind: 'mag' | 'shells';
  /** direction de sortie du chargeur (repère de l'arme) et course d'extraction */
  axis: THREE.Vector3;
  pull: number;
  /** position de repos de la main gauche et position de prise (décalages par rapport à sa pose d'origine) */
  rest: THREE.Vector3;
  grab: THREE.Vector3;
  /** la main/le chargeur ne sont visibles qu'à certains moments */
  handOnlyWhileReloading: boolean;
  magVisibleAtRest: boolean;
}

const SPECS: Record<WeaponId, ReloadSpec> = {
  pistol: {
    kind: 'mag', axis: v(0, -0.98, 0.2), pull: 0.1,
    rest: v(-0.14, -0.22, 0.1), grab: v(0, 0, 0),
    handOnlyWhileReloading: true, magVisibleAtRest: true,
  },
  ak: {
    kind: 'mag', axis: v(0, -1, -0.15).normalize(), pull: 0.16,
    rest: v(0, 0, 0), grab: v(0, -0.272, 0.16),
    handOnlyWhileReloading: false, magVisibleAtRest: true,
  },
  shotgun: {
    kind: 'shells', axis: v(0, -1, 0), pull: 0.1,
    rest: v(0, 0, 0), grab: v(0, -0.043, 0.28),
    handOnlyWhileReloading: false, magVisibleAtRest: false,
  },
  sniper: {
    kind: 'mag', axis: v(0, -1, 0), pull: 0.12,
    rest: v(0, 0, 0), grab: v(0, -0.1, 0.32),
    handOnlyWhileReloading: false, magVisibleAtRest: true,
  },
  // la main gauche tire la roquette vers l'avant puis la remet au fond du tube
  bazooka: {
    kind: 'mag', axis: v(0, 0.15, -1).normalize(), pull: 0.25,
    rest: v(0, 0, 0), grab: v(0, 0.08, -0.5),
    handOnlyWhileReloading: false, magVisibleAtRest: true,
  },
  grenade: {
    kind: 'shells', axis: v(0, -1, 0), pull: 0.1,
    rest: v(0, 0, 0), grab: v(0, -0.05, 0.2),
    handOnlyWhileReloading: false, magVisibleAtRest: false,
  },
  // jamais rechargé : entrée requise par le type, sans main ni chargeur
  knife: {
    kind: 'mag', axis: v(0, -1, 0), pull: 0,
    rest: v(0, 0, 0), grab: v(0, 0, 0),
    handOnlyWhileReloading: false, magVisibleAtRest: true,
  },
};

/** Poche de rangement : où la main part jeter l'ancien chargeur / chercher le neuf. */
const POCKET = v(-0.1, -0.2, 0.08);
const SHELLS = 3;

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Anime la main gauche et le chargeur selon la progression `p` (0..1) du rechargement ; `p < 0` = repos. */
export interface ReloadRig {
  update(p: number): void;
}

export function createReloadRig(id: WeaponId, magazine: THREE.Object3D | null, hand: THREE.Object3D | null): ReloadRig {
  const spec = SPECS[id];
  const base = hand ? hand.position.clone() : new THREE.Vector3();
  const offset = new THREE.Vector3();
  const tmp = new THREE.Vector3();

  /** Instants clés : prise, extraction, poche, retour, insertion, repos. */
  const T = { grab: 0.14, out: 0.27, pocket: 0.4, back: 0.53, insert: 0.7, rest: 0.86 };
  /** Trajectoire de la main, relative à `base` : continue (sans arrêt à chaque étape), sans temps mort à la poche. */
  const keys: [number, THREE.Vector3][] = (() => {
    const out = spec.grab.clone().addScaledVector(spec.axis, spec.pull);
    return [
      [0, spec.rest],
      [T.grab, spec.grab],
      [T.out, out],
      [T.pocket, out.clone().add(POCKET)],
      [T.back, out],
      [T.insert, spec.grab],
      [T.rest, spec.rest],
      [1, spec.rest],
    ];
  })();
  const m0 = new THREE.Vector3();
  const m1 = new THREE.Vector3();

  /** Interpolation d'Hermite : passe par chaque clé avec une vitesse continue. */
  function sample(p: number, outVec: THREE.Vector3): THREE.Vector3 {
    let i = 0;
    while (i < keys.length - 2 && p > keys[i + 1]![0]) i++;
    const [t0, a] = keys[i]!;
    const [t1, b] = keys[i + 1]!;
    const [tp, ap] = keys[Math.max(0, i - 1)]!;
    const [tn, bn] = keys[Math.min(keys.length - 1, i + 2)]!;
    const h = t1 - t0;
    const u = Math.min(1, Math.max(0, (p - t0) / h));
    m0.subVectors(b, ap).divideScalar(Math.max(1e-6, t1 - tp));
    m1.subVectors(bn, a).divideScalar(Math.max(1e-6, tn - t0));
    const u2 = u * u;
    const u3 = u2 * u;
    return outVec
      .copy(a).multiplyScalar(2 * u3 - 3 * u2 + 1)
      .addScaledVector(m0, (u3 - 2 * u2 + u) * h)
      .addScaledVector(b, -2 * u3 + 3 * u2)
      .addScaledVector(m1, (u3 - u2) * h);
  }

  function rest(): void {
    if (hand) {
      hand.position.copy(base).add(spec.handOnlyWhileReloading ? spec.rest : tmp.set(0, 0, 0));
      hand.visible = !spec.handOnlyWhileReloading;
    }
    if (magazine) {
      magazine.position.set(0, 0, 0);
      magazine.visible = spec.magVisibleAtRest;
    }
  }

  return {
    update(p: number): void {
      if (p < 0 || p >= 1) return rest();

      if (spec.kind === 'mag') {
        sample(p, offset);
        if (hand) {
          hand.position.copy(base).add(spec.handOnlyWhileReloading ? offset : tmp.copy(offset).sub(spec.rest));
          hand.visible = true;
        }
        if (magazine) {
          // le chargeur suit la main quand elle le tient, il est caché pendant qu'elle va à la poche
          const inPocket = p >= T.pocket - 0.03 && p < T.pocket + 0.03;
          const held = (p >= T.grab && p < T.pocket - 0.03) || (p >= T.pocket + 0.03 && p < T.insert);
          if (held) magazine.position.copy(offset).sub(spec.grab);
          else magazine.position.set(0, 0, 0);
          magazine.visible = !inPocket;
        }
        return;
      }

      // cartouches : approche / retour de la main, une cartouche portée à chaque aller-retour
      const lead = 0.09;
      if (hand) hand.visible = true;
      if (p < lead || p > 1 - lead) {
        const t = smooth(p < lead ? p / lead : (1 - p) / lead);
        offset.lerpVectors(spec.rest, spec.grab, t);
        if (magazine) magazine.visible = false;
      } else {
        const s = ((p - lead) / (1 - 2 * lead)) * SHELLS;
        const f = s - Math.floor(s);
        offset.copy(spec.grab).addScaledVector(spec.axis, Math.sin(f * Math.PI) * 0.12);
        if (magazine) {
          const carrying = f >= 0.5;
          magazine.visible = carrying;
          if (carrying) magazine.position.copy(offset).sub(spec.grab);
        }
      }
      if (hand) hand.position.copy(base).add(offset);
    },
  };
}
