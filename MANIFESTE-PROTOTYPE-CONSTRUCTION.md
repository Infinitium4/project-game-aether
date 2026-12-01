# Manifeste : prototype de construction sur l'île A

> **Depuis la fusion avec le travail de Codex (branche `fusion/proto-codex`)**, le prototype est la page principale du jeu : `npm.cmd run dev --prefix client`, puis http://localhost:5173 (l’ancien `proto.html` sur le port 5174 n’existe plus ; `?ile=…` marche toujours sur la nouvelle adresse). Les bâtiments sont sauvegardés par l’API .NET quand elle tourne. Voir `PROJECT_STATUS.md`.

Branche : `proto/construction` · date : 30 novembre 2026 · demandé par nils

Ce document dit ce qui a été fait dans ce prototype, ce qui marche, ce qui ne marche pas encore
et comment le lancer. C'est un **prototype local et jetable** : pas de ressources, pas de serveur,
pas de sauvegarde.

## Ce qui a été fait

1. **L'île A s'affiche dans le jeu** (`ile-a-texturee.glb`), avec ses textures, une lumière de
   soleil et des ombres sous les bâtiments.
2. **Caméra de jeu en vue plongeante**, cadrée sur le quartier constructible. On peut tourner,
   se déplacer et zoomer, dans des limites qui empêchent de passer sous l'île ou de la perdre de vue.
3. **Menu de construction** en bas de l'écran : Maison, Ferme, Mine de cristal, Port aérien, Hôtel de ville.
4. **Fantôme du bâtiment** qui suit la souris. Il s'aimante sur l'emplacement libre le plus proche
   (anneau vert), ou devient rouge et transparent hors d'un emplacement. `R` le tourne de 90°.
5. **Placement** : un clic pose le bâtiment sur un des 8 emplacements `BUILD_01` à `BUILD_08`
   lus dans le GLB de l'île. Un seul bâtiment par emplacement. Le bâtiment apparaît d'abord en
   **chantier** (échafaudage), puis terminé au bout de 3 secondes. Bouton « Vider l'île ».
6. **Villageois animés** (`villageois-base-jeu.glb`, clips `walk` et `idle`) : 10 au départ,
   2 de plus à chaque maison terminée, 26 au maximum. Ils se promènent, s'arrêtent, vont voir
   les emplacements et les bâtiments. Chacun a son propre squelette et un rythme un peu différent.
7. **Déplacement des villageois sur le sol** : ils suivent le relief et contournent bâtiments,
   arbres, cristaux, rivière et pics rocheux. Un villageois recouvert par un nouveau bâtiment est
   poussé à côté.
8. **Décor** : ciel en dégradé avec halo de soleil, l'île flotte au-dessus d'une **mer de nuages
   animée** (elle glisse et se déforme lentement) qui se fond dans l'horizon, et une vingtaine de
   nuages qui dérivent autour et sous l'île sans gêner la construction.
9. **Îles lointaines** : 18 îles réparties sur trois anneaux (environ 380, 650 et 1 000 m), à
   différentes hauteurs, tailles et rotations, qui tournent et flottent très lentement et
   s'estompent dans la brume. Elles utilisent les 5 îles de décor de `art/exports/decor/`
   (arbre géant, falaises et arche, cascade, îlot de cristaux, îlot à tour), agrandies selon la
   distance. Tout GLB ajouté dans ce dossier est pris en compte automatiquement. Sans ce dossier,
   le prototype utilise des copies réduites de l'île A et des îlots provisoires construits dans le code.

10. **Emplacements de tailles différentes** : chaque ancre `BUILD_xx` peut avoir son propre rayon
    (`extras.radius` dans Blender). Chaque bâtiment demande un rayon minimum (maison 5 m,
    mine 8 m, ferme 9 m, hôtel de ville 11 m, réglable dans `catalog.ts`) : le fantôme ne
    s'aimante que sur les emplacements assez grands, les autres s'affichent en gris. Si l'île n'a
    aucun emplacement assez grand pour un bâtiment, il est accepté partout et déborde.
11. **Changer d'île sans toucher au code** : ajouter `?ile=chemin/vers/ile.glb` à l'adresse
    (chemin relatif à `art/exports/`), par exemple
    `http://localhost:5174/proto.html?ile=ile-a-grande/ile-a-grande.glb`. La caméra, la zone de
    déplacement, la promenade des villageois, la mer de nuages et les îles lointaines s'adaptent à
    la taille de l'île. Pour changer l'île par défaut : `ISLAND_FILE` dans `catalog.ts`.

12. **Port aérien et bateaux volants** : nouveau bâtiment « Port aérien » dans le menu. Il se
    tourne tout seul vers l'extérieur de l'île. Ses points d'amarrage sont les nœuds `DOCK_01`,
    `DOCK_02`… du modèle. Des bateaux volants arrivent de loin en ralentissant, restent amarrés
    12 à 22 s en se balançant, puis repartent en virant et en prenant de l'altitude ; un nouveau
    bateau arrive quelques secondes plus tard. Les vrais modèles du fil artistique sont utilisés :
    `art/exports/port/port.glb` et `port-chantier.glb`, et des bateaux attitrés par quai, qui
    viennent à tour de rôle (`DOCK_01` : bateau pirate de nils, galion, pirate sombre ; `DOCK_02` :
    caravelle ; `DOCK_03` : planeur ; réglable dans `SHIPS_BY_DOCK` de `catalog.ts`). Le bateau se place pour que son ancre de proue (`ANCHOR_mooring`) touche le
    point d'amarrage, et les bateaux arrivent parallèles, par l'avant du port. Les animations
    `idle` du port et des bateaux tournent en boucle. Si ces fichiers manquent, un port et un
    bateau provisoires construits dans le code les remplacent.

13. **Grille de construction (façon Clash of Clans)** : en mode construction, un quadrillage de
    cases de 3 m s'affiche sur l'île. Chaque bâtiment occupe un carré de cases (maison 4×4,
    ferme 6×6, mine 7×7, hôtel de ville 8×8, réglable par `cells` dans `catalog.ts`) et se cale
    sur la grille. Rectangle vert = possible ; rouge = refusé, avec la raison : il touche un autre
    bâtiment, trop près du bord (1 case de marge, `GRID_BORDER`), ou un pic rocheux est dans le
    chemin. Arbres, buissons et cristaux au sol ne bloquent pas. Deux bâtiments peuvent se toucher
    bord à bord. Le port aérien reste aimanté à son emplacement au bord (BUILD_PORT de l'île v2,
    quais tournés vers le vide d'après `dir_vide_x/y`). Île v2 :
    `proto.html?ile=ile-a-travail/ile-a-v2.glb`.
14. **Vie du village** (`life.ts`) : 4 villageois au départ, +3 par maison (40 au plus). Chacun
    a une maison (3 habitants par maison), où il rentre de temps en temps (il disparaît à la porte
    puis ressort), et la plupart ont un métier : fermiers (3 par ferme : récoltent penchés vers le
    sol ou arrosent avec un arrosoir, puis rapportent un panier à l'hôtel de ville), mineurs
    (2 par mine : entrent dans la mine, ressortent avec un cristal et le posent sur le tas),
    dockers (3 par port : quand un bateau est amarré, ils vont au bout du ponton, prennent une
    caisse et l'empilent sur la plateforme), employé de l'hôtel de ville, et flâneurs qui discutent.
    Chaque mine a un traîneau chargé de cristaux qui sort de la galerie, se décharge sur le tas
    et y retourne. Objets portés, tas et traîneau sont des formes simples faites dans le code.

## Comment le lancer (Windows)

1. Ouvrir un terminal dans `client/`.
2. `npm.cmd install` (une seule fois).
3. `npm.cmd run proto` : le navigateur s'ouvre sur http://localhost:5174/proto.html.
4. `Ctrl+C` dans le terminal pour arrêter.

**Important** : les modèles 3D ne sont pas encore dans git. Le prototype les lit dans
`art/exports/` sur le disque (île : `ile-a-travail/ile-a-texturee.glb`, bâtiments : `batiments/`,
villageois : `personnages/villageois-base-jeu.glb`). Il remonte les dossiers depuis `client/` pour
les trouver. Sinon, définir la variable `AETHER_ART_DIR` vers ce dossier `art/exports`.

## Commandes de jeu

| Action | Commande |
|---|---|
| Construire | choisir un bâtiment, viser un cercle bleu, clic gauche |
| Tourner le bâtiment | `R` |
| Annuler | `Échap` ou clic droit |
| Tourner la vue | clic gauche glissé |
| Déplacer la vue | clic droit glissé |
| Zoomer | molette |

## Ce qui ne marche pas encore

- Sur l'île A actuelle, les 8 emplacements font tous 5,6 m : seules les maisons y tiennent
  vraiment ; l'hôtel de ville, la ferme et la mine débordent. Une île agrandie avec des
  emplacements de tailles différentes est en préparation côté art.
- Les buissons bas et les fleurs ne bloquent pas les villageois.
- Pas de ressources, de coût, de durée de construction réelle, de sauvegarde ni de serveur.
- Testé dans Chromium (rendu logiciel) et compilation vérifiée ; pas mesuré sur une vraie carte
  graphique avec beaucoup de villageois.

## Organisation du code (séparé du client principal)

Le dossier `client/` appartient à Codex. Pour ne pas gêner son travail, le prototype a sa propre
page et ses propres fichiers. `main.tsx` et `scene.ts` ne sont pas modifiés.

| Fichier | Rôle |
|---|---|
| `client/proto.html` | page du prototype |
| `client/vite.proto.config.ts` | serveur dédié (port 5174) qui sert les GLB de `art/exports/` sous `/proto-assets/` et la liste des îles de décor |
| `client/src/proto/catalog.ts` | liste des bâtiments, réglages (durée du chantier, nombre de villageois) |
| `client/src/proto/placement.ts` | règles : aimantation, un bâtiment par emplacement (sans Babylon) |
| `client/src/proto/buildScene.ts` | scène Babylon : île, caméra, lumières, fantôme, chantier |
| `client/src/proto/backdrop.ts` | décor : ciel, mer de nuages animée, nuages qui dérivent |
| `client/src/proto/distantIslands.ts` | îles lointaines (pack `art/exports/decor/` ou îles provisoires) |
| `client/src/proto/airships.ts` | bateaux volants : arrivée, amarrage, départ |
| `client/src/proto/placeholders.ts` | port et bateau provisoires, en attendant les GLB |
| `client/src/proto/villagers.ts` | villageois : marche, pauses, animations, obstacles |
| `client/src/proto/main.tsx`, `proto.css` | interface (menu, compteurs) |
| `client/tests/placement.test.ts` | tests des règles de placement |
| `client/package.json` | **seule modification partagée** : scripts `proto` et `test:proto` |

## Vérifications faites

- `npm.cmd run build` (compilation du client principal) : passe.
- `npm.cmd run test:proto` : 8 tests sur 8 passent (Node 22.18 ou plus récent).
- Scénario automatique dans un navigateur : pose de 4 bâtiments, refus d'un emplacement déjà
  pris, « Vider l'île », animations `walk`/`idle` qui se déclenchent, et 75 s de promenade
  simulée avec 12 villageois et 4 bâtiments sans qu'aucun n'entre dans un obstacle ni ne flotte.

## Suites possibles

- Ajouter les GLB d'art dans git (Git LFS) pour que le prototype marche après un simple clone.
- Décider de la taille des emplacements par rapport aux gros bâtiments.
- Brancher des ressources et une vraie durée de construction, puis la sauvegarde côté serveur.
