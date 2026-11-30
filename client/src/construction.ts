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
  phase: "free" | "loading" | "building" | "complete";
}

export interface Construction {
  slots: readonly ConstructionSlot[];
  place(slotId: string, buildingId: string): Promise<void>;
}

export function startConstruction(
  island: AssetContainer, scene: Scene, shadows: ShadowGenerator, signal: AbortSignal,
  onChange: (construction: Construction) => void,
  inspect: (slotId: string) => void,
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
  const pending = new Map<ReturnType<typeof setTimeout>, AssetContainer>();
  signal.addEventListener("abort", () => {
    for (const [timer, model] of pending) {
      clearTimeout(timer);
      model.dispose();
    }
    pending.clear();
  }, { once: true });

  const publish = () => onChange({
    slots: anchors.map(({ id, radius, phase, buildingId }) => ({ id, radius, phase, buildingId })),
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
      finished = await LoadAssetContainerAsync("/assets/buildings/" + building.id + ".glb", scene);
      signal.throwIfAborted();
      site = await LoadAssetContainerAsync("/assets/buildings/" + building.id + "-chantier.glb", scene);
      signal.throwIfAborted();
      show(site, anchor.point, anchor.id);
      const constructionSite = site;
      const completedBuilding = finished;
      anchor.phase = "building";
      publish();
      const timer = setTimeout(() => {
        pending.delete(timer);
        for (const mesh of constructionSite.meshes) shadows.removeShadowCaster(mesh, false);
        constructionSite.removeAllFromScene();
        constructionSite.dispose();
        show(completedBuilding, anchor.point, anchor.id);
        anchor.phase = "complete";
        publish();
      }, BUILD_SECONDS * 1000);
      pending.set(timer, completedBuilding);
    } catch (error) {
      site?.dispose();
      finished?.dispose();
      anchor.phase = "free";
      anchor.buildingId = undefined;
      if (!signal.aborted) publish();
      throw error;
    }
  }

  publish();
}
