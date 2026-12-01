# Le système de factions : vue d'ensemble et architecture

_Fait partie du dossier [Voies d'AEDROMA](README.md)._

## 1. Pourquoi ce système

Aujourd'hui, AETHER est un jeu de construction et de défense : le joueur est Sylvaris, la Secte X est l'ennemi qui arrive par les airs. Le système de Voies change la question posée au joueur : **ce n'est plus seulement « comment survivre à la Secte », mais « quel monde veux-tu construire »**. C'est une identité forte que peu de jeux de base-building proposent : dans un jeu à la Clash of Clans, toutes les bases finissent par se ressembler ; ici, deux joueurs de même niveau auront des îles, des armées et des alliés différents.

Trois principes guident tout le dossier :

1. **Un seul jeu, deux identités.** Les deux Voies partagent la grille, les ressources de base, les chantiers, les villageois, l'Hôtel de ville. Elles diffèrent par les variantes de bâtiments, quelques exclusifs, les unités, les recherches et la manière de gagner.
2. **Chaque force a un prix.** La Secte va plus vite et frappe plus fort, mais pollue son île, doit payer des tributs et se fait des ennemis. L'Harmonie est plus résistante, plus riche en alliés et en magie, mais plus lente et limitée dans l'exploitation de ses ressources.
3. **Le choix se gagne, il ne se coche pas.** Le joueur penche peu à peu par ses décisions, puis prête serment. Il peut le rompre, à un prix réel.

## 2. Ce qui existe déjà dans le jeu (analyse du 1er décembre 2026)

Analyse de la branche locale `fusion/proto-codex` de `aether-codex` (fichiers non commités compris).

| Système | Où | État | Rôle dans les Voies |
| --- | --- | --- | --- |
| Grille 3 m, placement, chantiers | `client/src/proto/placement.ts`, `buildScene.ts`, serveur `IslandEndpoints.cs` | Fonctionne, sauvegardé (sauf caserne, défenses autres que canon, dragonnerie) | **Socle commun.** Inchangé. |
| Bâtiments (maison, ferme, mine, port, Hôtel de ville, caserne, dragonnerie, canon, tour d'archers, mortier) | `catalog.ts` (`BUILDINGS`) | Niveau 1 (canon : 10 niveaux) | Deviennent des **bâtiments à variantes** (Sceau / Pacte). |
| Économie (cristaux, bois, pierre, XP, bâtisseurs) | `client/src/hud/economy.ts` | Locale au navigateur, sauf cristaux de la mine (serveur) | Socle commun. **Doit passer côté serveur avant les Voies** (voir §5). |
| Canon 10 niveaux | `catalog.ts` (`CANNON_LEVELS`) | 1-4 bronze Sylvaris, 5-9 tourelle double, 10 artillerie navale | Très utile : la tourelle et l'artillerie navale ont déjà un look industriel. **Ils deviennent la branche Sceau** ; la branche Pacte (canon de cristal) est à créer à partir du niveau 5. |
| Caserne et 3 troupes (soldat de terre, soldat de mer et d'air, garde) | `troops.ts`, `TroopsPanel.tsx` | Non sauvegardé | Troupes **communes** de départ (milice de survivants). Chaque Voie ajoute ses unités. |
| Raids de la Secte X (vagues, navires sombres, PV des bâtiments, ruines, réparation, bilan, difficulté) | `defenses.ts`, `siege.ts` | Client seulement | Devient le **raid PvE générique**, paramétré par l'attaquant (Secte X, Insurgés, créatures en colère, pillards Affranchis). |
| Templiers de la Secte X | `templars.ts`, modèle `templier-secte-x.glb` | Animés, combattent | Ennemis des joueurs du Pacte, **et première unité d'élite des joueurs du Sceau**. |
| Dragonnerie, dragons rouge et vert (œuf, bébé, adulte, vol, défense) | `creatures.ts`, `CreaturesPanel.tsx` | Non sauvegardé | Pivot du système : **Sanctuaire des dragons** (Pacte) ou **Fosse de dressage** (Sceau, dragons harnachés). Même modèle, harnais différent. |
| Port aérien et bateaux | `airships.ts` | Décor | Base aéronavale (Sceau) / Aire d'envol (Pacte). Le galion Sylvaris et le navire sombre existent déjà. |
| Dirigeable des marchands | `merchants.ts` | Décor, sans commerce | Deviendra la **Guilde des Vents**, faction neutre de commerce, et le messager des propositions. |
| Vie des villageois, métiers, incidents de gardes | `life.ts`, `villagers.ts`, `incidents.ts` | Fonctionne | Montre la Voie au quotidien (ouvriers en tenue de la Secte, villageois qui soignent des créatures) et sert à l'**espionnage** (un espion déguisé repéré par les gardes = incident « fuite »). |
| Rendu féerique (bloom, particules, touche V) | `ambiance.ts`, `shaders.ts` | Fonctionne | Ambiance par Voie : brume de suie et lueurs rouges (Sceau), lucioles et pollen (Pacte). |
| Serveur .NET + PostgreSQL | `server/` | Joueur par cookie, bâtiments, mine | Recevra la Voie, le penchant, les choix narratifs, puis les tables multijoueur. |

**Conclusion de l'analyse.** Le jeu a déjà presque toutes les pièces pour raconter ce conflit : un ennemi crédible (navires, templiers), des créatures (dragons), un commerce en germe (dirigeable), une vie de village. Il manque trois fondations : **une économie sauvegardée côté serveur**, **un catalogue de données unique** partagé par le client et le serveur, et **un système de narration** (événements à choix).

## 3. Comment l'intégrer sans casser l'existant

1. **L'identifiant d'un bâtiment ne change jamais.** Une mine reste `mine-de-cristal` dans la sauvegarde. La Voie choisit seulement le modèle affiché et applique des modificateurs. Une sauvegarde actuelle reste valide.
2. **Tout joueur existant est « Sans serment ».** Rien ne change pour lui tant qu'il n'a pas atteint l'Hôtel de ville niveau 3 (qui n'existe pas encore : l'Hôtel de ville actuel est niveau 1).
3. **Les raids actuels restent ceux de la Secte X.** Pour un joueur du Pacte ou Sans serment, rien ne change. Pour un joueur du Sceau, le même système envoie d'autres attaquants.
4. **Les réglages restent dans le catalogue.** On ajoute des champs (Voie requise, variantes, modificateurs) sans changer la forme des réglages existants.
5. **Les exclusifs arrivent après les variantes.** Première étape visible : la même île change d'apparence selon la Voie. Ensuite seulement, les nouveaux bâtiments.

## 4. Les grandes différences en un tableau

| Domaine | Voie du Sceau (Secte X) | Voie du Pacte (Harmonie) |
| --- | --- | --- |
| Fantasme | Bâtir un empire de fer qui ne craindra plus jamais rien. | Réveiller l'ancienne alliance et protéger AEDROMA. |
| Force principale | Attaque, vitesse de production, fortifications, espionnage | Défense durable, magie, créatures, diplomatie, commerce |
| Faiblesse | Souillure (pollution), tributs à la Secte, mauvaise réputation, créatures hostiles | Production plafonnée par l'Équilibre, montée en puissance plus lente, unités fragiles sans soutien |
| Ressource propre | **Éther raffiné** (cristaux transformés à la Raffinerie) | **Sève d'Aube** (récoltée avec l'aide des créatures) |
| Créatures | Dressées et harnachées (moins nombreuses, plus fortes, ne se régénèrent pas seules) | Alliées libres (plus nombreuses, se soignent, ont leurs envies) |
| Défenses | Hauts PV, murs, gros dégâts, anti-aérien | Zones de contrôle, soin, illusions, régénération, créatures gardiennes |
| Attaque | Sièges, artillerie, aéronefs cuirassés, sabotage avant l'assaut | Assauts de créatures, sorts, débordement, soin des troupes |
| Diplomatie | Hiérarchie (grades dans la Secte), ordres et quotas | Conseils, pactes, échanges de dons |
| Apparence | Fer, obsidienne, pourpre, laiton, cheminées, angles | Vert, turquoise, ivoire, or, violet, racines et cristaux |

## 5. Architecture technique proposée

Cette partie s'adresse à Codex (client Babylon.js, API .NET). Elle respecte la règle du dépôt : **les règles et la persistance du jeu sont gardées côté serveur.**

### 5.1 Prérequis (à faire avant toute mécanique de Voie)

- **P1. Catalogue de données unique.** Aujourd'hui, les tailles de bâtiments existent deux fois (`catalog.ts` et `GridCells` dans `IslandEndpoints.cs`) et les coûts une fois, côté client (`economy.ts`). Proposition : un dossier `gamedata/` (JSON) lu par le client à la compilation et par le serveur au démarrage, vérifié par la CI. Exemple : `gamedata/buildings.json`, `gamedata/paths.json`, `gamedata/research.json`, `gamedata/events.json`, `gamedata/units.json`.
- **P2. Économie sauvegardée.** Bois, pierre, XP et niveau doivent vivre en base, comme les cristaux de la mine. Sans cela, une Voie qui produit plus vite n'a aucun sens (le joueur peut tricher et tout repart de zéro au rechargement).
- **P3. Caserne, défenses, Dragonnerie, troupes et créatures sauvegardées.** Ce sont les briques que les Voies modifient.
- **P4. Comptes.** Un cookie suffit en solo ; le Serment, la Rupture et le multijoueur exigent un compte stable.

### 5.2 Données

Ajouts proposés dans `gamedata/buildings.json` (forme indicative) :

```json
{
  "id": "mine-de-cristal",
  "cells": 7,
  "path": null,
  "variants": {
    "sans-serment": { "file": "batiments/mine-de-cristal.glb" },
    "sceau":        { "file": "batiments/mine-de-cristal--sceau.glb",  "modifiers": { "production": 1.3, "souillure": 2 } },
    "pacte":        { "file": "batiments/mine-de-cristal--pacte.glb",  "modifiers": { "production": 1.0, "equilibre": -1 } }
  }
}
```

- `path: null` = bâtiment commun ; `path: "sceau"` = exclusif de la Secte ; `path: "pacte"` = exclusif de l'Harmonie.
- Convention de fichiers 3D : `<id>--sceau.glb`, `<id>--pacte.glb`, avec les mêmes nœuds techniques que le modèle commun (`SORTIE`, `NID`, `TOURELLE`, `MUZZLE`…) pour que le code n'ait rien à savoir. Le contrat d'assets doit l'écrire.
- `gamedata/paths.json` décrit chaque Voie : nom, palette d'interface, modificateurs globaux, attaquants PvE, musique, ambiance. Ajouter les Affranchis plus tard = ajouter une entrée.

### 5.3 Serveur (.NET + PostgreSQL)

Nouveau module `Kingdom` à côté de `Islands` :

| Table | Champs principaux |
| --- | --- |
| `kingdoms` | `player_id`, `path` (`sans-serment`, `sceau`, `pacte`), `oath_at`, `last_rupture_at`, `hunted_until`, `faveur_secte`, `confiance_creatures`, `souillure`, `equilibre`, `rank` (grade dans la Secte ou rang au Conseil), `reputation` |
| `narrative_choices` | `player_id`, `event_id`, `choice_id`, `chosen_at` (journal : sert au récit, aux statistiques et à l'équilibrage) |
| `research` | `player_id`, `research_id`, `level`, `ready_at` |
| `wallet` (élargi) | une ligne par ressource : `cristaux`, `bois`, `pierre`, `ether-raffine`, `seve-d-aube` |

Routes proposées :

- `GET /api/kingdom` : Voie, jauges, grade, événements en attente.
- `POST /api/kingdom/events/{eventId}/choice` : le serveur vérifie que l'événement est bien ouvert pour ce joueur, applique les effets, journalise.
- `POST /api/kingdom/oath` (`{ path }`) : vérifie Hôtel de ville ≥ 3 et penchant minimal, enregistre le Serment.
- `POST /api/kingdom/rupture` : vérifie le délai de 30 jours, transforme les exclusifs en ruines, ouvre la traque.
- `POST /api/island/buildings` (existant) : refuse un bâtiment exclusif d'une autre Voie et applique les coûts de la Voie.

Règle : **le serveur calcule tout ce qui a une valeur** (production, Souillure, tributs, durée des recherches). Le client affiche et anime.

### 5.4 Client (React + Babylon.js)

- `catalog.ts` lit `gamedata/` au lieu de constantes en dur. Une fonction `modelFor(buildingId, path, level)` choisit le fichier ; si la variante manque, elle retombe sur le modèle commun (les variantes peuvent donc arriver une par une).
- `buildScene.ts` : au Serment ou à une Rupture, recharger les modèles des bâtiments posés avec une courte transition (chantier de conversion, fumée ou floraison).
- Nouveau `narrative.ts` + `hud/EventPanel.tsx` : fenêtre de dialogue illustrée avec 2 ou 3 choix, et les effets affichés.
- `defenses.ts` / `siege.ts` : remplacer « navire de la Secte » par une description d'attaquant (`attacker: "secte-x" | "insurges" | "creatures" | "affranchis"`), lue dans `paths.json`.
- `creatures.ts` : un champ `bond` (`allie` ou `dresse`) qui change le harnais, le comportement (repos libre ou en enclos) et les règles (soin automatique ou non).
- `ambiance.ts` : un préréglage d'ambiance par Voie (couleur de brume, particules, teinte du soleil), et une Souillure visible (fumée, herbe grisée) proportionnelle à la jauge.
- HUD : variables CSS par Voie (bordures de laiton et de fer contre bordures de feuilles et d'or).

### 5.5 Multijoueur (plus tard)

Les tables `alliances`, `alliance_members`, `trade_offers`, `espionage_ops`, `world_balance` et `world_events` sont décrites dans [multijoueur-et-diplomatie.md](multijoueur-et-diplomatie.md). Le combat entre joueurs exige une simulation **déterministe validée par le serveur** : c'est un chantier à part, à préparer dès que le combat PvE est stable.

## 6. Priorités

| Rang | Système | Pourquoi d'abord |
| --- | --- | --- |
| 1 | Prérequis P1 à P3 (catalogue, économie et bâtiments sauvegardés) | Sans eux, les Voies ne peuvent pas être justes ni conservées. |
| 2 | Voie + Serment côté serveur, avec 3 événements narratifs | Le cœur du système, testable très tôt. |
| 3 | Variantes visuelles de 4 bâtiments (Hôtel de ville, mine, caserne, Dragonnerie) + ambiance par Voie | Le joueur *voit* son choix. C'est ce qui donne envie. |
| 4 | Ressource propre à chaque Voie + Souillure / Équilibre | Le choix devient stratégique. |
| 5 | 2 exclusifs et 2 unités par Voie ; raids d'attaquants différents | Les deux expériences divergent vraiment. |
| 6 | Arbre de recherche à branches | Profondeur sur la durée. |
| 7 | Rupture du serment | Utile quand assez de joueurs ont choisi. |
| 8 | Multijoueur : commerce, alliances, espionnage, Balance d'AEDROMA | Exige comptes et combat validé. |

Le plan détaillé par étapes est dans la [feuille de route](../../ROADMAP.md).
