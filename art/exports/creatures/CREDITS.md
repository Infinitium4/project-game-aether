# Créatures de la Dragonnerie — provenance

## Œufs (oeuf-dragon-rouge.glb, oeuf-dragon-vert.glb)
Modèles originaux faits pour le projet (tools/art/build_dragonnerie.py, tools/art/aether/dragonnerie.py).
Aucun maillage ni texture importé.

## Dragons (dragon-rouge.glb, dragon-vert.glb)
- Source : fichiers fournis par Nils le 2026-12-01 (`baldurs-gate-da2-red-dragon.zip`,
  `baldurs-gate-da2-green-dragon.zip`, contenant `reddrag-textured.glb` et `grendrag-textured.glb`).
- Licence : **libres de droits d'après Nils** ; le jeu n'est pas destiné à être vendu.
- Aucun fichier de licence, aucun nom d'auteur ni métadonnée d'auteur dans les archives ou les GLB.
- À noter pour plus tard : les noms internes des animations d'origine (`aizagor1_01`, `baragoth_01`,
  `reddragon_*`, `grendrag_*`) et les noms des fichiers évoquent le jeu *Baldur's Gate: Dark Alliance II*.
  Si le jeu devait un jour être publié, vérifier la licence ou remplacer ces deux dragons par des
  modèles originaux (le code n'a rien à changer : même nom de fichier et mêmes noms de clips).
- Transformations (tools/art/build_dragons.py) : modèle redressé, échelle 0,024 (1 unité = 1 m),
  pivot au sol, ombrage lisse (sommets divisés par 3), 8 clips gardés et renommés (idle, marche, vol,
  vol_surplace, decollage, atterrissage, attaque, rugir), texture en JPEG 512 px, objet parasite retiré.
  Poids : environ 0,95 Mo par dragon (6 à 8 Mo à l'origine), 5 400 à 6 600 triangles, 57-58 os.

## Icônes HUD (client/src/hud/icons/dragon-rouge.png, dragon-vert.png)
Rendues dans Blender depuis les GLB ci-dessus (tools/art/render_creature_icons.py) : même provenance.
