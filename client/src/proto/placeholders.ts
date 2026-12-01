// Modèles provisoires construits dans le code, utilisés tant que les GLB d'art ne sont pas livrés.
// Convention commune avec les GLB : 1 unité = 1 m, pivot au sol, l'avant vers +Z (Babylon).
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

const materials = new WeakMap<Scene, Record<string, StandardMaterial>>();
function mats(scene: Scene) {
  let m = materials.get(scene);
  if (!m) {
    const make = (name: string, hex: string, emissive?: string) => {
      const mat = new StandardMaterial(`provisoire-${name}`, scene);
      mat.diffuseColor = Color3.FromHexString(hex);
      mat.specularColor = Color3.Black();
      if (emissive) mat.emissiveColor = Color3.FromHexString(emissive);
      return mat;
    };
    m = {
      stone: make("pierre", "#d8cdb4"),
      wood: make("bois", "#8a5a3b"),
      roof: make("toit", "#2f8f8a"),
      ivory: make("ivoire", "#f1ead8"),
      gold: make("or", "#d6a845", "#3a2a08"),
      sail: make("voile", "#3fae8c"),
      light: make("lanterne", "#ffe9a8", "#ffcf6a"),
    };
    materials.set(scene, m);
  }
  return m;
}

function finish(parts: Mesh[], name: string, parent: TransformNode) {
  // Fusion par matériau : peu d'appels de dessin.
  const byMat = new Map<StandardMaterial, Mesh[]>();
  parts.forEach(p => {
    const k = p.material as StandardMaterial;
    byMat.set(k, [...(byMat.get(k) ?? []), p]);
  });
  let i = 0;
  byMat.forEach(list => {
    const merged = Mesh.MergeMeshes(list, true)!;
    merged.name = `${name}-${i++}`;
    merged.parent = parent;
    merged.isPickable = false;
  });
}

/** Port aérien provisoire : socle, maison du port et deux tours d'amarrage (DOCK_01, DOCK_02). */
export function createPlaceholderPort(scene: Scene, name: string) {
  const m = mats(scene);
  const root = new TransformNode(name, scene);
  const parts: Mesh[] = [];
  const add = (mesh: Mesh, mat: StandardMaterial, x = 0, y = 0, z = 0) => {
    mesh.material = mat;
    mesh.position.set(x, y, z);
    parts.push(mesh);
    return mesh;
  };
  add(CreateCylinder(`${name}-socle`, { diameter: 15, height: 1.2, tessellation: 8 }, scene), m.stone, 0, 0.6, 0);
  add(CreateBox(`${name}-maison`, { width: 5, height: 4, depth: 4.5 }, scene), m.ivory, 0, 3.2, -2.2);
  add(CreateCylinder(`${name}-toit`, { diameterTop: 0, diameterBottom: 7, height: 3.5, tessellation: 4 }, scene), m.roof, 0, 6.9, -2.2).rotation.y = Math.PI / 4;
  for (const side of [-1, 1]) {
    const x = side * 5.5;
    add(CreateCylinder(`${name}-tour-${side}`, { diameterTop: 0.8, diameterBottom: 1.6, height: 20, tessellation: 6 }, scene), m.wood, x, 10.6, 3);
    add(CreateCylinder(`${name}-plateforme-${side}`, { diameter: 3.4, height: 0.5, tessellation: 8 }, scene), m.gold, x, 20.6, 3);
    add(CreateSphere(`${name}-lanterne-${side}`, { diameter: 0.9, segments: 6 }, scene), m.light, x, 21.4, 3);
    // Passerelle vers le bateau amarré.
    add(CreateBox(`${name}-passerelle-${side}`, { width: 1.2, height: 0.2, depth: 4 }, scene), m.wood, x, 20.5, 5.5);
    const dock = new TransformNode(`DOCK_0${side < 0 ? 1 : 2}`, scene);
    dock.parent = root;
    dock.position.set(x, 20.2, 13); // le bateau flotte ici, l'avant tourné vers la tour
  }
  finish(parts, `${name}-maillage`, root);
  return root;
}

/** Bateau volant provisoire : coque en bois, ballon ivoire, ailerons dorés. Avant vers +Z. */
export function createPlaceholderShip(scene: Scene, name: string) {
  const m = mats(scene);
  const root = new TransformNode(name, scene);
  const parts: Mesh[] = [];
  const add = (mesh: Mesh, mat: StandardMaterial) => { mesh.material = mat; parts.push(mesh); return mesh; };
  const hull = add(CreateSphere(`${name}-coque`, { diameter: 1, segments: 8, slice: 0.5, sideOrientation: Mesh.DOUBLESIDE }, scene), m.wood);
  hull.scaling.set(5, 3.2, 17);
  hull.rotation.x = Math.PI; // demi-sphère tournée vers le bas : coque
  const deck = add(CreateBox(`${name}-pont`, { width: 4.4, height: 0.4, depth: 14 }, scene), m.wood);
  deck.position.y = 0.1;
  const cabin = add(CreateBox(`${name}-cabine`, { width: 3, height: 2, depth: 4 }, scene), m.ivory);
  cabin.position.set(0, 1.2, -4);
  const balloon = add(CreateSphere(`${name}-ballon`, { diameter: 1, segments: 10 }, scene), m.ivory);
  balloon.scaling.set(7, 6, 19);
  balloon.position.y = 8.5;
  const band = add(CreateCylinder(`${name}-bande`, { diameter: 1, height: 1, tessellation: 12 }, scene), m.sail);
  band.scaling.set(7.1, 2.2, 6.1);
  band.rotation.x = Math.PI / 2;
  band.position.y = 8.5;
  for (const [x, z] of [[-1.8, 5], [1.8, 5], [-1.8, -5], [1.8, -5]]) {
    const rope = add(CreateCylinder(`${name}-corde`, { diameter: 0.12, height: 6, tessellation: 4 }, scene), m.wood);
    rope.position.set(x, 3.3, z);
  }
  for (const side of [-1, 1]) {
    const fin = add(CreateBox(`${name}-aileron`, { width: 0.2, height: 3, depth: 3 }, scene), m.gold);
    fin.position.set(side * 3.2, 8.5, -8.5);
    fin.rotation.z = side * 0.5;
  }
  const rudder = add(CreateBox(`${name}-gouvernail`, { width: 0.2, height: 3.4, depth: 3 }, scene), m.gold);
  rudder.position.set(0, 12, -8.5);
  const lamp = add(CreateSphere(`${name}-fanal`, { diameter: 0.7, segments: 6 }, scene), m.light);
  lamp.position.set(0, 1, 7.6);
  finish(parts, `${name}-maillage`, root);
  return root;
}
