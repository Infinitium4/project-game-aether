import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright-core";

const url = process.env.AETHER_WEB_URL ?? "http://127.0.0.1:8080";
const channel = process.env.AETHER_BROWSER_CHANNEL || undefined;

function fixture(island) {
  const scale = island ? 10 : 4;
  const vertices = [-scale,0,-scale,-scale,0,scale,scale,0,-scale,scale,0,scale];
  const bin = Buffer.alloc(60);
  vertices.forEach((v,i)=>bin.writeFloatLE(v,i*4));
  [0,1,2,1,3,2].forEach((v,i)=>bin.writeUInt16LE(v,48+i*2));
  const roots = island ? [0,1,2] : [0];
  const nodes = [{mesh:0,translation:[0,island?-1:1,0]}];
  if (island) {
    nodes.push({name:"BUILD_01",extras:{radius:5.6}},{name:"BUILD_02",translation:[6,0,0],extras:{radius:12}});
  }
  const model={
    asset:{version:"2.0"}, scene:0, scenes:[{nodes:roots}], nodes,
    meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}],
    materials:[{doubleSided:true,pbrMetallicRoughness:{baseColorFactor:island?[0.2,0.5,0.2,1]:[0.8,0.2,0.6,1]}}],
    buffers:[{byteLength:bin.length}], bufferViews:[{buffer:0,byteLength:48},{buffer:0,byteOffset:48,byteLength:12}],
    accessors:[{bufferView:0,componentType:5126,count:4,type:"VEC3",min:[-scale,0,-scale],max:[scale,0,scale]},
      {bufferView:1,componentType:5123,count:6,type:"SCALAR"}],
  };
  const doc = JSON.stringify(model);
  const padded = Buffer.from(doc.padEnd(Math.ceil(doc.length/4)*4," "));
  const glb = Buffer.alloc(28+padded.length+bin.length);
  [0x46546c67,2,glb.length,padded.length,0x4e4f534a].forEach((v,i)=>glb.writeUInt32LE(v,i*4));
  padded.copy(glb,20);
  glb.writeUInt32LE(bin.length,20+padded.length);
  glb.writeUInt32LE(0x004e4942,24+padded.length);
  bin.copy(glb,28+padded.length);
  return glb;
}

test("le HUD restaure une construction depuis PostgreSQL", { timeout: 60_000 }, async () => {
  const browser = await chromium.launch({
    channel,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript(() => Object.defineProperty(navigator, "gpu", { value: undefined }));
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/assets/islands/ile-demonstration.glb", route =>
      route.fulfill({ contentType: "model/gltf-binary", body: fixture(true) }));
    await page.route("**/assets/buildings/*.glb", route =>
      route.fulfill({ contentType: "model/gltf-binary", body: fixture(false) }));

    await page.goto(url);
    await page.getByText(/Sauvegarde active/).waitFor();
    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByText(/WebGL 2.* triangles/).waitFor();
    await page.keyboard.press("Escape");

    const house = page.locator(".build-card").filter({ hasText: "Maison" });
    const farm = page.locator(".build-card").filter({ hasText: "Ferme" });
    const slot = page.getByRole("button", { name: /Emplacement 01/ });
    const canvas = page.locator("canvas");
    await farm.click();
    await slot.click();
    await page.getByRole("alert").getByText(/Emplacement trop petit/).waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await farm.getAttribute("aria-pressed"), "false");

    await house.click();
    await canvas.click({ button: "right" });
    assert.equal(await house.getAttribute("aria-pressed"), "false");

    await house.click();
    await slot.click();
    await page.getByRole("button", { name: /Emplacement 01, chantier/ }).waitFor();
    await page.reload();
    await page.getByText(/Sauvegarde active/).waitFor();
    await page.getByRole("button", { name: /Emplacement 01, occupé/ }).waitFor();

    const area = await canvas.boundingBox();
    assert.ok(area);
    await page.mouse.click(area.x + area.width / 2, area.y + area.height / 2);
    const dialog = page.getByRole("dialog", { name: "Maison" });
    await dialog.getByText("Terminé").waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await dialog.count(), 0);

    for (const width of [760, 390]) {
      await page.setViewportSize({ width, height: 800 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
