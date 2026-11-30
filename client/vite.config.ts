import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { ServerResponse } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const assetRoot = fileURLToPath(new URL("../assets/", import.meta.url));
const families = ["islands", "buildings", "characters", "decor", "props", "ui"];
function isAsset(family: string, name: string) {
  const pattern = family === "ui" ? /^[a-z0-9]+(?:-[a-z0-9]+)*\.png$/ : /^[a-z0-9]+(?:-[a-z0-9]+)*\.glb$/;
  return pattern.test(name);
}

function gameAssets(): Plugin {
  return {
    name: "aether-game-assets",
    configureServer(server) {
      server.middlewares.use("/assets", (request, response, next) => {
        if (request.method !== "GET" && request.method !== "HEAD") return next();
        const [, family, name, extra] = request.url?.split("?")[0].split("/") ?? [];
        if (extra !== undefined || !families.includes(family) || !isAsset(family, name)) return next();
        const path = join(assetRoot, family, name);
        const info = statSync(path, { throwIfNoEntry: false });
        if (!info?.isFile()) {
          response.statusCode = 404;
          response.end();
          return;
        }
        response.setHeader("Content-Type", family === "ui" ? "image/png" : "model/gltf-binary");
        response.setHeader("Content-Length", info.size);
        if (request.method === "HEAD") { response.end(); return; }
        const file = createReadStream(path);
        response.on("close", () => file.destroy());
        file.on("error", error => response.destroy(error));
        file.pipe(response);
      });
    },
    generateBundle() {
      for (const family of families) {
        const directory = join(assetRoot, family);
        if (!existsSync(directory)) continue;
        for (const entry of readdirSync(directory, { withFileTypes: true })) {
          if (!entry.isFile() || !isAsset(family, entry.name)) continue;
          const source = readFileSync(join(directory, entry.name));
          if (family !== "ui" && source.toString("ascii", 0, 4) !== "glTF") this.error("GLB invalide ou pointeur Git LFS : " + entry.name);
          this.emitFile({ type: "asset", fileName: "assets/" + family + "/" + entry.name, source });
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [gameAssets()],
  server: { proxy: { "/api": {
    target: "http://localhost:5080",
    configure(proxy) {
      proxy.prependListener("error", (_error, _request, response) => {
        if (response instanceof ServerResponse && !response.headersSent) {
          response.writeHead(502).end();
        }
      });
    },
  } } },
});
