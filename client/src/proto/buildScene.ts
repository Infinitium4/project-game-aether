/// <reference types="vite/client" />
// Scène du prototype de construction : île A, caméra plongeante, emplacements BUILD_xx,
// fantôme qui suit le curseur et placement d'un bâtiment par emplacement.
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import "@babylonjs/loaders/glTF";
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
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { PointerEventTypes } from "@babylonjs/core/Events/pointerEvents";
import { KeyboardEventTypes } from "@babylonjs/core/Events/keyboardEvents";
import "@babylonjs/core/Culling/ray";
import { Scene } from "@babylonjs/core/scene";
import { ASSET_ROOT, BUILD_SECONDS, BUILDINGS, islandFileFromUrl, VILLAGER_FILE, VILLAGERS, type BuildingType } from "./catalog";
import { VillagerCrowd, type Circle } from "./villagers";
import { createBackdrop } from "./backdrop";
import { createDistantIslands } from "./distantIslands";
import { Placement, type Slot } from "./placement";

export interface ProtoCallbacks {
  onStatus: (text: string) => void;
  onPlacedCount: (count: number, total: number) => void;
  onReady: () => void;
  onSelectionChange: (id: string | undefined) => void;
  onVillagers: (count: number) => void;
}

export interface ProtoController {
  select: (id: string | undefined) => void;
  clearIsland: () => void;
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
    island = await LoadAssetContainerAsync(ASSET_ROOT + islandFile, scene);
  } catch {
    throw new Error(`île introuvable ou illisible : art/exports/${islandFile}`);
  }
  if (signal.aborted) throw new DOMException("annulé", "AbortError");
  island.addAllToScene();
  const groundMeshes = new Set<AbstractMesh>(island.meshes.filter(m => m.getTotalVertices() > 0));
  groundMeshes.forEach(m => { m.receiveShadows = true; });

  const slots: Slot[] = island.transformNodes
    .filter(n => /^BUILD_\d+$/.test(n.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(n => {
      n.computeWorldMatrix(true);
      const p = n.getAbsolutePosition();
      // Chaque ancre peut avoir son propre rayon (extras.radius dans Blender), sinon 5,6 m.
      const radius = Number(n.metadata?.gltf?.extras?.radius) || 5.6;
      return { id: n.name, x: p.x, z: p.z, radius, y: p.y } as Slot & { y: number };
    });
  if (slots.length === 0) throw new Error(`aucun emplacement BUILD_xx dans art/exports/${islandFile}`);
  const slotY = new Map(slots.map(s => [s.id, (s as Slot & { y: number }).y]));
  const placement = new Placement(slots);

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
      t = LoadAssetContainerAsync(ASSET_ROOT + file, scene);
      templates.set(file, t);
    }
    return t;
  }
  disposers.push(() => templates.forEach(t => t.then(c => c.dispose()).catch(() => undefined)));
  // Préchargement en tâche de fond pour que le premier fantôme apparaisse vite.
  for (const b of BUILDINGS) { void template(b.file).catch(() => undefined); void template(b.siteFile).catch(() => undefined); }

  async function spawn(file: string, name: string) {
    const c = await template(file);
    const holder = new TransformNode(name, scene);
    const inst = c.instantiateModelsToScene(n => `${name}-${n}`, false);
    inst.rootNodes.forEach(r => { r.parent = holder; });
    return holder;
  }

  function meshesOf(node: TransformNode) {
    return node.getChildMeshes(false) as AbstractMesh[];
  }

  /** Rayon de l'emprise au sol (moitié du plus grand côté du rectangle englobant). */
  function footprintRadius(node: TransformNode) {
    node.computeWorldMatrix(true);
    const { min, max } = node.getHierarchyBoundingVectors(true);
    return Math.max(max.x - min.x, max.z - min.z) / 2;
  }

  const placed: TransformNode[] = [];
  /** Emprise au sol des bâtiments posés, que les villageois contournent. */
  const obstacles = new Map<string, Circle>();
  /** Maillages qui bloquent les villageois, par emplacement. */
  const buildingBlockers = new Map<string, AbstractMesh[]>();
  function setBlockers(slotId: string, node: TransformNode | undefined) {
    if (node) buildingBlockers.set(slotId, meshesOf(node));
    else buildingBlockers.delete(slotId);
    crowd.invalidate();
  }
  const timers = new Set<number>();
  disposers.push(() => timers.forEach(t => window.clearTimeout(t)));

  async function build(type: BuildingType, slot: Slot, rotation: number) {
    const y = slotY.get(slot.id)!;
    const site = await spawn(type.siteFile, `chantier-${slot.id}`);
    site.position.set(slot.x, y, slot.z);
    site.rotation.y = rotation;
    meshesOf(site).forEach(m => { m.isPickable = false; shadows.addShadowCaster(m); });
    placed.push(site);
    obstacles.set(slot.id, { x: slot.x, z: slot.z, r: Math.max(slot.radius * 0.8, footprintRadius(site) * 0.7) });
    setBlockers(slot.id, site);
    const timer = window.setTimeout(async () => {
      timers.delete(timer);
      if (site.isDisposed()) return;
      const done = await spawn(type.file, `${type.id}-${slot.id}`);
      if (site.isDisposed()) { done.dispose(); return; }
      done.position.copyFrom(site.position);
      done.rotation.y = rotation;
      meshesOf(done).forEach(m => { m.isPickable = false; shadows.addShadowCaster(m); });
      placed[placed.indexOf(site)] = done;
      site.dispose();
      setBlockers(slot.id, done);
      cb.onStatus(`${type.label} terminée sur ${slot.id}.`);
      if (type.id === "maison") {
        const room = Math.max(0, VILLAGERS.max - crowd.count);
        crowd.spawn(Math.min(VILLAGERS.perHouse, room), done.position);
        cb.onVillagers(crowd.count);
      }
    }, BUILD_SECONDS * 1000);
    timers.add(timer);
  }

  // --- Fantôme ------------------------------------------------------------------------------
  let selected: BuildingType | undefined;
  let ghost: TransformNode | undefined;
  let ghostToken = 0;
  let rotation = 0;
  let target: Slot | undefined;
  /** Rayon d'emplacement exigé pour le bâtiment choisi. Si aucun emplacement de l'île ne suffit,
   * on accepte n'importe lequel (le bâtiment déborde) pour ne pas bloquer le prototype. */
  function need() {
    if (!selected) return 0;
    return placement.anySlotFits(selected.slotRadius) ? selected.slotRadius : 0;
  }
  const ghostRing = createRing("emprise-fantome", scene, 1);
  ghostRing.root.setEnabled(false);

  function refreshSlotRings() {
    for (const s of slots) {
      const ring = slotRings.get(s.id)!;
      const free = placement.isFree(s.id);
      ring.root.setEnabled(free);
      if (!free) continue;
      if (s === target) ring.setColor(COLORS.target, 0.3);
      else if (selected && !placement.fits(s, need())) ring.setColor(COLORS.tooSmall, 0.05); // trop petit
      else ring.setColor(COLORS.free, selected ? 0.2 : 0.08);
    }
  }

  async function select(id: string | undefined) {
    const token = ++ghostToken;
    ghost?.dispose();
    ghost = undefined;
    target = undefined;
    selected = BUILDINGS.find(b => b.id === id);
    cb.onSelectionChange(selected?.id);
    ghostRing.root.setEnabled(false);
    refreshSlotRings();
    if (!selected) { cb.onStatus("Choisis un bâtiment dans le menu."); return; }
    cb.onStatus(need() === 0
      ? `${selected.label} : aucun emplacement assez grand sur cette île, il débordera. Vise un cercle bleu et clique. R pour tourner, Échap pour annuler.`
      : `${selected.label} : vise un cercle bleu (les gris sont trop petits) et clique pour construire. R pour tourner, Échap pour annuler.`);
    const g = await spawn(selected.file, "fantome");
    if (token !== ghostToken || scene.isDisposed) { g.dispose(); return; }
    meshesOf(g).forEach(m => { m.isPickable = false; m.visibility = 0.55; });
    g.rotation.y = rotation;
    g.setEnabled(false);
    ghost = g;
    ghostRing.setRadius(footprintRadius(g));
  }

  const groundPlane = Plane.FromPositionAndNormal(Vector3.Zero(), Vector3.Up());
  function pointOnIsland(): Vector3 | undefined {
    const pick = scene.pick(scene.pointerX, scene.pointerY, m => groundMeshes.has(m));
    if (pick?.hit && pick.pickedPoint) return pick.pickedPoint;
    const ray = scene.createPickingRay(scene.pointerX, scene.pointerY, null, camera);
    const d = ray.intersectsPlane(groundPlane);
    return d === null ? undefined : ray.origin.add(ray.direction.scale(d));
  }

  function updateGhost() {
    if (!ghost || !selected) return;
    const p = pointOnIsland();
    if (!p) { ghost.setEnabled(false); ghostRing.root.setEnabled(false); return; }
    target = placement.nearestFreeSlot(p.x, p.z, need());
    const pos = target ? new Vector3(target.x, slotY.get(target.id)!, target.z) : p;
    ghost.setEnabled(true);
    ghost.position.copyFrom(pos);
    ghostRing.root.setEnabled(true);
    ghostRing.root.position.set(pos.x, pos.y + 0.18, pos.z);
    ghostRing.setColor(target ? COLORS.valid : COLORS.invalid, 0.22);
    meshesOf(ghost).forEach(m => { m.visibility = target ? 0.6 : 0.3; });
    refreshSlotRings();
  }

  const pointerObs = scene.onPointerObservable.add(info => {
    if (info.type === PointerEventTypes.POINTERMOVE) updateGhost();
    if (info.type !== PointerEventTypes.POINTERTAP) return;
    const button = (info.event as PointerEvent).button;
    if (button === 2) { void select(undefined); return; }
    if (button !== 0 || !selected) return;
    updateGhost();
    if (!target) { cb.onStatus("Ici ce n'est pas un emplacement libre et assez grand : vise un cercle bleu."); return; }
    const slot = target;
    if (!placement.place(slot.id, selected.id)) return;
    cb.onStatus(`${selected.label} en chantier sur ${slot.id}…`);
    cb.onPlacedCount(placement.count, slots.length);
    void build(selected, slot, rotation);
    target = undefined;
    updateGhost();
    if (placement.count === slots.length) { cb.onStatus("Tous les emplacements sont occupés."); void select(undefined); }
  });
  disposers.push(() => scene.onPointerObservable.remove(pointerObs));

  const keyObs = scene.onKeyboardObservable.add(info => {
    if (info.type !== KeyboardEventTypes.KEYDOWN) return;
    const key = info.event.key.toLowerCase();
    if (key === "escape") void select(undefined);
    if (key === "r" && ghost) { rotation = (rotation + Math.PI / 2) % (Math.PI * 2); ghost.rotation.y = rotation; }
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
      slotIds: slots.map(s => s.id),
      meshCount: () => scene.meshes.length,
      villagerCount: () => crowd.count,
      scene,
      get crowd() { return crowd; },
      playingClips: () => scene.animationGroups.filter(g => g.isPlaying).map(g => g.name.replace(/^.*-/, "")),
    };
  }

  // --- Villageois -----------------------------------------------------------------------------
  const staticBlockers = island.meshes.filter(m => /foliage|crystals/.test(m.name));
  const crowd = new VillagerCrowd(scene, {
    ground: groundForVillagers(island.meshes),
    water: island.meshes.filter(m => /river|spring/.test(m.name)),
    center,
    roamRadius: spread + 20,
    pointsOfInterest: () => slots.map(s => new Vector3(s.x, slotY.get(s.id)!, s.z)).concat(center),
    obstacles: () => [...obstacles.values()],
    blockers: () => staticBlockers.concat(...buildingBlockers.values()),
    shadows,
  });
  disposers.push(() => crowd.dispose());
  try {
    await crowd.load(ASSET_ROOT + VILLAGER_FILE);
    if (signal.aborted) throw new DOMException("annulé", "AbortError");
    crowd.spawn(VILLAGERS.start);
  } catch (e) {
    if (signal.aborted) throw e;
    console.warn("Villageois indisponibles :", e);
  }
  cb.onVillagers(crowd.count);
  scene.onBeforeRenderObservable.add(() => crowd.update(engine.getDeltaTime() / 1000));

  refreshSlotRings();
  cb.onPlacedCount(0, slots.length);
  cb.onStatus("Choisis un bâtiment dans le menu.");
  cb.onReady();

  return {
    select: id => { void select(id); },
    clearIsland() {
      timers.forEach(t => window.clearTimeout(t));
      timers.clear();
      placed.splice(0).forEach(n => n.dispose());
      obstacles.clear();
      buildingBlockers.clear();
      crowd.invalidate();
      placement.clear();
      cb.onPlacedCount(0, slots.length);
      refreshSlotRings();
      updateGhost();
      cb.onStatus("Île vidée.");
    },
    dispose,
  };
}

