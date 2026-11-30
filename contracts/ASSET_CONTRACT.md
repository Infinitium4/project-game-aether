# Contrat de livraison artistique

Chaque livraison contient `assets/<famille>/<id>.glb` et le manifeste adjacent `<id>.json` validé par [le schéma](asset.schema.json). La première île se nomme `assets/islands/ile-demonstration.glb`. Pour les variantes chantier, livrer une paire distincte avec le suffixe `-chantier`. Les sources, la calibration et les exports de travail restent sous `art/`.

| Famille | Triangles maximum | Matériaux maximum | Texture par dimension |
| --- | ---: | ---: | ---: |
| `islands` (île du joueur) | 45 000 | 4 | 2048 px |
| `buildings` (bâtiments et chantiers) | 8 000 | 2 | 1024 px |
| `characters` (personnages de jeu) | 10 000 | 2 | 1024 px |
| `decor` (îles de décor) | 5 000 | 4 | 1024 px |
| `props` (accessoires) | 2 000 | 2 | 1024 px |

GLB 2 autonome, PBR métallique/rugosité, textures incorporées. Les prototypes peuvent utiliser les couleurs de sommet. Pour les livraisons jouables de l’île A, utiliser la version texturée. Une unité représente un mètre. Blender utilise +Z en haut et glTF +Y. Appliquer les transformations avant export.

- Îles du joueur. Pivot au centre du plateau à hauteur du sol. Les nœuds `BUILD_xx` portent un rayon en mètres dans `extras.radius`. Garder les ancres de cascade et de tour.
- Bâtiments. Pivot au sol. La façade regarde -Y dans Blender, soit +Z dans glTF avec l’export standard. Un chantier partage le pivot et l’orientation du bâtiment terminé.
- Personnages. Pivot entre les pieds. Fournir un maillage skinné et les clips nommés `idle` et `walk`. L’exemple de villageois utilise 18 os et 30 i/s.
- Îles de décor. Pivot stable. Les ancres de construction sont réservées aux îles du joueur.

Exemple de manifeste

```json
{"version":1,"family":"islands","id":"ile-demonstration","triangles":42155,"materials":4,"blender":"5.3.0","credits":"Modèle et textures originaux"}
```

Inscrire les nombres mesurés et la version Blender ou bpy qui a produit le GLB. Depuis la racine, lancer `npm ci --prefix tools/dev`, puis `node tools/dev/check-deliveries.mjs`. Le contrôle compare les budgets déclarés aux mesures du fichier, vérifie les paires et contrôle le squelette et les clips des personnages. Dans Blender et Babylon, vérifier également les dimensions des textures, le pivot, l’orientation, les matériaux et la lisibilité à la distance de jeu.
