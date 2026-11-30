import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { SceneInstrumentation } from "@babylonjs/core/Instrumentation/sceneInstrumentation";
import { WebGPUEngine } from "@babylonjs/core/Engines/webgpuEngine";
import { Engine } from "@babylonjs/core/Engines/engine";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { Scene } from "@babylonjs/core/scene";

export async function createIslandScene(host: HTMLElement, file: File | undefined, report: (s: string) => void, signal: AbortSignal) {
  let canvas = document.createElement("canvas");
  host.replaceChildren(canvas);
  let engine: WebGPUEngine | Engine | undefined;
  if (await WebGPUEngine.IsSupportedAsync) {
    const gpu = new WebGPUEngine(canvas);
    try { await gpu.initAsync(); engine = gpu; }
    catch { gpu.dispose(); canvas = document.createElement("canvas"); if (!signal.aborted) host.replaceChildren(canvas); }
  }
  if (signal.aborted) { engine?.dispose(); return; }
  if (!engine) {
    const gl = canvas.getContext("webgl2", { antialias: true, stencil: true });
    if (!gl) throw new Error("WebGL 2 indisponible");
    engine = new Engine(gl, true);
  }
  try {
    const scene = new Scene(engine);
    scene.clearColor = new Color4(0.42, 0.67, 0.76, 1);
    const camera = new ArcRotateCamera("archipel", -Math.PI / 3, 1.08, 22, Vector3.Zero(), scene);
    camera.lowerRadiusLimit = 9;
    camera.upperRadiusLimit = 35;
    camera.attachControl(canvas, true);
    const light = new HemisphericLight("ciel", new Vector3(1, 2, 1), scene);
    light.intensity = 0.95;

    function layer(name: string, top: number, bottom: number, height: number, y: number, color: string) {
      const mesh = CreateCylinder(name, {
        diameterTop: top, diameterBottom: bottom, height, tessellation: 8,
      }, scene);
      const material = new StandardMaterial(name, scene);
      material.diffuseColor = Color3.FromHexString(color);
      material.specularColor = Color3.Black();
      mesh.material = material;
      mesh.position.y = y;
    }

    layer("roche", 11, 1.6, 4.6, -2.65, "#6B5359");
    layer("plateau", 10.6, 11, 0.6, -0.3, "#648E53");
    layer("tour", 1.45, 1.8, 2.1, 1.05, "#E0B982");
    layer("toit", 0, 1.9, 1.25, 2.725, "#A64D44");

    const previewMeshes = scene.meshes.slice();
    async function loadIsland() {
      const response = file ? new Response(file) : await fetch("/assets/islands/ile-demonstration.glb");
      if (!response.ok || response.headers.get("content-type")?.includes("text/html")) return;
      const data = new Uint8Array(await response.arrayBuffer());
      if (scene.isDisposed) return;
      await import("@babylonjs/loaders/glTF");
      if (scene.isDisposed) return;
      const island = await LoadAssetContainerAsync(data, scene, { pluginExtension: ".glb" });
      if (scene.isDisposed || island.meshes.length === 0) {
        island.dispose();
        return;
      }
      island.addAllToScene();
      if (file) {
        const bounds = scene.getWorldExtends(mesh => island.meshes.includes(mesh));
        camera.setTarget(bounds.max.add(bounds.min).scale(0.5));
        const size = Math.max(0.1, bounds.max.subtract(bounds.min).length());
        camera.lowerRadiusLimit = size / 10;
        camera.upperRadiusLimit = size * 5;
        camera.radius = size * 1.5;
      }
      previewMeshes.forEach(mesh => mesh.dispose(false, true));
    }
    void loadIsland().catch(error => {
      if (!scene.isDisposed) host.dispatchEvent(new CustomEvent("asseterror", {detail: String(error)}));
    });

    const resize = () => engine.resize();
    window.addEventListener("resize", resize);
    const metrics = new SceneInstrumentation(scene);
    let last = 0;
    engine.runRenderLoop(() => {
      scene.render();
      if (performance.now() - last < 500) return;
      last = performance.now();
      report(`${engine.isWebGPU ? "WebGPU" : "WebGL 2"} · ${Math.round(engine.getFps())} FPS · ${Math.floor(scene.getActiveIndices()/3)} triangles · ${metrics.drawCallsCounter.current} draw calls`);
    });
    signal.addEventListener("abort", () => {
      metrics.dispose();
      window.removeEventListener("resize", resize);
      engine.dispose();
    }, {once:true});
  } catch (error) {
    engine.dispose();
    throw error;
  }
}


