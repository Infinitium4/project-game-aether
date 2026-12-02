# État de PROJECT AETHER

Mis à jour le 1er décembre 2026 sur la branche `fusion/proto-codex`, qui réunit le prototype de construction et le travail de Codex.

AETHER est un jeu de stratégie et de construction dans AEDROMA, un monde de milliers d’îles flottantes. La Guerre des Sept Nuits et la Secte X font partie de son histoire. Humains et créatures s’allient. Le joueur développe son île. Sylvaris donne la direction visuelle avec l’émeraude, le turquoise, l’ivoire, l’or et le violet floral.

| Partie | État |
| --- | --- |
| Jeu (client) | Le prototype de construction est la page principale (`client/index.html` → `src/proto/main.tsx`) : île A v2, grille de 3 m façon Clash of Clans (maison 4×4, ferme 6×6, mine 7×7, hôtel de ville 8×8), port aérien aimanté à `BUILD_PORT` avec bateaux volants, villageois et métiers, ciel, mer de nuages et îles lointaines. Moteur WebGL 2. |
| HUD | HUD façon Clash of Clans dans `client/src/hud/` : ressources, coûts, bâtisseurs, boutique, bulles de récolte. L’économie est encore locale au navigateur (`economy.ts`). |
| Serveur | API .NET + PostgreSQL. `/api/island` sauvegarde chaque bâtiment avec sa position, sa rotation et son emprise ; le serveur refuse les chevauchements, les emprises de mauvaise taille et un second port. Joueur reconnu par un cookie, pas encore de comptes. |
| Défense | Canon de défense (3×3) qui vise et tire seul sur les navires de la Secte X (raid test : touche T), effets et sons WebAudio synthétisés. |
| Troupes | Caserne (5×5) dans la Boutique et menu d’entraînement : soldat de terre, soldat de mer et d’air, garde du village (coût, durée, 12 places par caserne). Les soldats de terre patrouillent par 3 et guettent au bord de l’île, les gardes font des rondes à deux, les soldats de mer et d’air servent les canons (sans servant, un canon tire 2,5 fois plus lentement). Code : `client/src/proto/troops.ts`, `client/src/hud/TroopsPanel.tsx`. Modèles : `art/exports/personnages/soldat-*.glb`, `art/exports/batiments/caserne*.glb` (scripts `tools/art/aether/soldats.py`, `tools/art/build_caserne.py`). |
| Eau | Source, rivière et cascade animées sur l’île A v2 (`client/src/proto/water.ts`). |
| Modèles 3D | Le jeu lit les exports de travail de `art/exports/` (non versionnés), cherchés en remontant depuis `client/` ou dans un dossier voisin, ou via `AETHER_ART_DIR`. Les livraisons versionnées restent dans `assets/` (contrat d’assets). |

## Lancer le jeu

Depuis la racine : `npm.cmd ci --prefix client`, puis `npm.cmd run dev --prefix client`, et ouvrir http://localhost:5173. Sans serveur, le jeu tourne en mode local, sans sauvegarde. Pour la sauvegarde, démarrer Docker Desktop puis `docker compose up -d --build api` : Vite relaie `/api` vers le port 5080.

## Avancement du 1er décembre 2026

- HUD refondu (polices, boutique illustrée, réglages, petits écrans).
- Eau animée de l’île A v2 (source, rivière, cascade).
- Canon de défense et raid test de la Secte X, avec sons synthétisés.
- Caserne et trois troupes de Sylvaris, patrouilles en escouade et servants des canons. Essai rapide : ajouter `?troupes=6,2,4` à l’adresse.

## Résumé du soir (1er décembre 2026)

- **Raids pirates de la Secte X** : vagues de navires, PV des bâtiments, ruines réparables, bilan, difficulté (`siege.ts`, `defenses.ts`). Templiers riggés qui sautent des navires et combattent les soldats (`templars.ts`).
- **Ciel vivant** : navire volant steampunk et dirigeable des marchands (`airships.ts`, `merchants.ts`).
- **Défenses** : canon à 10 niveaux (bronze 1-4, tourelle 5-9, artillerie navale 10, bouton Améliorer, `?canon=N`), tour d'archers, mortier.
- **Dragonnerie** : dragons rouge et vert (œuf, bébé, adulte qui vole et défend), `?dragons=1,1`.
- **Voies d'AEDROMA** (docs : `docs/game-design/factions/`) : jauges Faveur de la Secte / Confiance des créatures, 4 événements, émissaire et Maëlis, scène du Serment, ambiance, sons et HUD par Voie, Éther raffiné / Sève d'Aube, Fonderie d'éther (consomme des cristaux) et Arbre-sanctuaire, Faveurs de la Voie, caserne teintée. Essais : `?serment=1`, `?voie=sceau|pacte|aucune`, `?voies=reset` ; console `__aetherProto.voies`. Tout reste local au navigateur.
- Crédits des modèles externes : `art/exports/creatures/CREDITS.md`, `art/exports/defenses/CREDITS.md` (à garder avec les fichiers).

## Limites connues

- La caserne et les troupes ne sont pas sauvegardées : le serveur ne connaît pas encore le bâtiment `caserne` (5 cases) et l’armée reste locale au navigateur.

- Les ressources, l’expérience et les récoltes du HUD ne sont pas encore sauvegardées ; après un rechargement, les bâtiments reviennent mais l’économie repart de zéro.
- La version Docker complète (`docker compose up`, port 8080) ne contient pas encore les modèles de `art/exports/` : il faut d’abord les livrer dans `assets/`.

Voir [le manifeste du prototype](MANIFESTE-PROTOTYPE-CONSTRUCTION.md) et [la feuille de route](docs/ROADMAP.md).

## Mine persistante sur Sylvaris

Sur l'île A v2, la mine occupe 7 × 7 cases de 3 m. Le serveur vérifie l'emprise et la bordure à partir de `server/Islands/sylvaris-grid.json`. En développement, `window.__aetherProto.grid` donne l'origine du relevé et `buildable` les indices de cases. Si l'île change, refaire ce relevé et actualiser la grille serveur et son SHA-256. Les autres terrains ouverts par `?ile=` sont en mode local.

La réserve de la mine démarre à la fin du chantier. Par défaut, la cadence serveur est de 100 cristaux par heure et le plafond de 500 cristaux par mine. Le clic sur la bulle verse le stock dans le solde PostgreSQL. Le port et l'hôtel de ville continuent de consommer leurs coûts existants en cristaux, désormais validés par le serveur. Le bois et la pierre restent gérés par l'économie locale du HUD.
