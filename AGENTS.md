# PROJECT AETHER — Codex

Codex développe le client React/Babylon.js et le serveur .NET ainsi que l'intégration Docker Compose/Caddy. Claude Code prépare les sources Blender et les scripts Python d'export. Le contrat commun est dans [contracts/ASSET_CONTRACT.md](contracts/ASSET_CONTRACT.md).

Garde les règles de jeu et la persistance côté serveur lorsque ces fonctions sont introduites. Nettoie moteurs, scènes et écouteurs Babylon à chaque démontage du composant React. Vérifie les changements client avec `npm.cmd run build --prefix client` et les changements serveur avec `dotnet build server/Aether.Api.csproj`. Pour une modification de la pile, vérifie aussi `docker compose config --quiet` et les routes de santé après démarrage.

Coordonne les changements de format avec Claude Code dans le contrat. Demande l’autorisation avant une installation système ou une modification distante.

## Organisation du Sprint 00

Le contrat de référence est contracts/ASSET_CONTRACT.md. Claude possède art/, assets/, tools/art/ et la bible artistique. Les exports sont livrés dans assets/. Codex possède client/, server/, infrastructure/, contracts/ et tools/dev/ et intègre les GLB validés. Après le commit commun sur main, travailler sur des branches et worktrees distincts.
