import validator from "gltf-validator";
import { glob, readFile } from "node:fs/promises";
import { basename, dirname, extname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { validate } from "./validate-assets.mjs";

export async function inspectGlb(bytes, manifest) {
  const report = await validator.validateBytes(bytes, {
    format: "glb",
    externalResourceFunction: async uri => { throw new Error("Ressource externe : " + uri); },
  });
  if (report.issues.numErrors) {
    throw new Error(report.issues.messages.filter(issue => issue.severity === 0)
      .map(issue => issue.code + " " + issue.pointer + " " + issue.message).join("\n"));
  }
  const { totalTriangleCount, materialCount } = report.info;
  if (totalTriangleCount !== manifest.triangles || materialCount !== manifest.materials) {
    throw new Error(`GLB : ${totalTriangleCount} triangles et ${materialCount} matériaux ; manifeste : ${manifest.triangles} et ${manifest.materials}`);
  }
}

export async function checkDeliveries(root) {
  const stems = new Set();
  for await (const path of glob("**/*", {cwd: root})) {
    if ([".json", ".glb"].includes(extname(path))) stems.add(path.slice(0, -extname(path).length));
  }
  for (const stem of [...stems].sort()) {
    try {
      const manifest = JSON.parse(await readFile(join(root, stem + ".json"), "utf8"));
      if (!validate(manifest)) throw new Error(JSON.stringify(validate.errors));
      if (dirname(stem) !== manifest.family || basename(stem) !== manifest.id) {
        throw new Error("Le chemin doit correspondre à la famille et à l’identifiant.");
      }
      await inspectGlb(await readFile(join(root, stem + ".glb")), manifest);
    } catch (error) {
      throw new Error(stem + ": " + (error.message ?? error));
    }
  }
  return stems.size;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL("../../assets/", import.meta.url));
  try { console.log(relative(process.cwd(), root), "— livraisons validées :", await checkDeliveries(root)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
