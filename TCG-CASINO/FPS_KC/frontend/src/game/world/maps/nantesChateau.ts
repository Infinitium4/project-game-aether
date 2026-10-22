import type { ArenaBlock, MapDef, Surface, TargetSpot } from '../mapTypes';
import { Builder } from './builder';

/**
 * Nantes — le miroir d'eau face au château des ducs de Bretagne, en ambiance de
 * manifestation pacifique (barrières, scène, banderoles, camion sono, stands).
 *
 * Reconstitution STYLISÉE d'après des photos publiques (Wikimedia Commons) : grand bassin
 * peu profond au fond de dalles de granite sombre, fin rebord, brume sur le bord du fond ;
 * pelouse puis courtine crénelée du château, tours à toits d'ardoise, logis en tuffeau ;
 * esplanade de dalles grises, voies du tram, grands platanes, maisons de ville.
 * Les abords (pavés, bornes, jardinières béton, caténaires, immeubles à toits mansardés,
 * Tour Bretagne) reprennent une capture Street View du quartier Feydeau fournie par l'équipe.
 * Les dimensions et la cour intérieure sont adaptées au jeu, pas relevées.
 *
 * Repère : +X est, +Z sud (côté esplanade), le château est au nord (-Z). Y haut.
 */

const X = 50;
const AWNINGS: Surface[] = ['containerRust', 'containerBlue', 'containerGreen'];

/** Pyramide d'ardoise (décor) faite de gradins qui rétrécissent. */
function roof(b: Builder, cx: number, cz: number, size: number, y0: number, steps: number): void {
  for (let k = 0; k < steps; k++) b.prop(cx, y0 + k * 1.6, cz, size * (1 - k * 0.28), 1.6, size * (1 - k * 0.28), 'slate', false);
}

function ground(b: Builder): void {
  b.box(-52, 52, -2, 0, -50, -8, 'concrete');
  b.box(-52, 52, -2, 0, -8, 36, 'cobble');
  b.box(-44, 44, 0, 0.03, -29.5, -22.6, 'grass', false);
  b.box(-44, -25, 0, 0.03, -22.6, -8, 'grass', false);
  b.box(25, 44, 0, 0.03, -22.6, -8, 'grass', false);
  // enceinte : mur du quai à l'est, remparts au nord
  b.box(46, X, 0, 4, -49, 28, 'rampart');
  b.box(-X, X, 0, 8, -49, -46, 'rampart');
  b.box(-X, -42, 0, 8, -49, -29, 'rampart');
  b.box(42, X, 0, 8, -49, -29, 'rampart');
}

/** Immeubles de pierre claire à toits mansardés d'ardoise, cheminées orangées, commerces au rez-de-chaussée. */
function townhouses(b: Builder): void {
  const H = 12;
  b.box(-X, -44, 0, H, -29, 28, 'stone');
  b.box(-X, X, 0, H, 28, 38, 'stone');

  // corniches et bandeaux d'étage
  b.box(-44.4, -44, H - 0.5, H + 0.2, -29, 28, 'stone', false);
  b.box(-X, X, H - 0.5, H + 0.2, 27.6, 28, 'stone', false);
  for (const y of [3.55, 6.55]) {
    b.box(-44.25, -44, y, y + 0.2, -29, 28, 'stone', false);
    b.box(-X, X, y, y + 0.2, 27.75, 28, 'stone', false);
  }

  // fenêtres : trois niveaux au-dessus des commerces
  for (const y of [3.9, 6.9, 9.6]) {
    for (let z = -26; z <= 26; z += 5) b.box(-44, -43.9, y, y + 1.9, z - 0.7, z + 0.7, 'dark', false);
    for (let x = -46; x <= 46; x += 5) b.box(x - 0.7, x + 0.7, y, y + 1.9, 27.9, 28, 'dark', false);
  }

  // toits mansardés : deux niveaux d'ardoise, lucarnes, cheminées
  b.box(-49.4, -44.6, H, H + 1.5, -28.4, 27.4, 'slate', false);
  b.box(-48.4, -45.6, H + 1.5, H + 2.7, -27.4, 26.4, 'slate', false);
  b.box(-49.4, 49.4, H, H + 1.5, 28.6, 37.4, 'slate', false);
  b.box(-48.4, 48.4, H + 1.5, H + 2.7, 29.6, 36.4, 'slate', false);
  for (let x = -45; x <= 45; x += 6) {
    b.box(x - 0.8, x + 0.8, H, H + 1.5, 27.9, 29.2, 'stone', false);
    b.box(x - 0.45, x + 0.45, H + 0.3, H + 1.2, 27.85, 27.9, 'dark', false);
  }
  for (let z = -24; z <= 24; z += 6) {
    b.box(-45.2, -43.9, H, H + 1.5, z - 0.8, z + 0.8, 'stone', false);
    b.box(-43.95, -43.9, H + 0.3, H + 1.2, z - 0.45, z + 0.45, 'dark', false);
  }
  for (let x = -42; x <= 42; x += 12) b.box(x - 0.5, x + 0.5, H + 2.4, H + 5, 32.5, 33.5, 'containerRust', false);
  for (let z = -24; z <= 24; z += 12) b.box(-47.5, -46.5, H + 2.4, H + 5, z - 0.5, z + 0.5, 'containerRust', false);

  // devantures commerçantes avec auvents colorés
  let i = 0;
  const awning = (): Surface => AWNINGS[i++ % AWNINGS.length]!;
  for (let x = -42; x <= 42; x += 6) {
    b.box(x - 2.6, x + 2.6, 0.3, 3, 27.8, 27.9, 'glass', false);
    b.box(x - 2.8, x + 2.8, 3.1, 3.4, 26.4, 27.9, awning(), false);
  }
  for (let z = -24; z <= 24; z += 6) {
    b.box(-43.9, -43.8, 0.3, 3, z - 2.6, z + 2.6, 'glass', false);
    b.box(-43.9, -42.4, 3.1, 3.4, z - 2.8, z + 2.8, awning(), false);
  }
}

/** Mobilier urbain d'après les photos du quartier Feydeau : caténaires, feux, bornes, jardinières béton, fourgon, Tour Bretagne. */
function streetFurniture(b: Builder): void {
  // caténaire : fil au-dessus de la voie, bras sur chaque poteau
  b.box(-52, 52, 6.38, 6.42, -3.52, -3.48, 'dark', false);
  for (let x = -48; x <= 48; x += 12) b.box(x - 0.04, x + 0.04, 6.3, 6.4, -3.5, -0.6, 'dark', false);

  // feux tricolores
  for (const [x, z] of [[-16, -1.2], [20, -1.2], [-3, 1]] as const) {
    b.prop(x, 0, z, 0.12, 3.2, 0.12, 'dark', false);
    b.prop(x, 2.2, z - 0.15, 0.4, 1, 0.3, 'dark', false);
  }

  // bornes noires qui séparent la chaussée du parvis, passage central libre
  for (let x = -40; x <= 40; x += 2.5) {
    if (Math.abs(x) < 4) continue;
    b.prop(x, 0, 3, 0.2, 1, 0.2, 'dark');
  }

  // jardinières en béton (couvertures basses) ornées de graffitis colorés
  const tags: Surface[] = ['containerBlue', 'containerRust', 'containerGreen', 'containerBlue'];
  [[-18, 1.2], [-23, 0.6], [24, 1.2], [30, 0.8]].forEach(([x, z], i) => {
    b.prop(x!, 0, z!, 1.6, 0.6, 0.8, 'concrete');
    b.box(x! - 0.45, x! + 0.45, 0.2, 0.5, z! + 0.4, z! + 0.41, tags[i]!, false);
  });

  // fourgon blanc garé
  b.prop(38, 0, 24, 5, 2.2, 2, 'wallWhite');
  b.box(40.4, 40.5, 1.2, 2, 23.3, 24.7, 'dark', false);

  // Tour Bretagne dans le lointain (décor)
  b.prop(-75, 0, 48, 18, 110, 14, 'facade', false);
}

function chateau(b: Builder): void {
  // courtine avec porte centrale entre deux tours
  b.box(-42, -8, 0, 8, -33, -29.5, 'rampart');
  b.box(8, 42, 0, 8, -33, -29.5, 'rampart');
  b.box(-3, 3, 4.5, 8, -34, -28, 'rampart');
  for (const [x0, x1] of [[-8, -3], [3, 8]] as const) {
    b.box(x0, x1, 0, 12, -34, -28, 'rampart');
    roof(b, (x0 + x1) / 2, -31, 5, 12, 3);
  }
  // grosses tours d'angle
  for (const cx of [-42, 42]) {
    b.box(cx - 4.5, cx + 4.5, 0, 14, -35, -26, 'rampart');
    roof(b, cx, -30.5, 9, 14, 4);
  }
  // créneaux
  for (let p = -36; p <= 36; p += 2.4) {
    if (Math.abs(p) < 9) continue;
    b.box(p, p + 1.2, 8, 9.2, -30.4, -29.5, 'rampart', false);
  }
  // pont d'accès (décor)
  b.box(-3, 3, 0, 0.06, -29.5, -26, 'wood', false);

  // cour : logis en tuffeau blanc, ailes, puits
  b.box(-30, 30, 0, 12, -46, -41, 'stone');
  b.box(-42, -30, 0, 9, -46, -33, 'stone');
  b.box(30, 42, 0, 9, -46, -33, 'stone');
  b.box(-30.4, 30.4, 12, 13.6, -46.4, -40.6, 'slate', false);
  b.box(-29.4, 29.4, 13.6, 15.2, -45.6, -41.4, 'slate', false);
  b.box(-28.4, 28.4, 15.2, 16.8, -44.8, -42.2, 'slate', false);
  for (const x of [-42, 30]) b.box(x - 0.4, x + 12.4, 9, 10.6, -46.4, -32.6, 'slate', false);
  for (let x = -24; x <= 24; x += 8) b.box(x - 0.8, x + 0.8, 12, 13.8, -41.4, -40.8, 'stone', false);
  for (const x of [-20, -6, 12, 24]) b.box(x - 0.5, x + 0.5, 16, 19, -44.5, -43.5, 'rampart', false);
  for (const y of [3, 7]) for (let x = -28; x <= 28; x += 4) b.box(x - 0.7, x + 0.7, y, y + 2, -41, -40.9, 'dark', false);
  b.prop(0, 0, -37, 1.6, 1.1, 1.6, 'rampart');
  b.prop(-14, 0, -36, 1, 1, 1, 'wood');
  b.prop(14.5, 0, -35.5, 1.2, 0.8, 1.2, 'wood');
}

function mirror(b: Builder): void {
  // fin rebord surélevé, fond de granite, brume sur le bord opposé
  b.box(-24.4, 24.4, 0, 0.12, -22.4, -22, 'dark');
  b.box(-24.4, 24.4, 0, 0.12, -6, -5.6, 'dark');
  b.box(-24.4, -24, 0, 0.12, -22, -6, 'dark');
  b.box(24, 24.4, 0, 0.12, -22, -6, 'dark');
  b.box(-24, 24, 0, 0.04, -22, -6, 'basin', false);
  b.box(-24, 24, 0, 0.9, -22.9, -22.2, 'glass', false);
  b.box(-22, 22, 0, 0.6, -23.4, -22.9, 'glass', false);
}

function tram(b: Builder): void {
  for (const z of [-4.2, -2.8]) b.box(-52, 52, 0, 0.04, z - 0.07, z + 0.07, 'dark', false);
  b.box(8, 28, 0.45, 3.3, -4.7, -2.3, 'containerGrey');
  for (const [z0, z1] of [[-4.73, -4.7], [-2.3, -2.27]] as const) {
    b.box(8, 28, 1.0, 1.5, z0, z1, 'containerBlue', false);
    b.box(8.5, 27.5, 1.8, 2.8, z0, z1, 'glass', false);
  }
  for (let x = -48; x <= 48; x += 12) b.prop(x, 0, -0.6, 0.2, 7, 0.2, 'dark', false);
}

/** Barrières de manifestation : éléments de 2,2 m × 1,1 m espacés de 2,4 m. */
function barriers(b: Builder, axis: 'x' | 'z', fixed: number, from: number, to: number): void {
  for (let p = from; p + 2.2 <= to + 1e-6; p += 2.4) {
    if (axis === 'x') b.box(p, p + 2.2, 0, 1.1, fixed - 0.06, fixed + 0.06, 'dark');
    else b.box(fixed - 0.06, fixed + 0.06, 0, 1.1, p, p + 2.2, 'dark');
  }
}

function demonstration(b: Builder): void {
  // cordon avec un passage central, côté esplanade
  barriers(b, 'x', 6, -22, -4);
  barriers(b, 'x', 6, 4, 22);
  barriers(b, 'z', -22, 6, 14);
  barriers(b, 'z', 22, 6, 14);

  // scène (face au nord) avec escalier, enceintes, fond de scène
  b.box(28, 40, 0, 1.2, 10, 16, 'wood');
  b.box(33, 37, 0, 0.8, 9.6, 10, 'wood');
  b.box(33, 37, 0, 0.4, 9.2, 9.6, 'wood');
  b.prop(29, 1.2, 12, 1.2, 2.2, 1.2, 'dark');
  b.prop(39, 1.2, 12, 1.2, 2.2, 1.2, 'dark');
  b.box(28, 40, 1.2, 5.5, 16, 16.1, 'containerBlue', false);
  for (const x of [28, 40]) b.prop(x, 1.2, 16, 0.2, 4.8, 0.2, 'dark', false);

  // camion sono
  b.prop(-14, 0, 16, 2.6, 3.2, 7, 'containerRust');
  b.prop(-14, 0, 20.5, 2.6, 2.4, 2, 'containerGrey');

  // banderoles
  const cloth: Surface[] = ['containerRust', 'containerGreen', 'containerBlue'];
  [[-6, 8], [6, 8], [-30, 0], [30, 0], [-26, -26], [26, -26]].forEach(([x, z], i) => {
    b.prop(x!, 0, z!, 0.12, 5, 0.12, 'dark', false);
    b.box(x! + 0.1, x! + 0.15, 2.6, 4.6, z!, z! + 2.2, cloth[i % 3]!, false);
  });

  // stands de commerçants
  for (const x of [-38, -32]) {
    for (const z of [10, 15, 20]) {
      b.prop(x, 0, z, 2.2, 0.9, 1, 'wood');
      b.box(x - 1.3, x + 1.3, 2.4, 2.5, z - 1.3, z + 1.3, AWNINGS[Math.abs(x + z) % 3]!, false);
      for (const dx of [-1.2, 1.2]) for (const dz of [-1.2, 1.2]) b.prop(x + dx, 0, z + dz, 0.08, 2.4, 0.08, 'dark', false);
    }
  }

  // bancs sur la pelouse, poubelles
  for (const x of [-14, -6, 6, 14]) b.prop(x, 0, -25.5, 1.8, 0.5, 0.5, 'wood');
  for (const [x, z] of [[-20, 8], [20, 8], [-28, -4], [30, -4]] as const) b.prop(x, 0, z, 0.6, 1, 0.6, 'dark');

  // grands platanes
  for (const [x, z] of [[-30, -18], [-30, -6], [-34, 6], [30, -18], [32, -8], [34, 6], [-38, -24], [38, -24]] as const) {
    b.prop(x, 0, z, 0.7, 5, 0.7, 'wood');
    b.prop(x, 4.5, z, 7, 5, 7, 'leaf', false);
  }
}

function build(): ArenaBlock[] {
  const b = new Builder();
  ground(b);
  townhouses(b);
  chateau(b);
  mirror(b);
  tram(b);
  demonstration(b);
  streetFurniture(b);
  return b.blocks;
}

const TARGETS: TargetSpot[] = [
  [0, 0, -26], [-16, 0, -26], [16, 0, -26], [0, 0, -14], [-14, 0, -10], [14, 0, -18],
  [-30, 0, -12], [30, 0, -12], [-10, 0, 2], [10, 0, 2], [0, 0, 12], [-24, 0, 12], [24, 0, 12],
  [0, 0, -31.5], [-10, 0, -37.5], [10, 0, -37.5], [34, 1.2, 13],
];

export const NANTES_CHATEAU: MapDef = {
  id: 'nantes-chateau',
  name: 'Nantes — château et miroir d\'eau',
  description: 'Manifestation devant le château des ducs de Bretagne : miroir d\'eau, remparts, tram, scène et barrières.',
  halfX: X,
  halfZ: 43,
  spawn: { x: 0, y: 0.01, z: 22 },
  blocks: build(),
  targets: TARGETS,
};
