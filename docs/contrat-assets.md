# Contrat d’assets 3D

| Élément | Convention |
| --- | --- |
| Sources Blender | `art/blender/<famille>/<nom>.blend` |
| Scripts Python | `tools/art/<nom>.py` |
| Livraison | `assets/<famille>/<nom>.glb` |
| URL côté client | `/assets/<famille>/<nom>.glb` |
| Format | glTF 2.0 binaire, textures incorporées |
| Unités | 1 unité = 1 mètre, axe vertical +Z dans Blender, +Y à l’export glTF |
| Pivot | Centre de la surface jouable au niveau du sol pour une île, point d’appui pour un objet posé |
| Nommage | Minuscules ASCII et tirets pour les chemins, noms uniques et stables dans le modèle |
| Matériaux | PBR métallique/rugosité, textures couleur en sRGB et données en linéaire |

Avant l’export, appliquer la rotation et l’échelle et vérifier l’orientation en réimportant le GLB. Utiliser une racine à l’origine et regrouper uniquement les objets destinés à l’export. La première île vise au plus 45 000 triangles et 4 matériaux. Les accessoires visent au plus 2 000 triangles et 2 matériaux. Limiter les textures à 2048 × 2048 pour l’île et 1024 × 1024 pour les accessoires.

Pour la remise à Codex, indiquer la version de Blender, le nom du fichier, les dimensions en mètres, le nombre de triangles, les matériaux, la taille du GLB et la provenance des textures. Vérifier la silhouette, le pivot, les textures et l’échelle dans une scène Babylon.js en utilisant une grille métrique.

Premier chemin réservé : `/assets/islands/ile-demonstration.glb`. Le modèle procédural du client sert de scène initiale.

## Organisation du Sprint 00

Le contrat de référence est contracts/ASSET_CONTRACT.md. Claude possède art/, assets/, tools/art/ et la bible artistique. Les exports sont livrés dans assets/. Codex possède client/, server/, infrastructure/, contracts/ et tools/dev/ et intègre les GLB validés. Après le commit commun sur main, travailler sur des branches et worktrees distincts.
