# Crédits des modèles de défense

| Fichier | Niveaux du canon | Origine | Auteur | Licence |
|---|---|---|---|---|
| canon.glb, canon-chantier.glb | 1 à 4 (+ chantier de chaque amélioration) | Modèle original Aether (tools/art/build_defenses.py) | Projet Aether | Projet |
| canon-tourelle.glb | 5 à 9 | « turret-model.zip » fourni par nils le 2026-12-01 (source/turret_model.glb, exporté par THREE.GLTFExporter) | **Inconnu : le fichier ne contient ni auteur ni licence** | **À vérifier avant toute publication** |
| canon-artillerie.glb | 10 | « Naval artillery », https://sketchfab.com/3d-models/naval-artillery-7d826a4bc0164687b520651f43f8749c | mishdanil (https://sketchfab.com/mishdanil) | CC-BY 4.0 (http://creativecommons.org/licenses/by/4.0/) |

## Mention à afficher dans le jeu (CC-BY 4.0)

« Naval artillery » par mishdanil (Sketchfab), licence CC-BY 4.0, modifié (simplifié, recentré, articulé).

## Modifications faites (tools/art/canon_niveaux/)

- canon-tourelle.glb : tourelle remise face à +Z, inscriptions militaires retirées, pièces fusionnées par partie mobile,
  26 632 → 7 998 triangles, textures 1024/512 → 256 px JPEG (couleur seule), échelle ×2 (socle ~7,9 m), nœuds
  TOURELLE / CANON_PIVOT / RECUL / RECUL_2 / MUZZLE / MUZZLE_2 et clip « tir » ajoutés. 7,0 Mo → 0,6 Mo.
- canon-artillerie.glb : petits détails retirés, 140 596 → 12 499 triangles, recentré sur l'axe du socle, posé au
  sol, échelle ×0,9 (8,3 m de haut), nœuds TOURELLE / CANON_PIVOT / RECUL / MUZZLE…MUZZLE_4 et clip « tir » ajoutés.
  6,8 Mo → 0,8 Mo.
