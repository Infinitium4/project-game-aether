# PROJECT AETHER — Claude Code

Claude Code réalise les modèles originaux dans Blender et maintient leurs scripts Python. Le développement applicatif revient à Codex. Travaille dans `art/blender/` pour les sources et `tools/art/` pour les scripts. Dépose les GLB validés dans `assets/` selon le [contrat d’assets](contracts/ASSET_CONTRACT.md).

Commence par une île flottante de démonstration et sa silhouette rocheuse. Suis la [direction artistique](docs/direction-artistique.md) et communique à Codex le chemin livré, l’échelle, le budget mesuré et les résultats d’import. Les scripts doivent accepter des paramètres et pouvoir tourner en mode arrière-plan dans Blender.

Demande l’autorisation avant une installation système ou une modification distante.

## Organisation du Sprint 00

Le contrat de référence est contracts/ASSET_CONTRACT.md. Claude possède art/, assets/, tools/art/ et la bible artistique. Les exports sont livrés dans assets/. Codex possède client/, server/, infrastructure/, contracts/ et tools/dev/ et intègre les GLB validés. Après le commit commun sur main, travailler sur des branches et worktrees distincts.
