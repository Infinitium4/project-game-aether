# PROJECT AETHER

Prototype de jeu de royaumes dans un archipel céleste. Les joueurs observent et développent des îles flottantes habitées par des royaumes indépendants. Le premier écran permet d'explorer une île avec la souris.

## Démarrage

Prérequis frontend : Node.js 24 et npm. Depuis la racine :

```powershell
npm.cmd ci --prefix client
npm.cmd run dev --prefix client
```

Ouvrir http://localhost:5173. Pour lancer toute la pile, démarrer Docker Desktop puis exécuter :

```powershell
docker compose up --build
```

Ouvrir http://localhost:8080. Caddy sert le frontend et relaie l'API. `/api/health` vérifie le processus et `/api/ready` exécute une requête PostgreSQL. Le volume `postgres-data` conserve les données.

## Documentation

- [Architecture et exploitation locale](docs/ARCHITECTURE.md)
- [Direction artistique](docs/direction-artistique.md)
- [Contrat d’assets Blender → Babylon.js](docs/contrat-assets.md)
- [Travail de Codex](AGENTS.md)
- [Travail de Claude Code](CLAUDE.md)

## Sprint 00

Le contrat de livraison est dans contracts/ASSET_CONTRACT.md et son schéma dans contracts/asset.schema.json. Le visualiseur ouvre un GLB local. Les documents GAME_DESIGN.md, ARCHITECTURE.md, ROADMAP.md, PERFORMANCE.md et DEPLOYMENT.md sont dans docs/.
