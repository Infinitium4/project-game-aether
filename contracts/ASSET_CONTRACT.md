# Livraison artistique v1

Claude livre `assets/<family>/<id>.glb` et le manifeste adjacent `<id>.json` conforme à asset.schema.json. Premier couple attendu dans assets/islands sous le nom ile-demonstration. Le visualiseur accepte directement le GLB local. Pour intégrer un export validé à la scène, Codex copie le GLB dans client/public/assets en conservant famille et nom. Les sources restent dans art/blender et les nouveaux scripts dans tools/art.

GLB 2 autonome, textures incorporées, PBR métallique/rugosité. Unité métrique, +Z dans Blender, +Y dans glTF. Appliquer rotation et échelle. Placer l’origine au centre de la surface jouable pour une île et au point d’appui pour un accessoire. Respecter un plafond de 45 000 triangles, quatre matériaux et 2048 px pour une île, 2 000 triangles, deux matériaux et 1024 px pour un accessoire. Inspecter couleurs, pivot et silhouette après réimport.

Exemple de manifeste

```json
{"version":1,"family":"islands","id":"ile-demonstration","triangles":12500,"materials":3,"blender":"5.3.0","credits":"Modèle et textures originaux"}
```

## Vérifier un manifeste

Depuis la racine, installer les dépendances avec `npm ci --prefix tools/dev`, puis exécuter `node tools/dev/validate-assets.mjs assets/islands/ile-demonstration.json`. Le contrôle porte sur les valeurs déclarées dans le JSON. Mesurer séparément le GLB dans Blender et dans le visualiseur.

Depuis la racine, la commande `node tools/dev/check-deliveries.mjs` vérifie chaque paire GLB/JSON, le chemin, la structure glTF et la concordance des nombres de triangles et de matériaux. Elle est exécutée en intégration continue. Le cadrage, le pivot et la qualité visuelle restent à inspecter dans le visualiseur.

## Comparaison des îles du Sprint 01

La cible artistique du modèle principal est de 40 000 triangles, avec un plafond de 45 000 pour la livraison. Les prototypes peuvent utiliser uniquement COLOR_0. Incorporer les textures employées dans le GLB. Indiquer la version effective de Blender ou de bpy dans le manifeste. Conserver les LOD de travail, la calibration et les métadonnées supplémentaires sous art/. Comparer les trois propositions au même cadrage avant la sélection et mesurer ensuite la version retenue en navigateur.