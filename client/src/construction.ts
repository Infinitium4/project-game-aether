import { readIsland, remainingTime, saveBuilding } from "./islandSave";
import "@babylonjs/core/Culling/ray";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import type { Scene } from "@babylonjs/core/scene";
import { PointerEventTypes } from "@babylonjs/core/Events/pointerEvents";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import { BUILDINGS, BUILD_SECONDS } from "./proto/catalog";

export const buildingTypes = BUILDINGS.map(({ id, label, slotRadius }) => ({ id, label, slotRadius }));

export interface ConstructionSlot {
  id: string;
  radius: number;
  buildingId?: string;
  level?: number;
  phase: "free" | "loading" | "building" | "complete";
}

export interface Construction {
  slots: readonly ConstructionSlot[];
  saving: boolean;
  place(slotId: string, buildingId: string): Promise<void>;
}

export async function startConstruction(
  island: AssetContainer, scene: Scene, shadows: ShadowGenerator, signal: AbortSignal,
  onChange: (construction: Construction) => void,
  inspect: (slotId: string) => void,
  reportError: (message: string) => void,
) {
  const anchors = island.transformNodes
    .filter(node => /^BUILD_\d+$/.test(node.name))
    .map((node): ConstructionSlot & { point: Vector3 } => {
      node.computeWorldMatrix(true);
      const radius = node.metadata?.gltf?.extras?.radius;
      return { id: node.name, radius, point: node.getAbsolutePosition().clone(), phase: "free" as ConstructionSlot["phase"] };
    })
    .filter(anchor => typeof anchor.radius === "number" && Number.isFinite(anchor.radius) && anchor.radius > 0)
    .sort((a, b) => a.id.localeCompare(b.id));
  const clickable = new WeakMap<AbstractMesh, string>();
  scene.onPointerObservable.add(({event, pickInfo}) => {
    const mesh = pickInfo?.pickedMesh;
    const slot = mesh && clickable.get(mesh);
    if (event.button === 0 && slot) inspect(slot);
  }, PointerEventTypes.POINTERTAP);
  const pending = new Map<ReturnType<typeof setTimeout>, AssetContainer | undefined>();
  signal.addEventListener("abort", () => {
    for (const [timer, model] of pending) {
      clearTimeout(timer);
      model?.dispose();
    }
    pending.clear();
  }, { once: true });

  let saved: Awaited<ReturnType<typeof readIsland>>;
  try {
    saved = await readIsland(signal);
  } catch (error) {
    if (signal.aborted) return;
    throw error;
  }
  signal.throwIfAborted();

  const publish = () => onChange({
    slots: anchors.map(({ id, radius, phase, buildingId, level }) => ({ id, radius, phase, buildingId, level })),
    saving: Boolean(saved),
    place,
  });

  function show(model: AssetContainer, position: Vector3, slotId: string) {
    model.addAllToScene();
    model.createRootMesh().position.copyFrom(position);
    for (const mesh of model.meshes) {
      if (!mesh.getTotalVertices()) continue;
      mesh.receiveShadows = true;
      clickable.set(mesh, slotId);
      if (!mesh.material?.needAlphaBlendingForMesh(mesh)) shadows.addShadowCaster(mesh, false);
    }
  }

  function reveal(anchor: typeof anchors[number], finished: AssetContainer, site: AssetContainer | undefined, delay: number) {
    anchor.phase = delay > 0 ? "building" : "complete";
    if (delay === 0) {
      site?.dispose();
      show(finished, anchor.point, anchor.id);
      return;
    }
    if (site) show(site, anchor.point, anchor.id);
    const timer = setTimeout(() => {
      pending.delete(timer);
      if (site) {
        for (const mesh of site.meshes) shadows.removeShadowCaster(mesh, false);
        site.removeAllFromScene();
        site.dispose();
      }
      show(finished, anchor.point, anchor.id);
      anchor.phase = "complete";
      publish();
    }, delay);
    pending.set(timer, finished);
  }

  async function place(slotId: string, buildingId: string) {
    const anchor = anchors.find(slot => slot.id === slotId);
    const building = buildingTypes.find(item => item.id === buildingId);
    if (!anchor || !building || anchor.phase !== "free" || anchor.radius < building.slotRadius) {
      throw new Error("Cet emplacement est occupé ou trop petit.");
    }
    anchor.phase = "loading";
    anchor.buildingId = buildingId;
    publish();
    let finished: AssetContainer | undefined;
    let site: AssetContainer | undefined;
    try {
      finished = await LoadAssetContainerAsync("/assets/buildings/" + buildingId + ".glb", scene);
      signal.throwIfAborted();
      site = await LoadAssetContainerAsync("/assets/buildings/" + buildingId + "-chantier.glb", scene);
      signal.throwIfAborted();
      const confirmation = saved ? await saveBuilding(slotId, buildingId, signal) : undefined;
      signal.throwIfAborted();
      anchor.level = confirmation?.building.level ?? 1;
      reveal(anchor, finished, site, confirmation ?
        remainingTime(confirmation.building, confirmation.serverTime) : BUILD_SECONDS * 1000);
      publish();
    } catch (error) {
      site?.dispose();
      finished?.dispose();
      anchor.phase = "free";
      anchor.buildingId = undefined;
      if (!signal.aborted) publish();
      throw error;
    }
  }

  const restored = saved?.buildings.flatMap(building => {
    const anchor = anchors.find(slot => slot.id === building.slotId);
    if (!anchor) return [];
    anchor.buildingId = building.buildingId;
    anchor.level = building.level;
    anchor.phase = "loading";
    return [{ anchor, building }];
  }) ?? [];
  const restoredAt = performance.now();
  publish();

  for (const {anchor, building} of restored) {
    void (async () => {
      let finished: AssetContainer | undefined;
      let site: AssetContainer | undefined;
      const delay = () => Math.max(0, remainingTime(building, saved!.serverTime) - (performance.now() - restoredAt));
      try {
        finished = await LoadAssetContainerAsync("/assets/buildings/" + building.buildingId + ".glb", scene);
        signal.throwIfAborted();
        if (delay() > 0) {
          site = await LoadAssetContainerAsync("/assets/buildings/" + building.buildingId + "-chantier.glb", scene);
          signal.throwIfAborted();
        }
        reveal(anchor, finished, site, delay());
      } catch {
        site?.dispose();
        finished?.dispose();
        if (signal.aborted) return;
        anchor.phase = delay() > 0 ? "building" : "complete";
        if (anchor.phase === "building") {
          const timer = setTimeout(() => {
            pending.delete(timer);
            anchor.phase = "complete";
            publish();
          }, delay());
          pending.set(timer, undefined);
        }
        reportError("Un bâtiment sauvegardé ne peut pas être affiché. Son emplacement reste occupé.");
      }
      publish();
    })();
  }
}
