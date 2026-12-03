// Configuration Vite du jeu : le prototype de construction (île, grille, port, villageois) est
// la page principale. Deux sources de modèles :
//  - /proto-assets/ : exports de travail de art/exports (non versionnés), utilisés par le jeu ;
//  - /assets/ : livraisons versionnées de assets/<famille>/ (contrat d'assets, Git LFS).
// /api est relayé vers l'API .NET (sauvegarde de l'île).
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import fs from "node:fs";
import { ServerResponse } from "node:http";
import path, { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const ISLANDS = [path.join("ile-a-travail", "ile-a-v2.glb"), path.join("ile-a-travail", "ile-a-texturee.glb")];

/** Vrai si le fichier commence par l'en-tête binaire glTF (et n'est pas un pointeur Git LFS). */
function isRealGlb(file: string) {
  try {
    const fd = fs.openSync(file, "r");
    const magic = Buffer.alloc(4);
    fs.readSync(fd, magic, 0, 4, 0);
    fs.closeSync(fd);
    return magic.toString("latin1") === "glTF";
  } catch {
    return false;
  }
}

/** Vrai si ce dossier art/exports contient une des îles A. */
function hasIsland(exportsDir: string) {
  return ISLANDS.some(island => isRealGlb(path.join(exportsDir, island)));
}

/**
 * Cherche le dossier art/exports (non versionné) en remontant depuis client/. À chaque niveau, on
 * regarde aussi les dossiers voisins : une copie de travail placée à côté du dépôt principal
 * (ex. aether-codex à côté de project-game-aether) retrouve ainsi les modèles sans les copier.
 */
function findArtExports(): string | undefined {
  const fromEnv = process.env.AETHER_ART_DIR;
  if (fromEnv && hasIsland(fromEnv)) return path.resolve(fromEnv);
  let dir = path.resolve(__dirname);
  for (let i = 0; i < 6; i++) {
    const candidate = path.join(dir, "art", "exports");
    if (hasIsland(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    for (const sibling of fs.readdirSync(parent, { withFileTypes: true })) {
      if (!sibling.isDirectory() || path.join(parent, sibling.name) === dir) continue;
      const near = path.join(parent, sibling.name, "art", "exports");
      if (hasIsland(near)) return near;
    }
    dir = parent;
  }
  return undefined;
}

function protoAssets(): Plugin {
  const root = findArtExports();
  return {
    name: "aether-proto-assets",
    configureServer(server) {
      // Pas de cache navigateur pendant le prototype : évite qu'un onglet garde des modules périmés.
      server.middlewares.use((_req, res, next) => {
        const setHeader = res.setHeader.bind(res);
        res.setHeader = (name: string, value: number | string | readonly string[]) =>
          setHeader(name, name.toLowerCase() === "cache-control" ? "no-store" : value);
        res.setHeader("Cache-Control", "no-store");
        next();
      });
      if (root) server.config.logger.info(`  Modèles 3D (art/exports) : ${root}`);
      else server.config.logger.warn("  Modèles introuvables : art/exports/ile-a-travail/ile-a-v2.glb (ou AETHER_ART_DIR)");
      server.middlewares.use("/proto-assets", (req, res) => {
        const rel = decodeURIComponent((req.url ?? "").split("?")[0]);
        const listed = /^\/__(?:list\/)?([\w-]+)\.json$/.exec(rel);
        if (listed) {
          // Liste des GLB d'un dossier de art/exports/ (ex. /__decor.json, /__list/port.json).
          const sub = listed[1];
          const dir = root ? path.join(root, sub) : "";
          const files = dir && fs.existsSync(dir)
            ? fs.readdirSync(dir).filter(f => f.endsWith(".glb") && isRealGlb(path.join(dir, f))).sort().map(f => `${sub}/${f}`)
            : [];
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(files));
          return;
        }
        const file = root ? path.resolve(root, "." + rel) : "";
        if (!root || !file.startsWith(root + path.sep) || !file.endsWith(".glb") || !isRealGlb(file)) {
          res.statusCode = 404;
          res.end("introuvable");
          return;
        }
        res.setHeader("Content-Type", "model/gltf-binary");
        fs.createReadStream(file).pipe(res);
      });
    },
    // Build de production : copie les GLB de art/exports dans dist/proto-assets/ et écrit les listes
    // (__decor.json, __list/<dossier>.json) que le serveur de dev calcule à la volée.
    writeBundle(options) {
      if (!root) { this.warn("art/exports introuvable : le jeu de production n'aura pas ses modèles."); return; }
      const out = path.join(options.dir ?? "dist", "proto-assets");
      const listDir = path.join(out, "__list");
      fs.mkdirSync(listDir, { recursive: true });
      let copied = 0;
      for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const files = fs.readdirSync(path.join(root, entry.name))
          .filter(f => f.endsWith(".glb") && isRealGlb(path.join(root, entry.name, f))).sort();
        fs.mkdirSync(path.join(out, entry.name), { recursive: true });
        for (const f of files) { fs.copyFileSync(path.join(root, entry.name, f), path.join(out, entry.name, f)); copied++; }
        const listing = JSON.stringify(files.map(f => `${entry.name}/${f}`));
        fs.writeFileSync(path.join(listDir, `${entry.name}.json`), listing);
        fs.writeFileSync(path.join(out, `__${entry.name}.json`), listing);
      }
      this.info?.(`proto-assets : ${copied} modèles copiés`);
    },
  };
}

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
  plugins: [protoAssets(), gameAssets()],
  server: {
    port: 5173,
    open: "/",
    proxy: { "/api": {
      target: "http://localhost:5080",
      configure(proxy) {
        proxy.prependListener("error", (_error, _request, response) => {
          if (response instanceof ServerResponse && !response.headersSent) {
            response.writeHead(502).end();
          }
        });
      },
    } },
  },
  // Analyse index.html dès le démarrage : sinon Vite découvre les modules Babylon en cours de
  // route, les ré-optimise, et un onglet déjà ouvert reçoit du HTML à la place des shaders.
  optimizeDeps: { entries: ["index.html"] },
});
