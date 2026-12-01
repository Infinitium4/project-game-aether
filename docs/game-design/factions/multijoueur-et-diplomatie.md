# Multijoueur, diplomatie et monde d'AEDROMA

_Fait partie du dossier [Voies d'AEDROMA](README.md). Rien de ceci n'existe encore : le jeu n'a ni comptes ni combat entre joueurs. Ce document fixe les règles pour que les systèmes solo soient construits dans la bonne direction._

## 1. Principe : un monde politique, pas deux équipes

Les joueurs ne sont pas rangés dans deux équipes figées. Il existe **quatre niveaux** d'appartenance, qui se croisent :

1. **La Voie** de chaque royaume (Sans serment, Sceau, Pacte, plus tard Affranchis).
2. **L'alliance** (le clan de joueurs), qui peut être mixte.
3. **La coalition**, regroupement d'alliances avec une bannière et un but.
4. **La Balance d'AEDROMA**, l'état du monde, qui résume ce que font tous les joueurs.

## 2. Réponses aux questions de Nils

### Un royaume de la Secte peut-il commercer avec un royaume harmonieux ?

**Oui, mais pas librement.** Le commerce entre camps opposés passe par les **Ports francs**, des îles neutres tenues par la Guilde des Vents (PNJ). Taxe de 20 % entre camps opposés, 5 % entre membres d'une même alliance. Les ressources propres (Éther raffiné, Sève d'Aube) y sont les plus demandées. Un joueur du Sceau qui vend beaucoup au Pacte perd un peu de Faveur auprès de la Secte (événement « Le collabo »), et inversement : le commerce a un prix politique, pas seulement économique.

### Les joueurs peuvent-ils former des alliances malgré leurs différences ?

**Oui.** Trois types d'alliances, déduits automatiquement de la composition :

| Type | Composition | Bonus | Limite |
| --- | --- | --- | --- |
| **Ordre** (Sceau) ou **Cercle** (Pacte) | 80 % ou plus d'une même Voie | Bonus de Voie partagé (par exemple +5 % de production d'Éther ou de Sève pour tous) ; accès aux guerres idéologiques de son camp | Moins de commerce interne utile |
| **Concordat** (mixte) | Ni l'un ni l'autre | Commerce interne sans taxe, dons de troupes de l'autre Voie (un joueur du Pacte peut recevoir un templier d'un allié), espionnage de défense partagé | Ne participe pas aux fronts idéologiques, la Secte et les clans les regardent avec méfiance |
| **Compagnie libre** | Alliance de Sans serment ou d'Affranchis | Accès privilégié aux Ports francs | Pas d'unités exclusives |

### Existe-t-il des guerres idéologiques ?

**Oui, en saisons.** Toutes les 4 semaines, une **Saison des Fronts** ouvre des îles disputées sur la carte du monde (les *Îles des Sept Nuits*, ruines de la guerre). Les Ordres et les Cercles attaquent les îles disputées pour gagner de l'influence pour leur camp. À la fin de la saison, le camp gagnant contrôle ces îles (bonus de ressources pour ses membres, décor du monde modifié) et la Balance d'AEDROMA bouge. Les Concordats peuvent rester neutres ou **louer leurs services** à un camp (mercenaires).

Les guerres idéologiques sont **opt-in** : un joueur qui ne veut que construire n'est pas obligé d'y aller. Les attaques entre joueurs restent asynchrones (on attaque une copie de la base, comme dans Clash of Clans).

### Certaines ressources sont-elles échangées entre les deux camps ?

**Oui** : l'Éther raffiné et la Sève d'Aube, plus les **reliques** (plans volés, œufs rares). Voir la règle d'interdépendance dans [economie-et-technologies.md](economie-et-technologies.md) : les échanges sont utiles mais jamais obligatoires.

### Les joueurs peuvent-ils espionner ou saboter leurs adversaires ?

**Oui, avec des limites strictes** pour que ce ne soit jamais frustrant :

| Opération | Qui | Effet | Limite |
| --- | --- | --- | --- |
| **Reconnaissance** | Tous (Sceau moins cher) | Voir la base d'un joueur avec ses niveaux réels | 3 par jour |
| **Sabotage** | Sceau (Chancellerie) | Une défense de la cible tire 30 % moins vite pendant la prochaine attaque | Jamais de destruction, jamais de vol direct de ressources ; une fois par jour par cible |
| **Vol de plans** | Sceau | Obtenir une relique (si la cible a une recherche que l'on n'a pas) | Très rare, chance faible |
| **Fausse piste** | Pacte (Cercle de brume) | Les espions ennemis voient de faux bâtiments | Passif |
| **Esprits gardiens** | Pacte | Chance de capturer un espion ; le joueur capturé perd son espion et l'autre gagne un petit butin | Passif |

**Lien avec le jeu actuel** : un espion capturé apparaît sur l'île de la victime comme un villageois suspect que les gardes poursuivent (incident « fuite » de `incidents.ts`). C'est lisible et drôle, dans le ton actuel.

### Peut-on changer de faction ?

**Oui**, par la Rupture du serment (une fois tous les 30 jours, avec un coût et une traque de 7 jours). Détails dans [progression-et-choix.md](progression-et-choix.md). En multijoueur, le joueur est marqué *Renégat* pour son ancien camp pendant 7 jours : ses anciens alliés de Voie peuvent l'attaquer avec un bonus de butin.

### Existe-t-il des factions neutres ?

**Oui, trois sortes :**

1. **Les Sans serment** : joueurs qui n'ont pas encore choisi (plafonnés au HDV 4).
2. **Les PNJ neutres** : la **Guilde des Vents** (marchands du dirigeable, tient les Ports francs) et les **Cités libres** (îles PNJ qui recrutent des mercenaires et proposent des quêtes).
3. **Les Affranchis** (troisième Voie, plus tard) : voir §4.

### Peut-on créer des coalitions indépendantes ?

**Oui.** Plusieurs alliances peuvent fonder une **Coalition** avec un nom, une bannière et un **but déclaré** choisi dans une liste : *Défendre les créatures*, *Servir la Secte*, *Neutralité armée*, *Libérer les îles*. Le but déclaré compte pour la Balance d'AEDROMA. Une coalition peut changer de but, ce qui déclenche un événement visible par tout le monde (« La Coalition du Vent d'Est a rejoint la Secte »). C'est la façon la plus forte pour les joueurs d'écrire l'histoire du monde.

## 3. La Balance d'AEDROMA et les événements mondiaux

**Idée.** Une jauge mondiale, calculée chaque semaine par le serveur, mesure l'influence de chaque camp : îles contrôlées, guerres gagnées, quêtes, tributs livrés à la Secte, pactes scellés. Elle n'est pas un score à gagner : c'est la **météo politique** du monde.

| État de la Balance | Effet pour tous |
| --- | --- |
| **Floraison** (Pacte dominant) | Plus de créatures sauvages, migrations, la Secte envoie des raids plus durs aux joueurs du Pacte (elle se sent menacée) |
| **Équilibre** | Commerce moins taxé, fêtes |
| **Nuit de fer** (Sceau dominant) | Le ciel s'assombrit sur la carte du monde, la Secte offre des récompenses de grade, les créatures sauvages se cachent ou deviennent agressives |

**Mécanique anti-déséquilibre** : le camp minoritaire reçoit de petits bonus (recrutement moins cher, événements d'aide), pour éviter qu'une Voie disparaisse du monde.

**Événements mondiaux scénarisés** (une à trois fois par an), dont l'issue dépend des joueurs :

- **La Huitième Nuit** : la Secte X tente un grand rituel. Si les joueurs du Pacte et les Concordats l'arrêtent (objectif commun), le monde reçoit une Floraison longue. Sinon, la Nuit de fer s'installe, et les joueurs du Sceau obtiennent une unité légendaire.
- **Le Réveil du Vieux Dragon** : un dragon ancien se réveille et choisit un camp selon la Balance. Il peut rejoindre (temporairement) l'alliance qui a le plus de Confiance des créatures, ou ravager les îles les plus souillées.
- **La Tempête d'éther** : une tempête traverse la carte ; les joueurs doivent choisir d'abriter des réfugiés (Pacte, +Confiance) ou de récolter l'éther libéré (Sceau, +Éther, +Souillure).

## 4. La troisième voie : les Affranchis (proposée pour plus tard)

**Concept** : des royaumes qui refusent à la fois la Secte et le Pacte. Commerçants, contrebandiers, pirates du ciel, mercenaires. Leur force : le commerce (pas de taxe aux Ports francs), les mercenaires (louer des unités des deux Voies), la mobilité (déménager leur île sur la carte). Leur faiblesse : ni grades ni pactes, aucune unité exclusive puissante, cible des deux camps.

**Pourquoi c'est intéressant** : ça donne une vraie réponse « ni l'un ni l'autre » et ça nourrit le commerce entre les deux camps. Le bateau pirate de Nils et la Guilde des Vents en sont des bases naturelles.

**Pourquoi pas maintenant** : ça triple le travail d'équilibrage et d'assets. L'architecture de données le permet sans rien casser : on l'ajoutera quand les deux premières Voies seront équilibrées.

## 5. Données serveur (indicatif)

| Table | Contenu |
| --- | --- |
| `alliances`, `alliance_members` | Nom, bannière, type calculé, rôles |
| `coalitions`, `coalition_members` | But déclaré, historique des changements |
| `trade_offers` | Offres sur les Ports francs : ressource, quantité, prix, taxe, échéance |
| `espionage_ops` | Opération, attaquant, cible, résultat, date (pour limiter et tracer) |
| `world_balance` | Valeur par semaine, état, contributions par camp |
| `world_events` | Événement, phase, objectifs collectifs, résultat |
| `fronts`, `front_islands` | Saison, îles disputées, contrôle |

## 6. Risques propres au multijoueur

- **Un camp qui domine** : la Balance et le bonus du camp minoritaire l'amortissent. Indicateur à suivre : répartition des Voies chaque semaine (voir [equilibrage.md](equilibrage.md)).
- **Harcèlement** : protection de 12 h après une attaque subie, sabotage plafonné, aucune destruction permanente, pas d'attaque possible d'un joueur beaucoup plus faible.
- **Coût serveur** : les combats entre joueurs doivent être simulés de façon déterministe et vérifiés par le serveur ; à prévoir comme chantier technique séparé.
