# PROJECT AETHER — Bible artistique (v0.1, Sylvaris)

Statut : brouillon de travail. Les valeurs marquées **[PROVISOIRE]** dépendent du futur `ASSET_CONTRACT.md` (absent du dépôt au moment de l'écriture) et doivent être confirmées avec Codex.

## 1. Promesse visuelle

Un ciel immense, des îles qui flottent, des civilisations qui ont grandi *avec* la nature. On doit pouvoir poser un screenshot du jeu sans logo et reconnaître l'univers. Ton : chaud, épique, vivant, féerique. Image mentale : une bande dessinée fantasy peinte à la main, vue à travers un grand film d'animation.

Trois mots de pilotage : **organique, élancé, lumineux**.

## 2. Style graphique

- Stylisé, peint, jamais photoréaliste. Les volumes sont lus d'abord par la **silhouette**, ensuite par la **couleur**, enfin par le détail.
- Les textures sont peintes : dégradés doux, accents de lumière chaude sur les arêtes hautes, ombres teintées de violet/vert profond (jamais de noir pur).
- Pas d'assemblage visible de primitives : toute forme principale est sculptée (bevels larges, déformation par bruit, profils courbes). Les cylindres, cubes et sphères ne servent que de point de départ.
- Pas de low-poly « facetté » : les silhouettes ont des courbes, la densité de polygones suit la courbure, pas une grille régulière.
- Éclairage de présentation : soleil chaud en haut à gauche, ciel turquoise pâle en remplissage, contre-jour doré léger.

## 3. Palette Sylvaris

| Rôle | Nom | Hex | Usage |
|---|---|---|---|
| Base sombre | Vert profond | `#254D36` | ombres, feuillage dense, mousse en creux |
| Base vivante | Vert végétal | `#6AA950` | herbe, canopées, plantes |
| Magie | Turquoise magique | `#42C9D0` | toitures, cristaux, eau, énergie |
| Pierre | Ivoire | `#EDE1BF` | murs, ruines, rocher clair |
| Précieux | Or ancien | `#D4A64E` | ornements, nervures, bannières |
| Accent floral | Violet floral | `#BA82C4` | fleurs, ombres froides, bannières |

Règles de couleur :
- Répartition cible sur une image de l'île : ~45 % verts, ~25 % pierre/ivoire et roches, ~15 % turquoise, ~10 % or, ~5 % violet.
- Le turquoise est la **seule** couleur lumineuse : cristaux, eau, toitures. Il ne doit jamais se noyer dans le vert : on l'entoure d'ivoire ou de vert profond.
- L'or est un accent (arêtes, ornements), jamais une surface large.
- Les roches ne sont pas grises : un gris-violet chaud (`#7C6F7E` ombre, `#B7A68F` lumière) les relie à l'ivoire et au violet.
- Les ombres se teintent vers `#254D36` (zones végétales) ou vers le violet (pierre).

## 4. Matériaux

Un nombre réduit de matériaux partagés, lisibles dans un navigateur :

| ID | Matériau | Surface | Remarque |
|---|---|---|---|
| `MAT_syl_grass` | Herbe peinte | rugosité 0.9, non métallique | variation par couleur de sommet (vert végétal → vert profond) |
| `MAT_syl_rock` | Roche stratifiée | rugosité 0.85 | strates horizontales visibles, mousse en haut |
| `MAT_syl_ivory` | Pierre ivoire | rugosité 0.7 | architecture, ruines |
| `MAT_syl_roof` | Toiture turquoise | rugosité 0.5 | légère brillance |
| `MAT_syl_gold` | Or ancien | métal 0.8, rugosité 0.4 | **petites surfaces uniquement** |
| `MAT_syl_crystal` | Cristal | émission turquoise | émission glTF (KHR), pas de transmission |
| `MAT_syl_bark` | Écorce | rugosité 0.9 | troncs, racines |
| `MAT_syl_leaf` | Feuillage | rugosité 0.8 | canopées, couleur de sommet |
| `MAT_syl_water` | Eau / cascade | translucide, alpha | **géométrie et ancres seulement**, shader animé par Codex |

Contraintes navigateur : un seul jeu de nodes `Principled BSDF` par matériau, pas de nodes procéduraux dans l'export. Les teintes d'écran proviennent de **couleurs de sommet** (attribut `COLOR_0`) et, pour les assets définitifs, de textures peintes cuites (baking) en 1024 px (standard) ou 2048 px (assets principaux) **[PROVISOIRE]**.

## 5. Formes et proportions

Langage de formes de Sylvaris :
- **Courbes ascendantes** : tout se dresse et s'incline légèrement vers la lumière (tours, arbres, spires).
- **Asymétrie maîtrisée** : jamais de symétrie parfaite. Un axe dominant, un contrepoint plus petit.
- **Toitures** : coques turquoise recourbées, pointes relevées comme des feuilles ou des pétales, avec un liseré doré.
- **Piliers et arches** : des fûts qui s'évasent vers le sol comme des racines et se resserrent en haut.
- **Motifs** : nervures de feuilles, spirales de fougères, pétales. Gravés en relief, pas en texture plate.
- **Intégration** : les racines traversent la pierre, la mousse monte sur les murs, les cristaux percent les fondations.

Proportions (exagérées mais cohérentes) :
- Bâtiments : hauteur ≈ 1,6 à 2,2 × la largeur (élancés). Toit ≈ 40 % de la hauteur visible.
- Arbres : le grand arbre fait 4 à 6 fois la hauteur du château.
- Rochers/cristaux : 1/3 à 1/1 de la hauteur d'une maison.
- Les personnages (futurs) mesurent environ 1/8 de la hauteur d'une maison, pour que les bâtiments restent monumentaux.

## 6. Îles flottantes : règles de composition

1. **Silhouette en trois masses** : plateau (partie jouable), falaise, partie inférieure (cône/stalactites/racines). La partie inférieure fait 0,5 à 1,2 fois la largeur en profondeur selon l'île.
2. **Plateau lisible** : une zone plane exploitable (≥ 60 % de la surface supérieure) pour la grille de construction, entourée d'un bord naturel plus haut ou plus bas que le sol de jeu, jamais de gros relief au milieu de la zone constructible.
3. **Falaises stratifiées** : bandes horizontales de 1 à 4 m, avec surplombs. La roche s'éclaircit vers le haut, s'assombrit vers le bas.
4. **Cascade** : chaque île prévoit des points d'ancrage (`ANCHOR_waterfall_xx`) à la lèvre du plateau et une bande de géométrie verticale, sans animation.
5. **Cristaux** : en grappes de 3 à 7, de hauteurs inégales, orientées vers le haut-extérieur. Jamais isolés.
6. **Lisibilité isométrique** : caméra du jeu ≈ 35° d'élévation. Aucun élément ne doit masquer la zone constructible depuis cet angle. Les éléments hauts sont repoussés vers l'arrière ou sur les bords.
7. **Trois échelles de détail** : grande forme (lisible à 200 m), moyenne (lisible à 50 m), petite (lisible en gros plan seulement).

## 7. Niveau de détail et budgets (objectifs ajustables) **[PROVISOIRE]**

| Asset | Triangles |
|---|---|
| Île principale | 30 000 – 50 000 |
| Château | 15 000 – 25 000 |
| Maison | 3 000 – 6 000 |
| Grand arbre | 4 000 – 8 000 |
| Arbre standard | 1 000 – 2 000 |
| Rocher | 200 – 800 |
| Cristal | 100 – 500 |
| Petites décorations | 100 – 1 000 |

LOD1 ≈ 50 % et LOD2 ≈ 20–25 % des triangles du LOD0 pour les assets qui en bénéficient. Les détails de silhouette restent présents jusqu'au LOD1.

## 8. Conventions techniques **[PROVISOIRE]**

- Unité : mètre. Île principale ≈ 160 m de large.
- Blender : Z haut. Export glTF : Y haut, transformations appliquées.
- Pivot des îles : centre du plateau, hauteur de la surface de jeu (y = 0).
- Pivot des bâtiments et props : centre de l'empreinte, au sol.
- Nommage : `syl_<type>_<nom>_v<NN>` (ex. `syl_island_crown_v01`), objets `SYL_...`, ancres `ANCHOR_<type>_<NN>`, emplacements `BUILD_<NN>`.
- Chaque asset livre : `.blend`, `.glb`, `.json` (métadonnées), `.png` (aperçu).

## 9. Cohérence entre royaumes

Chaque royaume réutilise la même grammaire (silhouette en trois masses, une couleur lumineuse unique, un matériau précieux, un motif récurrent) :

| Royaume | Lumineux | Précieux | Motif | Forme dominante |
|---|---|---|---|---|
| Sylvaris | turquoise | or | feuille/spirale | courbes ascendantes |
| Ignarys | orange magma | cuivre | flamme/écaille | angles tranchants, masses lourdes |
| Nivéria | bleu glace | argent | cristal/flocon | facettes élancées |
| Solarys | jaune soleil | bronze | rayons/dunes | volumes arrondis, coupoles |
| Astréa | violet astral | platine | étoile/orbite | anneaux, éléments en lévitation |

Noms provisoires. Seul Sylvaris est produit pour l'instant.

## 10. Références visuelles

Pas d'images de référence copiées. Intentions à rechercher plus tard dans un moodboard original :
- bandes dessinées fantasy peintes, architecture organique (Art nouveau, Gaudí) ;
- falaises stratifiées et arches naturelles (Zhangjiajie, Étretat, Antelope Canyon) ;
- grands arbres (baobabs, banians, séquoias) et racines aériennes ;
- jeux de cristaux réels (quartz, fluorite).

Interdit : reproduire un personnage, bâtiment, logo ou design d'une licence existante.

## 11. Checklist qualité avant livraison

Silhouette · proportions · composition · harmonie des couleurs · lisibilité isométrique · cohérence avec Sylvaris · qualité des matériaux · détail · performance. Un modèle techniquement valide mais fade n'est **pas** terminé. La validation visuelle finale est faite par le directeur créatif ; mes inspections de rendus sont des contrôles, pas une approbation.
