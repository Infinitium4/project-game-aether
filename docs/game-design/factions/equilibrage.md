# Équilibrage, idées retenues et risques

_Fait partie du dossier [Voies d'AEDROMA](README.md)._

## 1. Principes

1. **Aucune Voie n'est meilleure, chacune est meilleure à quelque chose.** Le Sceau gagne la course courte (production, attaque, siège). Le Pacte gagne la course longue (défense qui dure, créatures, alliés, pas de pollution).
2. **Toute force a un coût visible.** Souillure et tributs pour le Sceau, Équilibre et humeur des créatures pour le Pacte. Le joueur voit le coût sur son île, pas dans un tableau.
3. **Contre-jeu clair.** Chaque Voie a une faiblesse que l'autre peut exploiter, et une recherche pour la réduire (jamais l'annuler).
4. **Le socle commun porte 70 % de la puissance.** Les écarts de Voie portent sur environ 30 % : assez pour se sentir différent, pas assez pour qu'un mauvais choix soit une condamnation.
5. **Les chiffres vivent dans `gamedata/`**, pas dans le code, pour pouvoir les ajuster sans développeur.

## 2. Tableau de puissance cible (indice 100 = Sans serment au même niveau d'HDV)

| Axe | Sceau | Pacte | Commentaire |
| --- | --- | --- | --- |
| Production brute (bois, pierre, cristaux) | 125 | 100 | Le Sceau va plus vite… |
| Production nette après coûts (tributs, Épurateur, Souillure) | 110 | 105 | …mais une partie repart. Écart réel faible. |
| Vitesse de construction | 115 | 95 → 110 (recherches) | Le Pacte rattrape après HDV 6. |
| Dégâts d'attaque bruts | 125 | 100 | |
| Durée de vie de l'armée en attaque (soin) | 95 | 125 | Les druides et créatures compensent. |
| PV des défenses | 125 | 95 | |
| Défense effective (avec régénération, ralentissements, illusions) | 110 | 115 | Le Pacte défend un peu mieux dans la durée. |
| Espionnage | 130 | 90 (défense 125) | Le Sceau attaque l'information, le Pacte la protège. |
| Commerce | 90 | 115 | Taxes et réputation. |
| Créatures | 70 en nombre, 140 en puissance unitaire | 130 en nombre, 100 en puissance | |

**Objectif mesurable** : sur un mois de jeu, la puissance totale d'un compte (somme pondérée) doit rester entre 95 et 105 pour les deux Voies.

## 3. Le triangle des dégâts

Pour que les choix d'armée comptent, trois types de dégâts :

| Type | Fort contre | Faible contre | Qui l'utilise surtout |
| --- | --- | --- | --- |
| **Siège** (boulets, golems, bombes) | Murs, bâtiments, défenses du Pacte | Créatures volantes rapides | Sceau |
| **Arcane** (sorts, cristal, souffle magique) | Machines, défenses du Sceau | Mages du Sceau (boucliers) | Pacte |
| **Physique** (lames, flèches, griffes) | Troupes au sol | Murs | Tous |

- Défenses du Sceau : +25 % de dégâts subis en arcane, -15 % en siège.
- Défenses du Pacte : +25 % de dégâts subis en siège, -15 % en arcane.
- Chaque Voie a une unité « de l'autre type » pour ne jamais être bloquée (Mage du Sceau, Gardien sylvestre qui fait du siège).

## 4. Valeurs de départ à tester

Toutes ces valeurs sont des points de départ pour un premier test, à corriger avec les mesures.

| Réglage | Valeur | Remarque |
| --- | --- | --- |
| Bonus de production des variantes du Sceau | +30 % | Mine : 130 cristaux/h au lieu de 100 |
| Souillure par bâtiment industriel | +1 à +3 | Seuil tendu 40, critique 70 |
| Tribut de la Secte | 10 % de l'Éther raffiné | Plus un quota hebdomadaire selon le grade |
| Raffinerie | 3 cristaux → 1 Éther, 60/h | Niveau 1 |
| Source d'Aube | 40 Sève/h, +50 % avec créature | Niveau 1 |
| Équilibre par bâtiment d'exploitation | -1 à -3 | Seuils 30 et 60 |
| Régénération des bâtiments du Pacte | 1 % des PV par seconde hors combat, 0,2 % en combat | À comparer aux raids actuels (`RAID.damage` 6) |
| Créatures | Sceau 1 par perchoir, +40 % de dégâts ; Pacte 2 par perchoir | Dragonnerie actuelle : 2 places (`DRAGONRY.perBuilding`) |
| Taxe Guilde des Vents | Pacte -10 %, Sceau +15 % | |
| Rupture du serment | 1 par 30 jours, conversion à 20 % du coût, traque 7 jours | |
| Serment | HDV 3, jauge de la Voie ≥ 30 | |

## 5. Comment vérifier l'équilibre

1. **Simulation hors jeu** (avant les tests) : un petit script lit `gamedata/` et simule 30 jours de jeu pour un joueur type de chaque Voie (ressources, chantiers, puissance d'armée). Il signale si une Voie dépasse 105 ou passe sous 95. À écrire par Codex dans `tools/dev/`.
2. **Raids automatiques** : faire jouer le raid PvE (déjà jouable, avec bilan) contre une base type de chaque Voie à chaque niveau. Cible : taux de victoire du défenseur entre 45 et 55 % à niveau égal.
3. **Indicateurs à suivre une fois en ligne** :
   - répartition des Voies (alerte si un camp dépasse 65 %) ;
   - taux de « Pas encore » au Serment (s'il est haut, le choix fait peur ou est mal expliqué) ;
   - taux de Rupture (au-delà de 10 % par mois, une Voie déçoit) ;
   - taux de victoire en attaque par couple de Voies ;
   - temps moyen pour atteindre HDV 6 par Voie (écart cible < 10 %).

## 6. Idées originales : analyse et verdict

Nils a demandé d'analyser plutôt que de tout développer. Voici le tri.

| Idée | Intérêt | Coût | Verdict |
| --- | --- | --- | --- |
| **Penchant progressif par décisions narratives** | Très fort : le choix devient une histoire personnelle | Moyen (système d'événements) | **Retenue, cœur du système** |
| **Souillure / Équilibre** | Très fort : rend les forces coûteuses et visibles | Faible à moyen | **Retenue, prioritaire** |
| **Créatures qui choisissent leur camp** (dressées ou alliées, humeur, une créature fidèle qui suit le joueur après une Rupture, dragons sauvages qui attaquent les îles souillées) | Très fort : réutilise la Dragonnerie, donne vie au Pacte et un prix au Sceau | Faible (mêmes modèles, harnais différent) | **Retenue, prioritaire** |
| **Obligations des deux camps** (tributs et grades de la Secte, règles des clans de créatures) | Fort : aucune Voie n'est « liberté totale », beaucoup d'événements | Moyen | **Retenue** |
| **Transformation progressive de l'île** (déjà avec le Penchant, puis au Serment) | Fort : le joueur voit son choix | Moyen en assets | **Retenue**, commencer par des teintes et des ajouts simples |
| **Espions visibles comme villageois** (réutilise les incidents des gardes) | Fort, drôle, peu cher | Faible | **Retenue**, au moment du multijoueur |
| **Balance d'AEDROMA et événements mondiaux** | Très fort pour la vie du monde à long terme | Élevé (multijoueur, équipe d'animation des événements) | **Retenue pour la phase Monde** |
| **Reliques de l'autre Voie** (2 au plus) | Bonne réponse aux « royaumes hybrides » sans tout mélanger | Faible | **Retenue** |
| **Royaumes hybrides complets** | Séduisant sur le papier, mais dilue les deux identités et double l'équilibrage | Élevé | **Écartée**, remplacée par les reliques et les Concordats |
| **Troisième voie : les Affranchis** | Fort, surtout pour le commerce et les joueurs qui refusent de choisir | Élevé | **Reportée**, prévue dans l'architecture |
| **Factions intermédiaires** (grades, schismes internes à la Secte, clans de créatures rivaux) | Bon pour la profondeur | Moyen | **Partiellement retenue** : grades de la Secte et clans de créatures. Schismes plus tard. |
| **Îles des Sept Nuits** (ruines de la guerre, disputées en saison) | Fort : relie le lore au multijoueur | Moyen | **Retenue pour les Fronts** |

## 7. Risques

### Risques d'équilibrage

| # | Risque | Parade |
| --- | --- | --- |
| R1 | Une Voie est perçue comme « la bonne » (souvent la plus agressive) | Indicateurs de répartition, bonus du camp minoritaire, Souillure qui pique vraiment, défense du Pacte forte face aux attaques |
| R2 | Le Pacte paraît lent et ennuyeux au début | Échantillon de créature dès HDV 2, Sève qui sert vite, créatures visibles et vivantes, rattrapage par recherches |
| R3 | Le Sceau devient un jeu de harcèlement en multijoueur | Sabotage plafonné, jamais de destruction permanente, protections après attaque |
| R7 | Les joueurs restent « Sans serment » pour éviter les inconvénients | Plafond au HDV 4, scène du Serment qui revient |

### Risques techniques

| # | Risque | Parade |
| --- | --- | --- |
| R4 | **Le double des assets** : chaque variante est un nouveau modèle. Le Sceau demande des modèles neufs, le Pacte surtout des ajouts. | Variantes livrées une par une avec repli sur le modèle commun ; commencer par 4 bâtiments ; faire des « kits » d'ajouts (mousse, plaques de fer, cheminées, bannières) réutilisables sur tous les bâtiments |
| R5 | L'économie est encore dans le navigateur : une Voie plus productive est triviale à tricher, et tout repart de zéro au rechargement | Prérequis : économie et bâtiments sauvegardés et calculés par le serveur avant les Voies |
| R6 | Deux sources de vérité (catalogue client et règles serveur) qui divergent | Dossier `gamedata/` unique, vérifié par la CI |
| R8 | La conversion d'une île au Serment ou à la Rupture est lourde (recharger tous les modèles) | Conversion progressive avec chantier, chargement des variantes à l'avance pendant la scène du Serment |
| R9 | Performance : plus de créatures, de particules et de modèles | Budgets de la bible artistique, plafond de créatures par île, particules plafonnées comme `fx.ts` le fait déjà |
| R10 | Combat multijoueur non vérifiable sans simulation déterministe | Chantier technique dédié avant toute attaque entre joueurs |
| R11 | Récit et événements nombreux à écrire et à traduire | Événements décrits en données (`gamedata/events.json`), avec un format simple que Nils peut lire et corriger |

### Risque de contenu

- **Licences** : les dragons actuels viennent d'un jeu existant (noté dans `art/exports/creatures/CREDITS.md`). Si les créatures deviennent le cœur de la Voie du Pacte, il faudra des créatures originales avant toute publication.
