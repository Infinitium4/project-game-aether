# Système de factions d'AETHER : les Voies d'AEDROMA

_Dossier de game design. Version 0.1 du 1er décembre 2026. Statut : proposition à valider par Nils. Aucun code n'a été modifié._

## L'idée en une phrase

Chaque joueur commence comme un **survivant de Sylvaris** sur une île en ruine, puis décide peu à peu quel avenir donner à son royaume : **prêter serment à la Secte X** (industrie, armée, contrôle) ou **renouer le Pacte avec les créatures** (magie, alliances, protection). Ce choix transforme son île, son économie, son armée et sa place dans la politique d'AEDROMA.

## Les mots du système

| Terme | Sens |
| --- | --- |
| **Voie** | L'orientation idéologique d'un royaume : *Sans serment* (départ), *Voie du Sceau* (Secte X), *Voie du Pacte* (Harmonie). Une troisième voie, *les Affranchis*, est prévue plus tard. |
| **Penchant** | Deux jauges (Faveur de la Secte, Confiance des créatures) qui montent selon les décisions du joueur avant le choix définitif. |
| **Serment** | Le moment où le joueur choisit sa Voie. Il débloque les bâtiments, unités et recherches de la Voie. |
| **Socle commun** | Ce qui ne change pas : grille, ressources de base, Hôtel de ville, chantiers, bâtisseurs, villageois. |
| **Variante** | Une version visuelle (et parfois mécanique) d'un bâtiment commun selon la Voie. Même bâtiment dans la sauvegarde, autre modèle 3D. |
| **Exclusif** | Un bâtiment, une unité ou une recherche qui n'existe que dans une Voie. |
| **Souillure / Équilibre** | La contrepartie de chaque Voie : la Secte pollue son île en produisant vite ; l'Harmonie doit respecter un équilibre qui limite l'exploitation. |
| **Balance d'AEDROMA** | Une jauge mondiale, partagée par tous les joueurs, qui pèse les actions de chaque camp et déclenche des événements mondiaux. |

## Sommaire

1. [faction-system.md](faction-system.md) : vue d'ensemble, ce qui existe déjà dans le jeu, comment l'intégrer sans rien casser, **architecture technique**.
2. [progression-et-choix.md](progression-et-choix.md) : le parcours du joueur, de l'arrivée sur l'île jusqu'au Serment, et le changement de Voie.
3. [secte-x.md](secte-x.md) : la Voie du Sceau (bâtiments, unités, défenses, direction artistique).
4. [harmonie.md](harmonie.md) : la Voie du Pacte (bâtiments, créatures, défenses, direction artistique).
5. [economie-et-technologies.md](economie-et-technologies.md) : ressources, chaînes de production, arbre de recherche.
6. [multijoueur-et-diplomatie.md](multijoueur-et-diplomatie.md) : commerce, alliances, guerres idéologiques, espionnage, neutres, événements mondiaux.
7. [equilibrage.md](equilibrage.md) : principes, chiffres de départ, contre-mesures, indicateurs à suivre, risques.

## Décisions de fond proposées (à confirmer par Nils)

| # | Décision | Recommandation | Pourquoi |
| --- | --- | --- | --- |
| D1 | Le choix est-il définitif ? | **Changeable, mais cher** : « Rupture du serment », une fois tous les 30 jours, perte des bâtiments exclusifs (transformés en ruines à reconstruire), traque pendant 7 jours. | Un choix définitif fait peur et bloque les joueurs qui se sont trompés. Un choix gratuit n'a pas de poids. |
| D2 | Quand le Serment a-t-il lieu ? | **Hôtel de ville niveau 3**, soit environ 2 à 4 heures de jeu, après avoir goûté aux deux Voies. | Le joueur connaît alors la construction, les raids et la Dragonnerie. |
| D3 | Tous les joueurs commencent-ils à Sylvaris ? | **Oui.** La Voie du Sceau transforme Sylvaris en « Protectorat de la Secte ». Les autres royaumes de la bible artistique (Ignarys, Nivéria…) viendront plus tard comme cultures, indépendantes de la Voie. | On garde un seul jeu d'assets de départ et on sépare deux idées : la *culture* (où je vis) et la *Voie* (ce que je crois). |
| D4 | Troisième voie ? | **Prévue dans l'architecture, pas développée maintenant.** Les *Sans serment* sont déjà un état jouable mais limité. | Deux Voies bien faites valent mieux que trois Voies moyennes. |
| D5 | Les deux camps peuvent-ils s'allier ? | **Oui**, avec des règles : alliances mixtes possibles, bonus pour les alliances unies, guerres idéologiques en saisons. | Nils ne veut pas deux camps figés. |

Ces recommandations sont appliquées dans tout le dossier. Si Nils en change une, les documents concernés sont indiqués dans chaque section.

## Ordre de lecture conseillé pour Nils

Commencer par ce fichier, puis [progression-et-choix.md](progression-et-choix.md) (le vécu du joueur), puis [secte-x.md](secte-x.md) et [harmonie.md](harmonie.md). Les documents d'économie, d'équilibrage et d'architecture servent surtout à Codex et aux futurs fils de travail.

## Ce que ce dossier ne fait pas

- Aucun code de jeu n'est modifié. Les noms de fichiers et de tables sont des propositions.
- Les chiffres sont des **valeurs de départ** à tester, pas des valeurs finales.
- La bible artistique (`docs/ART_BIBLE.md`) n'est pas modifiée : les palettes proposées ici devront y être reportées par le fil artistique une fois validées.
