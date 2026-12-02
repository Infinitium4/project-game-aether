# Économie, chaînes de production et technologies

_Fait partie du dossier [Voies d'AEDROMA](README.md). Les chiffres partent des réglages actuels de `client/src/hud/economy.ts` et du serveur (mine : 100 cristaux par heure, réserve 500)._

## 1. Ressources

| Ressource | Qui | Source actuelle / proposée | Usage |
| --- | --- | --- | --- |
| Bois | Tous | Ferme (existe) | Construction, troupes de base |
| Pierre | Tous | Port aérien (existe) | Construction, défenses |
| Cristaux | Tous | Mine de cristal (existe, sauvegardée) | Construction avancée, créatures, recherche |
| **Éther raffiné** | Sceau | Raffinerie : 3 cristaux → 1 éther, 60 par heure au niveau 1 | Machines, aéronefs, recherches de guerre, tributs |
| **Sève d'Aube** | Pacte | Source d'Aube : 40 par heure, +50 % si une créature y repose, +Équilibre | Sorts, créatures, recherches magiques, pactes |
| **Renommée** (plus tard) | Tous | Victoires, quêtes, événements mondiaux | Rangs d'alliance, cosmétiques. Pas une ressource de construction. |

**Pourquoi des ressources propres.** Une ressource exclusive rend le choix concret (on ne fait pas la même chose de sa journée) et crée du commerce entre les camps. Elle reste **rare** : la majorité des coûts restent en bois, pierre et cristaux pour garder un socle commun.

**Règle d'interdépendance (optionnelle, recommandée).** Quelques améliorations de haut niveau (HDV 7+) demandent une petite quantité de la ressource de l'autre camp **ou** une recette de remplacement deux fois plus chère. Résultat : le commerce entre camps est utile mais jamais obligatoire. Exemple : l'Esprit ancien du Pacte demande 50 Éther raffiné (pour son armure de lumière) ou 200 Sève de plus.

## 2. Chaînes de production

Le jeu actuel a des chaînes à un seul maillon (bâtiment → bulle → réserve). On garde cette simplicité pour les ressources de base et on ajoute **un maillon de transformation** par Voie.

### Sceau : extraire, raffiner, armer

```
Foreuse d'éther (cristaux +30 %) ─▶ Raffinerie (3 → 1 Éther) ─▶ Atelier (machines) / Base aéronavale (aéronefs)
                                          │
                                          └─▶ Souillure +2 par Raffinerie  ─▶ Épurateur (coûte de l'Éther)
                                          └─▶ Tribut à la Secte (10 % de l'Éther)
```

- Le Sceau **transforme** : son goulot d'étranglement est la Raffinerie (combien il en a, combien de Souillure il accepte).
- Les villageois montrent la chaîne : le wagonnet sort de la foreuse, va à la Raffinerie, une fumée rouge sort de la cheminée.

### Pacte : cultiver, accorder, enchanter

```
Source d'Aube (Sève) ◀── créature au repos (+50 %) ◀── humeur de la créature ◀── Équilibre de l'île
       │
       └─▶ Sanctuaire des arcanes (sorts) / Bosquet des pactes (créatures) / enchantement des bâtiments
```

- Le Pacte **cultive** : son goulot d'étranglement est l'Équilibre (combien de bâtiments d'exploitation la nature accepte) et l'humeur des créatures.
- Les villageois montrent la chaîne : une créature vient se coucher près de la Source, un druide recueille la Sève dans une jarre.

## 3. Souillure et Équilibre

Ce sont les deux leviers principaux de l'équilibrage (voir [equilibrage.md](equilibrage.md)).

| | Souillure (Sceau) | Équilibre (Pacte) |
| --- | --- | --- |
| Jauge | 0 à 100, monte avec les bâtiments industriels | 0 à 100, baisse avec les bâtiments d'exploitation, monte avec la nature (arbres conservés, jardins, Arbre-cœur) |
| Zone calme | 0 à 40 : aucun effet | 60 à 100 : bonus (+10 % de Sève, créatures joyeuses) |
| Zone tendue | 40 à 70 : bonheur -10 %, bois -15 % | 30 à 60 : rien de spécial |
| Zone critique | 70+ : raids de créatures en colère, grève possible | < 30 : production -20 %, un clan menace de rompre son pacte |
| Remède | Épurateur (coûte de l'Éther), recherche « Filtres » | Planter (décor payant), Arbre-cœur, recherche « Cycle des saisons » |

Les deux jauges se lisent **à l'écran** : fumée et herbe grise d'un côté, fleurs et lucioles de l'autre. Le joueur comprend son état sans ouvrir un menu.

## 4. Technologies et recherche

### Structure de l'arbre

- Un **tronc commun** (Laboratoire, HDV 4) : agriculture, maçonnerie, cartographie, premiers soins. Pour tous, y compris Sans serment.
- **Deux branches par Voie**, débloquées au Serment.
- Les recherches durent de quelques minutes à quelques heures, une à la fois (comme les chantiers). Le serveur garde les échéances.

### Branches du Sceau (Atelier des ingénieurs)

| Branche Industrie | Branche Guerre |
| --- | --- |
| Pistons : chantiers +10 % plus rapides | Poudre noire : dégâts des canons +10 % |
| Raffinage double : la Raffinerie fait 3 → 1,2 | Murs rivetés : PV des murs +20 % |
| Filtres : Souillure des bâtiments -25 % | Harpons à chaîne : anti-aérien |
| Chaînes de montage : 2 formations en parallèle | Aéronef cuirassé |
| Usine monumentale (HDV 7) | Golem à vapeur (HDV 7) |
| **Ultime** : Moteur à éther (production +15 % sur toute l'île) | **Ultime** : Canon-foudre de la Forteresse |

### Branches du Pacte (Sanctuaire des arcanes)

| Branche Magie | Branche Alliances |
| --- | --- |
| Runes de croissance : régénération des bâtiments +20 % | Langue des dragons : +1 créature au Sanctuaire |
| Brume : sort de défense qui cache la base | Pacte des griffons : Chevaucheur de griffon |
| Cycle des saisons : Équilibre +10 | Sang mêlé : les créatures soignent les troupes proches |
| Bouclier de lierre : sort d'attaque | Messagers ailés : taxe de commerce -10 % |
| Enchantement des murs (HDV 7) | Gardien sylvestre (HDV 6) |
| **Ultime** : Réveil de la terre (l'île se répare d'un coup après un raid) | **Ultime** : Esprit ancien |

### Reliques de l'autre Voie

Quelques recherches ou bâtiments de l'autre camp peuvent s'obtenir **à l'unité**, jamais en entier : par l'événement du transfuge, par l'espionnage (vol de plans), ou par un événement mondial. Une île n'a jamais plus de **2 reliques**. C'est la réponse proposée à l'idée des « royaumes hybrides » : un peu de mélange, pas de Voie fourre-tout.

## 5. Commerce

- **PNJ : la Guilde des Vents** (le dirigeable des marchands actuel) achète et vend toutes les ressources de base contre des cristaux, avec une taxe qui dépend de la Voie (Pacte -10 %, Sceau +15 %, Sans serment 0 %).
- **Entre joueurs** : voir [multijoueur-et-diplomatie.md](multijoueur-et-diplomatie.md). Les ressources propres (Éther, Sève) ne passent **que** par les Ports francs et sont taxées entre camps opposés.
- Le dirigeable de la Guilde vient plus souvent si on lui vend souvent : la relation se lit visuellement.

## 6. Impacts sur les systèmes existants

| Système | Changement proposé |
| --- | --- |
| `RULES` (`economy.ts`) | Coûts lus dans `gamedata/buildings.json`, avec modificateur de Voie. Ajouter `ether-raffine` et `seve-d-aube` à `ResourceId`. |
| `MineProduction` (serveur) | Généraliser en `Production` pour toutes les ressources ; ajouter un multiplicateur de Voie et de jauge. |
| `CANNON_LEVELS` | Séparer en deux listes à partir du niveau 5 : `sceau` (modèles existants tourelle et artillerie) et `pacte` (canon de cristal, canon d'aube, à créer). Niveaux 1 à 4 communs. |
| `CREATURES` | Ajouter `bond` (`allie` / `dresse`) et les règles associées (perchoirs, soin, humeur). |
| `RAID` | Ajouter l'attaquant par Voie et l'effet des jauges sur la fréquence. |
