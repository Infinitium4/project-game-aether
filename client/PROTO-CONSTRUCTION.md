# Prototype de construction (branche proto/construction)

Prototype local et jetable pour tester la pose de bâtiments sur l'île A.
Pas de ressources, pas de serveur, pas de sauvegarde.

## Lancer (Windows)

1. Ouvrir un terminal dans `client/`.
2. `npm.cmd install` (une seule fois).
3. `npm.cmd run proto` : le navigateur s'ouvre sur http://localhost:5174/proto.html.
4. `Ctrl+C` dans le terminal pour arrêter.

Les modèles sont lus dans `art/exports/` (île : `ile-a-travail/ile-a-texturee.glb`, bâtiments : `batiments/`).
Le serveur les cherche en remontant depuis `client/`. Sinon, définir `AETHER_ART_DIR` vers ce dossier `art/exports`.

## Commandes de jeu

- Choisir un bâtiment dans le menu, viser un cercle bleu, clic gauche pour construire.
- `R` tourne le bâtiment de 90°, `Échap` ou clic droit annule.
- Clic gauche glissé : tourner la vue. Clic droit glissé : déplacer. Molette : zoom.

## Fichiers

- `proto.html`, `vite.proto.config.ts` : page et serveur dédiés (port 5174), séparés du client principal.
- `src/proto/catalog.ts` : liste des bâtiments.
- `src/proto/placement.ts` : règles (un bâtiment par emplacement BUILD_xx, aimantation).
- `src/proto/buildScene.ts` : scène Babylon (île, caméra, fantôme, chantier puis bâtiment fini).
- `src/proto/villagers.ts` : villageois animés (personnages/villageois-base-jeu.glb, clips idle et walk) qui se promènent : 10 au départ, +2 par maison terminée, 26 au plus. Ils contournent bâtiments, arbres, cristaux, rivière et pics.
- `src/proto/main.tsx`, `src/proto/proto.css` : interface.
- `tests/placement.test.ts` : `npm.cmd run test:proto` (Node 22.18 ou plus récent).
