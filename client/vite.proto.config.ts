// Configuration Vite du prototype de construction (séparée de vite.config.ts).
// Elle sert les GLB d'art locaux (art/exports, non versionnés) sous /proto-assets/.
import { defineConfig, type Plugin } from "vite";
import fs from "node:fs";
import path from "node:path";

const ISLAND = path.join("ile-a-travail", "ile-a-texturee.glb");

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

/** Cherche le dossier art/exports qui contient l'île A, en remontant depuis client/. */
function findArtExports(): string | undefined {
  const fromEnv = process.env.AETHER_ART_DIR;
  if (fromEnv && isRealGlb(path.join(fromEnv, ISLAND))) return path.resolve(fromEnv);
  let dir = path.resolve(__dirname);
  for (let i = 0; i < 6; i++) {
    const candidate = path.join(dir, "art", "exports");
    if (isRealGlb(path.join(candidate, ISLAND))) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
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
      if (root) server.config.logger.info(`  Assets du prototype : ${root}`);
      else server.config.logger.warn("  Assets du prototype introuvables : art/exports/ile-a-travail/ile-a-texturee.glb");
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
  };
}

export default defineConfig({
  plugins: [protoAssets()],
  server: { port: 5174, open: "/proto.html" },
  // Analyse proto.html dès le démarrage : sinon Vite découvre les modules Babylon en cours de
  // route, les ré-optimise, et un onglet déjà ouvert reçoit du HTML à la place des shaders.
  optimizeDeps: { entries: ["proto.html"] },
});
