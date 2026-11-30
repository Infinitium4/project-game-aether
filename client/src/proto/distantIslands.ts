// Îles lointaines autour de l'île du joueur : décor seulement (pas de clic, pas d'ombres).
// Les modèles déposés dans art/exports/decor/ sont utilisés automatiquement. En attendant,
// on utilise des copies réduites de l'île A et des îlots provisoires construits dans le code.
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateIcoSphere } from "@babylonjs/core/Meshes/Builders/icoSphereBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

/** Disposition : chaque anneau a une distance (m), un nombre d'îles, leur largeur à l'écran (m)
 * et leur hauteur. Les modèles sont agrandis pour atteindre cette largeur (petits îlots : moitié). */
export const DISTANT_ISLANDS = {
  rings: [
    { distance: 380, count: 5, size: [45, 80], height: [-110, -50] },
    { distance: 650, count: 6, size: [70, 130], height: [-100, 10] },
    { distance: 1000, count: 7, size: [110, 200], height: [-70, 110] },
  ],
  /** Largeur (m) en dessous de laquelle un modèle est considéré comme un îlot. */
  isletWidth: 30,
  /** Rotation propre de chaque île (radians/s) et vitesse de flottement. */
  spin: 0.004,
  bob: 0.6,
};

const rand = (a: number, b: number) => a + Math.random() * (b - a);

interface Floating { node: TransformNode; baseY: number; phase: number; spin: number }

/** Petit îlot provisoire : roche en pointe, plateau herbeux, quelques arbres et cristaux. */
function placeholderIsland(scene: Scene, name: string, mats: Record<string, StandardMaterial>) {
  const root = new TransformNode(name, scene);
  const radius = rand(40, 70);
  const rock = CreateCylinder(`${name}-roche`, { diameterTop: radius * 2, diameterBottom: radius * 0.25, height: radius * rand(1.2, 1.8), tessellation: 11, subdivisions: 4 }, scene);
  const pos = rock.getVerticesData(VertexBuffer.PositionKind)!;
  for (let i = 0; i < pos.length; i += 3) {
    if (pos[i + 1] < rock.getBoundingInfo().boundingBox.maximum.y - 0.1) {
      pos[i] *= rand(0.8, 1.15);
      pos[i + 2] *= rand(0.8, 1.15);
      pos[i + 1] += rand(-3, 3);
    }
  }
  rock.setVerticesData(VertexBuffer.PositionKind, pos);
  rock.position.y = -rock.getBoundingInfo().boundingBox.maximum.y;
  rock.material = mats.rock;
  const cap = CreateCylinder(`${name}-herbe`, { diameter: radius * 2.05, height: 2.5, tessellation: 11 }, scene);
  cap.material = mats.grass;
  const parts: Mesh[] = [rock, cap];
  for (let i = 0; i < Math.floor(rand(3, 8)); i++) {
    const a = rand(0, Math.PI * 2), d = rand(0, radius * 0.75);
    const tree = CreateIcoSphere(`${name}-arbre-${i}`, { radius: rand(5, 9), subdivisions: 1 }, scene);
    tree.position.set(Math.cos(a) * d, rand(7, 11), Math.sin(a) * d);
    tree.scaling.y = 0.8;
    tree.material = mats.leaves;
    const trunk = CreateCylinder(`${name}-tronc-${i}`, { diameter: 1.6, height: 8, tessellation: 6 }, scene);
    trunk.position.set(tree.position.x, 4, tree.position.z);
    trunk.material = mats.rock;
    parts.push(tree, trunk);
  }
  for (let i = 0; i < Math.floor(rand(1, 4)); i++) {
    const a = rand(0, Math.PI * 2), d = rand(radius * 0.4, radius * 0.9);
    const h = rand(10, 24);
    const crystal = CreateCylinder(`${name}-cristal-${i}`, { diameterTop: 0, diameterBottom: h * 0.35, height: h, tessellation: 5 }, scene);
    crystal.position.set(Math.cos(a) * d, h / 2, Math.sin(a) * d);
    crystal.rotation.z = rand(-0.25, 0.25);
    crystal.material = mats.crystal;
    parts.push(crystal);
  }
  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, true)!;
  merged.name = `${name}-maillage`;
  merged.convertToFlatShadedMesh();
  merged.isPickable = false;
  merged.parent = root;
  return root;
}

export async function createDistantIslands(scene: Scene, opts: { assetRoot: string; islandA: AssetContainer; homeRadius?: number }) {
  // Une île du joueur plus grande repousse les îles lointaines d'autant.
  const push = Math.max(1, (opts.homeRadius ?? 90) / 90);
  const floating: Floating[] = [];
  const containers: AssetContainer[] = [];
  const mats = {
    rock: Object.assign(new StandardMaterial("ilot-roche", scene), { diffuseColor: Color3.FromHexString("#b59a7a"), specularColor: Color3.Black() }),
    grass: Object.assign(new StandardMaterial("ilot-herbe", scene), { diffuseColor: Color3.FromHexString("#5f9c48"), specularColor: Color3.Black() }),
    leaves: Object.assign(new StandardMaterial("ilot-feuilles", scene), { diffuseColor: Color3.FromHexString("#4f8a45"), specularColor: Color3.Black() }),
    crystal: Object.assign(new StandardMaterial("ilot-cristal", scene), { diffuseColor: Color3.FromHexString("#7fe6ff"), emissiveColor: Color3.FromHexString("#3fb6d6"), specularColor: Color3.Black() }),
  };

  // 1. Îles de décor livrées par le fil artistique (art/exports/decor/*.glb), s'il y en a.
  let decorFiles: string[] = [];
  try {
    const res = await fetch(`${opts.assetRoot}__decor.json`);
    if (res.ok) decorFiles = await res.json();
  } catch { /* pas de liste : îles provisoires */ }
  for (const f of decorFiles) {
    try { containers.push(await LoadAssetContainerAsync(opts.assetRoot + f, scene)); }
    catch (e) { console.warn("Île de décor illisible :", f, e); }
  }

  // 2. Disposition sur des anneaux, avec des angles décalés pour éviter l'effet « couronne ».
  let index = 0;
  for (const ring of DISTANT_ISLANDS.rings) {
    const offset = rand(0, Math.PI * 2);
    for (let i = 0; i < ring.count; i++) {
      const a = offset + (i / ring.count) * Math.PI * 2 + rand(-0.25, 0.25);
      const d = ring.distance * push * rand(0.85, 1.15);
      const name = `ile-lointaine-${++index}`;
      let node: TransformNode;
      if (containers.length > 0) {
        // Mélange les modèles pour qu'un même modèle ne revienne pas côte à côte.
        const c = containers[(index * 2) % containers.length];
        node = new TransformNode(name, scene);
        c.instantiateModelsToScene(n => `${name}-${n}`, false).rootNodes.forEach(r => { r.parent = node; });
      } else if (index % 3 === 0) {
        // Copie réduite de l'île A (instances : le coût d'affichage reste faible).
        node = new TransformNode(name, scene);
        opts.islandA.instantiateModelsToScene(n => `${name}-${n}`, false).rootNodes.forEach(r => { r.parent = node; });
      } else {
        node = placeholderIsland(scene, name, mats);
      }
      node.getChildMeshes(false).forEach((m: AbstractMesh) => { m.isPickable = false; });
      const { min, max } = node.getHierarchyBoundingVectors(true);
      const width = Math.max(max.x - min.x, max.z - min.z, 1);
      const target = rand(ring.size[0], ring.size[1]) * (width < DISTANT_ISLANDS.isletWidth ? 0.5 : 1);
      node.scaling.setAll(target / width);
      node.position.set(Math.cos(a) * d, rand(ring.height[0], ring.height[1]), Math.sin(a) * d);
      node.rotation.y = rand(0, Math.PI * 2);
      floating.push({ node, baseY: node.position.y, phase: rand(0, Math.PI * 2), spin: DISTANT_ISLANDS.spin * rand(-1, 1) });
    }
  }

  let time = 0;
  const obs = scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(scene.getEngine().getDeltaTime() / 1000, 0.1);
    time += dt;
    for (const f of floating) {
      f.node.rotation.y += f.spin * dt;
      f.node.position.y = f.baseY + Math.sin(time * 0.15 + f.phase) * DISTANT_ISLANDS.bob * 4;
    }
  });

  return {
    count: floating.length,
    fromDecorPack: containers.length > 0,
    dispose() {
      scene.onBeforeRenderObservable.remove(obs);
      floating.forEach(f => f.node.dispose(false, true));
      containers.forEach(c => c.dispose());
      Object.values(mats).forEach(m => m.dispose());
    },
  };
}

