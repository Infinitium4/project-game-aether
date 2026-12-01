/// <reference types="vite/client" />
// Scène du prototype de construction : île A, caméra plongeante, emplacements BUILD_xx,
// fantôme qui suit le curseur et placement d'un bâtiment par emplacement.
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import "@babylonjs/loaders/glTF";
import "./shaders";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { Engine } from "@babylonjs/core/Engines/engine";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Plane } from "@babylonjs/core/Maths/math.plane";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateLineSystem } from "@babylonjs/core/Meshes/Builders/linesBuilder";
import "@babylonjs/core/Culling/Octrees/octreeSceneComponent";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { PointerEventTypes } from "@babylonjs/core/Events/pointerEvents";
import { KeyboardEventTypes } from "@babylonjs/core/Events/keyboardEvents";
import { Ray } from "@babylonjs/core/Culling/ray";
import { Scene } from "@babylonjs/core/scene";
import { ASSET_ROOT, BUILD_SECONDS, BUILDINGS, GRID_BORDER, GRID_CELL, islandFileFromUrl, modelUrl, SHIPS_BY_DOCK, VILLAGER_FILE, VILLAGERS, type BuildingType } from "./catalog";
import { VillagerCrowd, type Circle, type Step } from "./villagers";
import { createBackdrop } from "./backdrop";
import { createDistantIslands } from "./distantIslands";
import { AirshipFleet } from "./airships";
import { VillageLife } from "./life";
import { createPlaceholderPort } from "./placeholders";
import { DefenseSystem } from "./defenses";
import { createIslandWater, type IslandWater } from "./water";
import { TroopSystem, type TroopSnapshot } from "./troops";
import type { TroopId } from "./catalog";
import { cellKey, erode, footprintAt, Placement, snapToGrid, type Footprint, type Grid, type Slot } from "./placement";

/** Pose envisagée sous le curseur. */
interface Candidate {
  pos: Vector3;
  angle: number;
  fp: Footprint;
  slotId?: string;
  ok: boolean;
  reason?: string;
}

export interface ProtoCallbacks {
  onStatus: (text: string) => void;
  onPlacedCount: (count: number, total: number) => void;
  onReady: () => void;
  onSelectionChange: (id: string | undefined) => void;
  onVillagers: (count: number) => void;
  /** HUD : raison de refuser une pose (ressources, bâtisseurs), ou undefined si c'est permis. */
  canBuild?: (typeId: string) => string | undefined;
  /** HUD : chantier lancé par le joueur (le coût est payé à ce moment-là), avec sa pose pour la
   * sauvegarde. Pas appelé pour les bâtiments rechargés avec restore(). */
  onBuildStarted?: (key: string, typeId: string) => void;
  onRestoreStarted?: (key: string, typeId: string) => void;
  onBuildRequest?: (typeId: string, pose: BuildingPose) => Promise<{ id: string; remainingMs: number } | undefined>;
  /** HUD : bâtiment terminé, avec le point au-dessus du toit où accrocher une bulle. */
  onBuildFinished?: (key: string, typeId: string, top: { x: number; y: number; z: number }) => void;
  /** Armée : casernes, troupes, file d'entraînement (troops.ts). */
  onTroops?: (s: TroopSnapshot) => void;
  /** Clic sur une caserne terminée : ouvrir son menu d'entraînement. */
  onOpenBarracks?: () => void;
}

/** Pose d'un bâtiment, telle que sauvegardée sur le serveur. */
export interface BuildingPose {
  x: number;
  y: number;
  z: number;
  /** Rotation autour de Y (radians) du modèle. */
  angle: number;
  footprint: Footprint;
  /** Emplacement d'ancrage (BUILD_PORT pour le port), absent sur la grille. */
  slotId?: string;
}

/** Bâtiment sauvegardé à reconstruire au chargement. */
export interface RestoredBuilding extends BuildingPose {
  id: string;
  buildingId: string;
  /** Temps de chantier restant (ms), 0 si le bâtiment est terminé. */
  remainingMs: number;
}

export interface ProtoController {
  select: (id: string | undefined) => void;
  /** Reconstruit des bâtiments sauvegardés ; renvoie le nombre de bâtiments reposés. */
  restore: (buildings: readonly RestoredBuilding[]) => number;
  clearIsland: () => void;
  /** Raison de refuser la formation d'une troupe (hors coût), ou undefined. */
  troopRefusal: (id: TroopId) => string | undefined;
  /** Lance la formation (le coût est payé par le HUD avant). */
  train: (id: TroopId) => void;
  /** Retire la dernière formation en attente de ce type ; vrai si une a été retirée. */
  cancelTraining: (id: TroopId) => boolean;
  /** Position à l'écran (pixels CSS) d'un point du monde ; visible = devant la caméra. */
  project: (x: number, y: number, z: number) => { x: number; y: number; visible: boolean };
  dispose: () => void;
}

const COLORS = {
  free: Color3.FromHexString("#7fe6ff"),
  target: Color3.FromHexString("#ffd75e"),
  valid: Color3.FromHexString("#6dff8a"),
  invalid: Color3.FromHexString("#ff5a4f"),
  tooSmall: Color3.FromHexString("#8a96a0"),
};

function flatMaterial(name: string, scene: Scene, color: Color3, alpha: number) {
  const m = new StandardMaterial(name, scene);
  m.disableLighting = true;
  m.emissiveColor = color;
  m.alpha = alpha;
  m.backFaceCulling = false;
  m.zOffset = -4; // passe devant le sol sans recouvrir les villageois
  return m;
}

/** Anneau posé à plat (contour + disque translucide) pour montrer un emplacement ou une emprise. */
function createRing(name: string, scene: Scene, radius: number) {
  const root = new TransformNode(name, scene);
  const ring = CreateTorus(`${name}-contour`, { diameter: radius * 2, thickness: 0.35, tessellation: 48 }, scene);
  const disc = CreateDisc(`${name}-disque`, { radius, tessellation: 48 }, scene);
  disc.rotation.x = Math.PI / 2;
  const ringMat = flatMaterial(`${name}-mat-contour`, scene, COLORS.free, 0.9);
  const discMat = flatMaterial(`${name}-mat-disque`, scene, COLORS.free, 0.18);
  ring.material = ringMat;
  disc.material = discMat;
  for (const m of [ring, disc]) {
    m.parent = root;
    m.isPickable = false;
  }
  return {
    root,
    setColor(color: Color3, discAlpha = 0.18) {
      ringMat.emissiveColor = color;
      discMat.emissiveColor = color;
      discMat.alpha = discAlpha;
    },
    setRadius(r: number) {
      root.scaling.set(r / radius, 1, r / radius);
    },
  };
}

type Ring = ReturnType<typeof createRing>;

/** Sol où les villageois marchent : la roche de l'île (nom « island_stone »), sinon tout sauf
 * l'eau, la végétation et les cristaux. */
function groundForVillagers(meshes: AbstractMesh[]) {
  const stone = meshes.filter(m => m.name.includes("island_stone"));
  if (stone.length > 0) return stone;
  return meshes.filter(m => m.getTotalVertices() > 0 && !/river|spring|waterfall|foliage|crystal/i.test(m.name));
}

export async function createBuildScene(canvas: HTMLCanvasElement, cb: ProtoCallbacks, signal: AbortSignal): Promise<ProtoController> {
  const engine = new Engine(canvas, true, { stencil: true, preserveDrawingBuffer: true });
  const scene = new Scene(engine);
  const disposers: (() => void)[] = [];
  const dispose = () => {
    disposers.forEach(d => d());
    engine.dispose();
  };
  signal.addEventListener("abort", dispose, { once: true });

  scene.ambientColor = new Color3(0.3, 0.3, 0.3);

  // Caméra de jeu : vue plongeante, angle limité, zoom et déplacement bornés.
  const camera = new ArcRotateCamera("camera-jeu", -Math.PI / 2, 0.8, 150, new Vector3(0, 0, -25), scene);
  camera.lowerBetaLimit = 0.45;
  camera.upperBetaLimit = 1.05;
  camera.lowerRadiusLimit = 35;
  camera.upperRadiusLimit = 260;
  camera.wheelDeltaPercentage = 0.02;
  camera.mapPanning = true; // le clic droit glissé déplace la vue au ras du sol
  camera.panningSensibility = 40;
  camera.angularSensibilityX = 2500;
  camera.angularSensibilityY = 2500;
  camera.minZ = 0.5;
  camera.maxZ = 6000;
  camera.attachControl(canvas, true);
  // Zone où le centre de la vue peut aller (ajustée à la taille de l'île une fois chargée).
  const panArea = { x: 0, z: 0, r: 110 };
  scene.onBeforeRenderObservable.add(() => {
    const t = camera.target;
    const dx = t.x - panArea.x, dz = t.z - panArea.z;
    const d = Math.hypot(dx, dz);
    if (d > panArea.r) camera.target.set(panArea.x + dx * panArea.r / d, 0, panArea.z + dz * panArea.r / d);
    else if (t.y !== 0) camera.target.y = 0;
  });

  const sky = new HemisphericLight("ciel", new Vector3(0.2, 1, -0.3), scene);
  sky.intensity = 0.85;
  sky.groundColor = new Color3(0.35, 0.33, 0.4);
  const sun = new DirectionalLight("soleil", new Vector3(-0.45, -1, 0.55), scene);
  sun.position = new Vector3(90, 200, -110);
  sun.intensity = 2.4;
  const backdrop = createBackdrop(scene, sun.direction);
  disposers.push(() => backdrop.dispose());
  const shadows = new ShadowGenerator(2048, sun);
  shadows.usePercentageCloserFiltering = true;
  shadows.bias = 0.002;

  const resize = () => engine.resize();
  window.addEventListener("resize", resize);
  disposers.push(() => window.removeEventListener("resize", resize));
  engine.runRenderLoop(() => scene.render());

  // --- Île A et ses emplacements ---------------------------------------------------------
  cb.onStatus("Chargement de l'île…");
  const islandFile = islandFileFromUrl();
  let island: AssetContainer;
  try {
    island = await LoadAssetContainerAsync(modelUrl(islandFile), scene);
  } catch {
    throw new Error(`île introuvable ou illisible : art/exports/${islandFile}`);
  }
  if (signal.aborted) throw new DOMException("annulé", "AbortError");
  island.addAllToScene();
  const groundMeshes = new Set<AbstractMesh>(island.meshes.filter(m => m.getTotalVertices() > 0));
  groundMeshes.forEach(m => { m.receiveShadows = true; });

  /** Cap vers le vide des emplacements qui l'indiquent (BUILD_PORT). */
  const outward = new Map<string, number>();
  const slots: Slot[] = island.transformNodes
    .filter(n => /^BUILD_(\d+|PORT)$/.test(n.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(n => {
      n.computeWorldMatrix(true);
      const p = n.getAbsolutePosition();
      // Chaque ancre peut avoir son propre rayon (extras.radius dans Blender), sinon 5,6 m.
      const extras = n.metadata?.gltf?.extras ?? {};
      const radius = Number(extras.radius) || 5.6;
      const slot: Slot & { y: number } = { id: n.name, x: p.x, z: p.z, radius, y: p.y };
      const role = String(extras.role_suggere ?? "");
      const suggested = BUILDINGS.find(b => b.id === role || b.id.startsWith(`${role}-`));
      if (suggested) slot.suggested = suggested.id;
      if (n.name === "BUILD_PORT") {
        slot.reservedFor = "port";
        // Direction du vide (dir_vide_x/y, repère Blender) ramenée dans le repère de la scène.
        const dx = Number(extras.dir_vide_x), dy = Number(extras.dir_vide_y);
        if (Number.isFinite(dx) && Number.isFinite(dy) && (dx || dy)) {
          const parent = n.parent as TransformNode | null;
          const d = Vector3.TransformNormal(new Vector3(dx, 0, -dy), parent ? parent.getWorldMatrix() : Matrix.Identity());
          outward.set(n.name, Math.atan2(d.x, d.z));
        }
      }
      return slot;
    });
  if (slots.length === 0) throw new Error(`aucun emplacement BUILD_xx dans art/exports/${islandFile}`);
  const slotY = new Map(slots.map(s => [s.id, (s as Slot & { y: number }).y]));
  // Écart 0 : sur la grille, deux bâtiments peuvent se toucher bord à bord, comme dans Clash of Clans.
  const placement = new Placement(slots, 1.6, 0);

  // Cadre la caméra sur le quartier constructible.
  const center = slots.reduce((c, s) => c.addInPlace(new Vector3(s.x / slots.length, 0, s.z / slots.length)), Vector3.Zero());
  const spread = Math.max(...slots.map(s => Math.hypot(s.x - center.x, s.z - center.z) + s.radius));
  const islandBox = island.meshes.reduce((box, m) => {
    if (m.getTotalVertices() === 0) return box;
    m.computeWorldMatrix(true);
    const b = m.getBoundingInfo().boundingBox;
    return { min: Vector3.Minimize(box.min, b.minimumWorld), max: Vector3.Maximize(box.max, b.maximumWorld) };
  }, { min: new Vector3(Infinity, Infinity, Infinity), max: new Vector3(-Infinity, -Infinity, -Infinity) });
  const islandRadius = Math.max(islandBox.max.x - islandBox.min.x, islandBox.max.z - islandBox.min.z) / 2;
  camera.setTarget(center);
  camera.radius = Math.min(Math.max(spread * 2.3, 90), 300);
  camera.upperRadiusLimit = Math.max(260, islandRadius * 2.6);
  panArea.x = (islandBox.min.x + islandBox.max.x) / 2;
  panArea.z = (islandBox.min.z + islandBox.max.z) / 2;
  panArea.r = islandRadius * 0.85;
  backdrop.setSeaLevel(islandBox.min.y - 40);

  // Eau vivante : source, rivière et cascade qui coule et se disperse dans le vide (water.ts).
  let water: IslandWater | undefined;
  try {
    water = createIslandWater(scene, island.meshes, new Vector3(panArea.x, 0, panArea.z));
    disposers.push(() => water?.dispose());
  } catch (e) {
    console.warn("Eau animée indisponible :", e);
  }

  // Îles lointaines en tâche de fond : le jeu est jouable sans attendre.
  void createDistantIslands(scene, { assetRoot: ASSET_ROOT, islandA: island, homeRadius: islandRadius }).then(d => {
    if (signal.aborted) d.dispose(); else disposers.push(() => d.dispose());
  }).catch(e => console.warn("Îles lointaines indisponibles :", e));

  const slotRings = new Map<string, Ring>();
  for (const s of slots) {
    const ring = createRing(`emplacement-${s.id}`, scene, s.radius);
    ring.root.position.set(s.x, slotY.get(s.id)! + 0.12, s.z);
    slotRings.set(s.id, ring);
  }

  // --- Bâtiments ----------------------------------------------------------------------------
  const templates = new Map<string, Promise<AssetContainer>>();
  function template(file: string) {
    let t = templates.get(file);
    if (!t) {
      t = LoadAssetContainerAsync(modelUrl(file), scene);
      templates.set(file, t);
    }
    return t;
  }
  disposers.push(() => templates.forEach(t => t.then(c => c.dispose()).catch(() => undefined)));
  // Préchargement en tâche de fond pour que le premier fantôme apparaisse vite.
  for (const b of BUILDINGS) { void template(b.file).catch(() => undefined); void template(b.siteFile).catch(() => undefined); }

  // --- Bateaux volants ------------------------------------------------------------------------
  const fleet = new AirshipFleet(scene);
  disposers.push(() => fleet.dispose());
  const islandCenter = new Vector3(panArea.x, 0, panArea.z);
  void fetch(`${ASSET_ROOT}__list/port.json`).then(r => (r.ok ? r.json() : [])).then(async (files: string[]) => {
    const ships = files.filter(f => /bateau/i.test(f));
    fleet.setDockShips(SHIPS_BY_DOCK);
    // Bateaux attitrés aux quais d'abord (dans l'ordre d'arrivée), puis les autres livrés.
    const wanted = Object.values(SHIPS_BY_DOCK).flat();
    const order = [...new Set([...wanted.filter(f => ships.includes(f)), ...ships])];
    for (const file of order) {
      try { fleet.useModel(file, await template(file)); }
      catch (e) { console.warn(`Bateau ${file} illisible :`, e); }
    }
  }).catch(e => console.warn("Bateau volant indisponible, bateau provisoire :", e));
  let clock = 0;
  scene.onBeforeRenderObservable.add(() => {
    const dt = engine.getDeltaTime() / 1000;
    clock += dt;
    fleet.update(dt, clock);
  });

  // --- Défenses (canons) et raid de test de la Secte X -------------------------------------------
  const defenses = new DefenseSystem(scene, {
    camera, shadows, template, onStatus: text => cb.onStatus(text),
    center: new Vector3(panArea.x, 0, panArea.z),
    islandRadius,
    // Hauteur du sol bâti (moyenne des emplacements), pas le sommet des arbres.
    islandTop: [...slotY.values()].reduce((a, b) => a + b, 0) / Math.max(1, slotY.size),
    // Servants des canons (troops.ts) : sans servant, le canon tire plus lentement.
    crewed: key => troops.crewed(key),
    onFire: key => troops.fired(key),
  });
  disposers.push(() => defenses.dispose());
  scene.onBeforeRenderObservable.add(() => defenses.update(engine.getDeltaTime() / 1000));

  /** Le port tourne ses quais vers le vide (dir_vide de BUILD_PORT, sinon à l'opposé du centre de l'île), plus R. */
  function facingFor(type: BuildingType | undefined, x: number, z: number, slotId?: string) {
    if (type?.id !== "port") return rotation;
    const toVoid = slotId !== undefined ? outward.get(slotId) : undefined;
    return (toVoid ?? Math.atan2(x - islandCenter.x, z - islandCenter.z)) + rotation;
  }

  async function spawn(file: string, name: string) {
    let c: AssetContainer;
    try {
      c = await template(file);
    } catch (e) {
      // Modèle pas encore livré : version provisoire construite dans le code.
      if (file.startsWith("port/")) return createPlaceholderPort(scene, name);
      throw e;
    }
    const holder = new TransformNode(name, scene);
    const inst = c.instantiateModelsToScene(n => `${name}-${n}`, false);
    inst.rootNodes.forEach(r => { r.parent = holder; });
    // Animation de repos livrée avec le modèle (fanion, grue, cristaux…), jouée en boucle.
    inst.animationGroups.forEach(g => g.stop());
    const idle = inst.animationGroups.find(g => /idle$/i.test(g.name));
    idle?.start(true);
    // Les autres clips (ex. « tir » du canon) restent disponibles pour le code du bâtiment.
    holder.metadata = { animationGroups: inst.animationGroups };
    holder.onDisposeObservable.add(() => inst.animationGroups.forEach(g => g.dispose()));
    return holder;
  }

  function meshesOf(node: TransformNode) {
    return node.getChildMeshes(false) as AbstractMesh[];
  }

  const placed = new Map<string, TransformNode>();
  /** Type de chaque bâtiment terminé (rondes des gardes, port des aéronautes). */
  const kinds = new Map<string, string>();
  /** Emprise au sol des bâtiments posés, que les villageois contournent. */
  const obstacles = new Map<string, Circle>();
  /** Maillages qui bloquent les villageois, par bâtiment. */
  const buildingBlockers = new Map<string, AbstractMesh[]>();
  function setBlockers(key: string, node: TransformNode | undefined) {
    if (node) buildingBlockers.set(key, meshesOf(node));
    else buildingBlockers.delete(key);
    crowd.invalidate();
    troops.invalidate();
  }
  const timers = new Set<number>();
  disposers.push(() => timers.forEach(t => window.clearTimeout(t)));

  async function build(type: BuildingType, c: Candidate, key: string, delayMs = BUILD_SECONDS * 1000) {
    const where = c.slotId ?? "l'île";
    const site = await spawn(type.siteFile, `chantier-${key}`);
    site.position.copyFrom(c.pos);
    site.rotation.y = c.angle;
    meshesOf(site).forEach(m => { m.isPickable = false; shadows.addShadowCaster(m); });
    placed.set(key, site);
    obstacles.set(key, { x: c.fp.x, z: c.fp.z, r: Math.max(c.fp.hw, c.fp.hd) * 0.85 });
    setBlockers(key, site);
    const timer = window.setTimeout(async () => {
      timers.delete(timer);
      if (site.isDisposed()) return;
      const done = await spawn(type.file, `${type.id}-${key}`);
      if (site.isDisposed()) { done.dispose(); return; }
      done.position.copyFrom(site.position);
      done.rotation.y = c.angle;
      meshesOf(done).forEach(m => { m.isPickable = false; shadows.addShadowCaster(m); });
      placed.set(key, done);
      site.dispose();
      setBlockers(key, done);
      cb.onStatus(`${type.label} terminée.`);
      if (type.id === "port") {
        const docks = fleet.addPort(key, done, islandCenter);
        cb.onStatus(docks > 0
          ? `Port aérien ouvert sur ${where} : ${docks} quai(s), les bateaux volants arrivent.`
          : `Port aérien sur ${where}, mais son modèle n'a aucun nœud DOCK_xx : pas de bateaux.`);
      }
      kinds.set(key, type.id);
      if (type.id === "canon") {
        defenses.add(key, done);
        troops.addCannon(key, done);
        cb.onStatus(troops.snapshot().total > 0
          ? "Canon de défense prêt : un soldat va venir le servir."
          : "Canon de défense prêt. Sans servant il tire lentement : forme des troupes à la caserne.");
      }
      if (type.id === "caserne") {
        troops.addBarracks(key, done);
        cb.onStatus("Caserne prête : clique dessus (ou sur le bouton Caserne) pour former des troupes.");
      }
      life.add({ key, type: type.id, node: done, fp: c.fp, angle: c.angle, y: c.pos.y });
      const top = done.getHierarchyBoundingVectors(true);
      cb.onBuildFinished?.(key, type.id, { x: done.position.x, y: top.max.y, z: done.position.z });
      if (type.id === "maison") {
        const room = Math.max(0, VILLAGERS.max - crowd.count);
        crowd.spawn(Math.min(VILLAGERS.perHouse, room), done.position);
        cb.onVillagers(crowd.count);
      }
    }, delayMs);
    timers.add(timer);
  }

  // Sol de l'île (la roche), pour viser et pour relever la grille.
  const terrainGround = groundForVillagers(island.meshes);

  // --- Grille de construction ---------------------------------------------------------------
  // Relevé du sol aux coins de chaque case de GRID_CELL m : une case est constructible si ses
  // quatre coins et son centre sont sur l'île, sans fort dénivelé (pics rocheux) ; puis on retire
  // GRID_BORDER cases de bordure. Arbres, buissons et cristaux posés au sol ne gênent pas.
  const grid: Grid = {
    size: GRID_CELL,
    ox: Math.floor(islandBox.min.x / GRID_CELL) * GRID_CELL,
    oz: Math.floor(islandBox.min.z / GRID_CELL) * GRID_CELL,
  };
  terrainGround.forEach(m => m.createOrUpdateSubmeshesOctree(64, 2));
  const gridRay = new Ray(Vector3.Zero(), new Vector3(0, -1, 0), 600);
  function groundY(x: number, z: number): number | undefined {
    gridRay.origin.set(x, islandBox.max.y + 50, z);
    const hit = gridRay.intersectsMeshes(terrainGround, false)[0];
    return hit?.hit && hit.pickedPoint ? hit.pickedPoint.y : undefined;
  }
  const ni = Math.ceil((islandBox.max.x - grid.ox) / GRID_CELL), nk = Math.ceil((islandBox.max.z - grid.oz) / GRID_CELL);
  const cornerY = new Map<string, number>();
  for (let i = 0; i <= ni; i++) for (let k = 0; k <= nk; k++) {
    const y = groundY(grid.ox + i * GRID_CELL, grid.oz + k * GRID_CELL);
    if (y !== undefined) cornerY.set(cellKey(i, k), y);
  }
  const onIsland = new Set<string>();
  const rocky = new Set<string>();
  const cellHeight = new Map<string, number>();
  for (let i = 0; i < ni; i++) for (let k = 0; k < nk; k++) {
    const ys = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => cornerY.get(cellKey(i + a, k + b)));
    if (ys.some(y => y === undefined)) continue;
    const mid = groundY(grid.ox + (i + 0.5) * GRID_CELL, grid.oz + (k + 0.5) * GRID_CELL);
    if (mid === undefined) continue;
    // Pics et éboulis rocheux (fort dénivelé dans la case) : pas de case, comme un obstacle fixe.
    onIsland.add(cellKey(i, k));
    const all = [...(ys as number[]), mid];
    if (Math.max(...all) - Math.min(...all) > 2.5) rocky.add(cellKey(i, k));
    cellHeight.set(cellKey(i, k), Math.min(...(ys as number[])));
  }
  // La marge se compte depuis le bord de l'île seulement, pas autour des pics.
  const buildable = new Set([...erode(onIsland, GRID_BORDER)].filter(key => !rocky.has(key)));

  // Quadrillage affiché pendant la construction : les bords des cases constructibles, posés sur le
  // sol (un peu au-dessus pour ne pas clignoter).
  const gridLines: Vector3[][] = [];
  const lineAt = (i: number, k: number) => new Vector3(grid.ox + i * GRID_CELL, (cornerY.get(cellKey(i, k)) ?? 0) + 0.15, grid.oz + k * GRID_CELL);
  for (const key of buildable) {
    const [i, k] = key.split(",").map(Number);
    gridLines.push([lineAt(i, k), lineAt(i + 1, k)], [lineAt(i, k), lineAt(i, k + 1)]);
    if (!buildable.has(cellKey(i + 1, k))) gridLines.push([lineAt(i + 1, k), lineAt(i + 1, k + 1)]);
    if (!buildable.has(cellKey(i, k + 1))) gridLines.push([lineAt(i, k + 1), lineAt(i + 1, k + 1)]);
  }
  const gridMesh = CreateLineSystem("grille-construction", { lines: gridLines }, scene);
  gridMesh.color = Color3.FromHexString("#eafcff");
  gridMesh.alpha = 0.28;
  gridMesh.isPickable = false;
  gridMesh.setEnabled(false);

  // --- Fantôme ------------------------------------------------------------------------------
  let selected: BuildingType | undefined;
  let ghost: TransformNode | undefined;
  let ghostToken = 0;
  /** Rotation choisie avec R (quarts de tour). */
  let rotation = 0;
  /** Rectangle englobant du bâtiment choisi, non tourné, pivot à l'origine. */
  let ghostBox: { minX: number; maxX: number; minZ: number; maxZ: number } | undefined;
  let candidate: Candidate | undefined;
  /** Rayon d'emplacement exigé pour un bâtiment aimanté (le port). Si aucun emplacement de
   * l'île ne suffit, on accepte n'importe lequel (il déborde) pour ne pas bloquer le prototype. */
  function need() {
    if (!selected) return 0;
    return placement.anySlotFits(selected.slotRadius, selected.id) ? selected.slotRadius : 0;
  }
  /** Le port reste aimanté à son emplacement (bord de l'île, face au vide) ; le reste est libre. */
  const slotOnly = (type: BuildingType) => type.id === "port";

  // Rectangle d'emprise affiché sous le fantôme : vert si on peut poser, rouge sinon.
  const footMat = flatMaterial("emprise-fantome-mat", scene, COLORS.valid, 0.35);
  const footMesh = CreateBox("emprise-fantome", { width: 1, height: 0.12, depth: 1 }, scene);
  footMesh.material = footMat;
  footMesh.isPickable = false;
  footMesh.setEnabled(false);
  const footEdge = CreateBox("emprise-fantome-bord", { width: 1, height: 0.1, depth: 1 }, scene);
  footEdge.material = flatMaterial("emprise-fantome-bord-mat", scene, COLORS.valid, 0.9);
  footEdge.isPickable = false;
  footEdge.parent = footMesh;
  footEdge.scaling.set(1.02, 0.5, 1.02);
  footEdge.position.y = -0.05;

  /** Les cercles des ancres ne servent plus qu'au port (aimanté à son emplacement). */
  function refreshSlotRings() {
    for (const s of slots) {
      const ring = slotRings.get(s.id)!;
      const show = !!selected && slotOnly(selected) && placement.isFree(s.id) && placement.fits(s, need(), selected.id);
      ring.root.setEnabled(show);
      if (show) ring.setColor(s.id === candidate?.slotId ? COLORS.target : COLORS.free, s.id === candidate?.slotId ? 0.3 : 0.18);
    }
  }

  async function select(id: string | undefined) {
    const token = ++ghostToken;
    ghost?.dispose();
    ghost = undefined;
    ghostBox = undefined;
    candidate = undefined;
    footMesh.setEnabled(false);
    selected = BUILDINGS.find(b => b.id === id);
    gridMesh.setEnabled(!!selected && !slotOnly(selected));
    cb.onSelectionChange(selected?.id);
    refreshSlotRings();
    if (!selected) { cb.onStatus("Choisis un bâtiment dans le menu."); return; }
    cb.onStatus(slotOnly(selected)
      ? `${selected.label} : il se pose sur son emplacement au bord de l'île (cercle bleu). Clique pour construire, Échap pour annuler.`
      : `${selected.label} (${selected.cells}×${selected.cells} cases) : pose-le sur la grille. Vert = possible, rouge = impossible. R pour tourner, Échap pour annuler.`);
    const g = await spawn(selected.file, "fantome");
    if (token !== ghostToken || scene.isDisposed) { g.dispose(); return; }
    meshesOf(g).forEach(m => { m.isPickable = false; m.visibility = 0.55; });
    g.position.setAll(0);
    g.rotation.y = 0;
    g.computeWorldMatrix(true);
    const { min, max } = g.getHierarchyBoundingVectors(true);
    // Léger retrait : toits et auvents débordent un peu des murs.
    const sx = (max.x - min.x) * 0.08, sz = (max.z - min.z) * 0.08;
    ghostBox = { minX: min.x + sx, maxX: max.x - sx, minZ: min.z + sz, maxZ: max.z - sz };
    g.setEnabled(false);
    ghost = g;
    updateGhost();
  }

  const groundPlane = Plane.FromPositionAndNormal(Vector3.Zero(), Vector3.Up());
  function pointOnIsland(): Vector3 | undefined {
    // Le sol seul : viser à travers un arbre ou un cristal donne le sol derrière.
    const pick = scene.pick(scene.pointerX, scene.pointerY, m => terrainGround.includes(m));
    if (pick?.hit && pick.pickedPoint) return pick.pickedPoint;
    const ray = scene.createPickingRay(scene.pointerX, scene.pointerY, null, camera);
    const d = ray.intersectsPlane(groundPlane);
    return d === null ? undefined : ray.origin.add(ray.direction.scale(d));
  }

  /** Où et comment le bâtiment choisi se poserait sous le curseur, et si c'est permis. */
  function evaluate(type: BuildingType, box: NonNullable<typeof ghostBox>, p: Vector3): Candidate {
    if (slotOnly(type)) {
      const slot = placement.nearestFreeSlot(p.x, p.z, need(), type.id);
      const at = slot ? new Vector3(slot.x, slotY.get(slot.id)!, slot.z) : p;
      const angle = facingFor(type, at.x, at.z, slot?.id);
      const fp = footprintAt(box, at.x, at.z, angle);
      if (!slot) return { pos: at, angle, fp, ok: false, reason: "vise le cercle bleu de son emplacement" };
      const hit = placement.collision(fp);
      return { pos: at, angle, fp, slotId: slot.id, ok: !hit, reason: hit ? "un autre bâtiment est dans le chemin" : undefined };
    }
    // Grille : le bâtiment occupe type.cells × type.cells cases, toutes dans la zone constructible.
    const snap = snapToGrid(grid, p.x, p.z, type.cells);
    const half = (type.cells * GRID_CELL) / 2;
    const fp: Footprint = { x: snap.x, z: snap.z, hw: half, hd: half, angle: 0 };
    const angle = rotation;
    let reason: string | undefined;
    if (snap.cells.some(([i, k]) => rocky.has(cellKey(i, k)))) reason = "un pic rocheux est dans le chemin";
    else if (snap.cells.some(([i, k]) => !buildable.has(cellKey(i, k)))) reason = "trop près du bord de l'île";
    else if (placement.collision(fp)) reason = "il touche un autre bâtiment";
    // Hauteur : sol le plus bas parmi les coins de cases couvertes (un rocher qui dépasse
    // ne fait pas flotter le bâtiment).
    const heights: number[] = [];
    for (const [i, k] of snap.cells) {
      const h = cellHeight.get(cellKey(i, k));
      if (h !== undefined) heights.push(h);
    }
    heights.sort((a, b) => a - b);
    const y = heights.length > 0 ? heights[Math.floor(heights.length * 0.2)] : p.y;
    // Le modèle est centré sur l'emprise (son rectangle englobant peut être décalé du pivot).
    const local = footprintAt(box, 0, 0, angle);
    return { pos: new Vector3(snap.x - local.x, y, snap.z - local.z), angle, fp, ok: !reason, reason };
  }

  function updateGhost() {
    if (!ghost || !selected || !ghostBox) return;
    const p = pointOnIsland();
    if (!p) { ghost.setEnabled(false); footMesh.setEnabled(false); candidate = undefined; return; }
    const c = evaluate(selected, ghostBox, p);
    candidate = c;
    ghost.setEnabled(true);
    ghost.position.copyFrom(c.pos);
    ghost.rotation.y = c.angle;
    footMesh.setEnabled(true);
    footMesh.position.set(c.fp.x, c.pos.y + 0.1, c.fp.z);
    footMesh.rotation.y = c.fp.angle;
    footMesh.scaling.set(c.fp.hw * 2, 1, c.fp.hd * 2);
    const color = c.ok ? COLORS.valid : COLORS.invalid;
    footMat.diffuseColor = color; footMat.emissiveColor = color;
    (footEdge.material as StandardMaterial).emissiveColor = color;
    (footEdge.material as StandardMaterial).diffuseColor = color;
    meshesOf(ghost).forEach(m => { m.visibility = c.ok ? 0.65 : 0.35; });
    refreshSlotRings();
  }

  let placing = false;
  const pointerObs = scene.onPointerObservable.add(async info => {
    if (info.type === PointerEventTypes.POINTERMOVE) updateGhost();
    if (info.type !== PointerEventTypes.POINTERTAP) return;
    const button = (info.event as PointerEvent).button;
    if (button === 2) { void select(undefined); return; }
    if (button === 0 && !selected) {
      // Clic sur une caserne terminée : menu d'entraînement.
      const p = pointOnIsland();
      const hit = p && [...kinds].find(([k, t]) => {
        const o = obstacles.get(k);
        return t === "caserne" && o && Math.hypot(p.x - o.x, p.z - o.z) < o.r + 1;
      });
      if (hit) cb.onOpenBarracks?.();
      return;
    }
    if (button !== 0 || !selected || placing) return;
    updateGhost();
    const c = candidate;
    if (!c) return;
    if (!c.ok) { cb.onStatus(`Impossible ici : ${c.reason}.`); return; }
    const refused = cb.canBuild?.(selected.id);
    if (refused) { cb.onStatus(refused); return; }
    const type = selected;
    placing = true;
    try {
      const confirmed = await cb.onBuildRequest?.(type.id, {
        x: c.pos.x, y: c.pos.y, z: c.pos.z, angle: c.angle, footprint: c.fp, slotId: c.slotId,
      });
      if (signal.aborted) return;
      const localKey = placement.add(type.id, c.fp, c.slotId);
      if (!localKey) { cb.onStatus("Impossible ici : la place vient d\u2019\u00eatre prise."); return; }
      const key = confirmed?.id ?? localKey;
      cb.onStatus(type.label + " en chantier\u2026");
      cb.onPlacedCount(placement.count, 0);
      cb.onBuildStarted?.(key, type.id);
      void build(type, c, key, confirmed?.remainingMs);
      if (slotOnly(type) && selected === type) void select(undefined);
      else updateGhost();
    } catch (error) {
      if (!signal.aborted) cb.onStatus("Sauvegarde refus\u00e9e : " + (error instanceof Error ? error.message : String(error)));
    } finally {
      placing = false;
    }
  });
  disposers.push(() => scene.onPointerObservable.remove(pointerObs));

  const keyObs = scene.onKeyboardObservable.add(info => {
    if (info.type !== KeyboardEventTypes.KEYDOWN) return;
    const key = info.event.key.toLowerCase();
    if (key === "escape") void select(undefined);
    if (key === "r" && ghost) { rotation = (rotation + Math.PI / 2) % (Math.PI * 2); updateGhost(); }
    if (key === "t") {
      if (defenses.cannonCount === 0) cb.onStatus("Pose d'abord un canon de défense pour repousser un raid.");
      else defenses.raidNow();
    }
    if (key === "m") {
      const muted = defenses.toggleMute();
      water?.setMuted(muted);
      cb.onStatus(muted ? "Son coupé (M pour le remettre)." : "Son activé.");
    }
  });
  disposers.push(() => scene.onKeyboardObservable.remove(keyObs));
  const noMenu = (e: Event) => e.preventDefault();
  canvas.addEventListener("contextmenu", noMenu);
  disposers.push(() => canvas.removeEventListener("contextmenu", noMenu));

  if (import.meta.env.DEV) {
    // Aide aux tests automatiques : position à l'écran d'un emplacement.
    (window as unknown as Record<string, unknown>).__aetherProto = {
      slotOnScreen(id: string) {
        const s = slots.find(x => x.id === id)!;
        const v = Vector3.Project(new Vector3(s.x, slotY.get(s.id)!, s.z), Matrix.Identity(), scene.getTransformMatrix(),
          camera.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight()));
        const r = canvas.getBoundingClientRect();
        return { x: r.left + v.x * r.width / engine.getRenderWidth(), y: r.top + v.y * r.height / engine.getRenderHeight() };
      },
      worldOnScreen(x: number, y: number, z: number) {
        const v = Vector3.Project(new Vector3(x, y, z), Matrix.Identity(), scene.getTransformMatrix(),
          camera.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight()));
        const r = canvas.getBoundingClientRect();
        return { x: r.left + v.x * r.width / engine.getRenderWidth(), y: r.top + v.y * r.height / engine.getRenderHeight() };
      },
      candidate: () => candidate && { ok: candidate.ok, reason: candidate.reason, slotId: candidate.slotId, fp: candidate.fp, pos: candidate.pos.asArray() },
      placedCount: () => placement.count,
      grid,
      buildable: [...buildable],
      groundY,
      slots,
      slotIds: slots.map(s => s.id),
      meshCount: () => scene.meshes.length,
      villagerCount: () => crowd.count,
      scene,
      get crowd() { return crowd; },
      fleet,
      defenses,
      get water() { return water; },
      get life() { return life; },
      get troops() { return troops; },
      playingClips: () => scene.animationGroups.filter(g => g.isPlaying).map(g => g.name.replace(/^.*-/, "")),
    };
  }

  // --- Villageois -----------------------------------------------------------------------------
  const staticBlockers = island.meshes.filter(m => /foliage|crystals/.test(m.name));
  // eslint-disable-next-line prefer-const
  let troops: TroopSystem;
  const crowd: VillagerCrowd = new VillagerCrowd(scene, {
    ground: groundForVillagers(island.meshes),
    water: island.meshes.filter(m => /river|spring/.test(m.name)),
    center,
    roamRadius: spread + 20,
    pointsOfInterest: () => slots.map(s => new Vector3(s.x, slotY.get(s.id)!, s.z)).concat(center),
    obstacles: () => [...obstacles.values()],
    blockers: () => staticBlockers.concat(...buildingBlockers.values()),
    shadows,
    nextPlan: (v): Step[] | undefined => life.nextPlan(v, crowd.all),
    makeCarry: what => life.makeCarry(what),
  });
  disposers.push(() => crowd.dispose());
  const life: VillageLife = new VillageLife(scene, {
    fleet, shadows,
    groundHeight: (x, z): number | null => crowd.groundHeight(x, z),
    makeDriver: name => crowd.puppet(name),
  });
  disposers.push(() => life.dispose());
  try {
    await crowd.load(ASSET_ROOT + VILLAGER_FILE);
    if (signal.aborted) throw new DOMException("annulé", "AbortError");
    crowd.spawn(VILLAGERS.start);
  } catch (e) {
    if (signal.aborted) throw e;
    console.warn("Villageois indisponibles :", e);
  }
  cb.onVillagers(crowd.count);

  // --- Troupes (caserne, patrouilles, servants des canons) ----------------------------------------
  const nodeOfKind = (...types: string[]) => [...kinds].filter(([k, t]) => types.includes(t) && placed.has(k)).map(([k]) => placed.get(k)!.position.clone());
  troops = new TroopSystem(scene, {
    ground: groundForVillagers(island.meshes),
    water: island.meshes.filter(m => /river|spring/.test(m.name)),
    blockers: () => staticBlockers.concat(...buildingBlockers.values()),
    obstacles: () => [...obstacles.values()],
    pointsOfInterest: () => slots.map(s => new Vector3(s.x, slotY.get(s.id)!, s.z)).concat(center),
    center, roamRadius: spread + 20, shadows,
    villagePoints: () => nodeOfKind("maison", "ferme", "hotel-de-ville", "mine-de-cristal", "caserne"),
    portPoint: () => nodeOfKind("port")[0],
    onStatus: text => cb.onStatus(text),
    onChange: snap => cb.onTroops?.(snap),
    onTrained: () => defenses.sfx.fanfare(),
  });
  disposers.push(() => troops.dispose());
  void troops.load().then(() => {
    // Essai : ?troupes=3,2,2 (terre, mer/air, garde) donne des troupes déjà formées.
    const asked = new URLSearchParams(window.location.search).get("troupes");
    if (!asked || signal.aborted) return;
    const [t = 0, c = 0, p = 0] = asked.split(",").map(n => Math.min(20, Math.max(0, Number(n) || 0)));
    troops.grant("terre", t); troops.grant("ciel", c); troops.grant("police", p);
  }).catch(e => console.warn("Troupes indisponibles :", e));
  cb.onTroops?.(troops.snapshot());

  scene.onBeforeRenderObservable.add(() => {
    const dt = engine.getDeltaTime() / 1000;
    crowd.update(dt);
    life.update(dt);
    troops.update(dt);
  });

  refreshSlotRings();
  cb.onPlacedCount(0, 0);
  cb.onStatus("Choisis un bâtiment dans le menu.");
  cb.onReady();

  return {
    select: id => { void select(id); },
    troopRefusal: id => troops.refusal(id),
    train: id => troops.train(id),
    cancelTraining: id => troops.cancel(id),
    restore(buildings) {
      let restored = 0;
      for (const b of buildings) {
        const type = BUILDINGS.find(t => t.id === b.buildingId);
        if (!type) { console.warn(`Bâtiment sauvegardé inconnu : ${b.buildingId}`); continue; }
        const key = placement.add(type.id, b.footprint, b.slotId);
        if (!key) { console.warn(`Bâtiment sauvegardé qui chevauche un autre : ${b.buildingId}`); continue; }
        const c: Candidate = { pos: new Vector3(b.x, b.y, b.z), angle: b.angle, fp: b.footprint, slotId: b.slotId, ok: true };
        cb.onRestoreStarted?.(b.id, type.id);
        void build(type, c, b.id, Math.max(0, b.remainingMs));
        restored++;
      }
      cb.onPlacedCount(placement.count, 0);
      refreshSlotRings();
      updateGhost();
      return restored;
    },
    project(x, y, z) {
      const w = engine.getRenderWidth(), h = engine.getRenderHeight();
      const v = Vector3.Project(new Vector3(x, y, z), Matrix.Identity(), scene.getTransformMatrix(), camera.viewport.toGlobal(w, h));
      const r = canvas.getBoundingClientRect();
      return { x: v.x * r.width / w, y: v.y * r.height / h, visible: v.z > 0 && v.z < 1 };
    },
    clearIsland() {
      timers.forEach(t => window.clearTimeout(t));
      timers.clear();
      fleet.clear();
      defenses.clear();
      troops.clear();
      kinds.clear();
      placed.forEach(n => n.dispose());
      placed.clear();
      obstacles.clear();
      buildingBlockers.clear();
      life.clear();
      crowd.all.forEach(v => { crowd.resetPlan(v); v.data = {}; });
      crowd.remove(Math.max(0, crowd.count - VILLAGERS.start));
      cb.onVillagers(crowd.count);
      crowd.invalidate();
      placement.clear();
      cb.onPlacedCount(0, 0);
      refreshSlotRings();
      updateGhost();
      cb.onStatus("Île vidée.");
    },
    dispose,
  };
}

