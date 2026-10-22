# Salons multijoueurs — protocole v2

Le navigateur ouvre directement un salon après connexion. Les anciennes cartes de
l’entraînement deviennent des terrains multijoueurs : campus EPSI Nantes, Nantes
(château et miroir d’eau), dépôt de conteneurs et stand de tir. Le battle royale
n’est plus proposé et sa création est refusée par le serveur. Les anciens résultats
restent lisibles, sans suppression des comptes ni des historiques.

## Choix de la partie

POST `/api/v2/matches` (compte requis en production) :

```json
{"name":"Drapeaux squad","mode":"capture_the_flag","squad_size":4,"team_count":2,"map_id":"depot"}
```

- Modes : `deathmatch`, `red_vs_blue`, `capture_the_flag`.
- `squad_size` : 1 = solo, 2 = duo, 3 = trio, 4 = squad. Il s’agit du nombre de
  joueurs par équipe, sans bots. Les équipes peuvent être incomplètes au départ.
- `map_id` : `epsi-nantes`, `nantes-chateau`, `depot`, `range`. Si absent, le
  serveur choisit l’une de ces quatre cartes. La réponse et tous les snapshots
  transmettent le terrain réellement utilisé ; le client rend cette même géométrie.
- `team_count` : 2 par défaut, exactement 2 en capture/rouge contre bleu ; 2–8
  initialement en match à mort, où des escouades supplémentaires peuvent s’ouvrir.
- Capture/rouge contre bleu : chaque camp a au plus `squad_size` joueurs ; capacité
  totale de `2 * squad_size`. Match à mort : escouades de même taille et capacité
  globale bornée par les quotas serveur. `max_players` vaut `null` dans ce dernier cas.

Le lobby conserve le mode, la carte et le format choisis dans le navigateur.
La recherche réunit uniquement les mêmes choix et les salons encore en attente.
Le joueur peut créer son propre salon, ou rejoindre un salon affiché. Le placement
est automatique ou demandé explicitement dans l’équipe 1/2, dans la limite des places.
Les participants et leurs équipes sont actualisés depuis le serveur.

## Départ manuel et chef de salon

Le premier joueur qui rejoint devient le chef. Son `player_id` est transmis dans
`host_player_id` (information publique de la socket, pas un identifiant de compte).
L’identité de compte reste issue du ticket à usage unique et la session reste
vérifiée côté serveur. Il n’existe pas de champ client permettant de se déclarer chef.

Deux joueurs présents ne lancent jamais la partie automatiquement. Le chef clique
« Lancer la partie », ce qui envoie sur sa socket :

```json
{"protocol_version":2,"type":"start_match"}
```

Le serveur exige le chef actuel, la phase `waiting` et au moins deux équipes
occupées (deux joueurs minimum). Les équipes n’ont pas besoin d’être complètes.
Refus : `not_host`, `not_enough_players`, ou `match_locked`. Un départ accepté
lance un compte à rebours de 15 s, visible dans le lobby, puis la scène multijoueur.
Un second ordre ne réinitialise pas le compteur.

Si le chef quitte, un autre participant connecté reçoit ce rôle. Un départ qui
laisse moins de deux équipes pendant le compte à rebours remet le salon en attente ;
il faut un nouvel ordre du chef. Une fois la partie lancée, les nouvelles entrées
sont refusées. Une partie vide expire ; pas de reprise d’une partie après refresh.

## Cartes, combat et objectifs

Le serveur utilise les mêmes volumes et sols que les cartes du client. Déplacement,
sauts, points d’apparition, tirs bloqués par les murs et résultats sont autoritaires.
Les deux premiers camps apparaissent à des extrémités distinctes, avec huit positions
distinctes pour deux squads. Les bases des drapeaux viennent de positions libres de
la carte, y compris après un retour automatique ou une capture.

| Mode | Objectif | Réapparition | Fin |
| --- | --- | --- | --- |
| Match à mort | Éliminations de l’équipe | après 3 s | 15 points ou 300 s |
| Rouge contre bleu | Affrontement de deux camps | après 3 s | 20 points ou 300 s |
| Capture du drapeau | Voler le drapeau et le ramener avec son drapeau à la base | après 3 s | 3 captures ou 300 s |

En solo, chaque équipe contient un joueur ; en duo/trio/squad, les alliés partagent
le score et ne se blessent pas. Le score le plus élevé gagne à l’échéance ; égalité =
match nul. Un camp entièrement déconnecté peut perdre par forfait.

Chaque joueur démarre avec une arme utilisable ; les coffres restent accessibles.
La santé (100), le bouclier (50), les munitions (chargeur de 30), les rechargements
(2 s), la cadence minimale (200 ms), les séquences et les touches sont calculés
côté serveur. Un tir applique 35 dégâts. Les indications d’arme/rareté du client
n’augmentent jamais les dégâts sans inventaire attesté par le serveur. Les bots,
véhicules et cinématiques du moteur local ne sont pas des entités synchronisées
par ce protocole ; leurs réglages ne sont pas proposés dans le parcours en ligne.

CTF : prise et capture automatiques à 1,5 m ; un drapeau lâché revient après 15 s
ou au contact d’un allié vivant. Il faut avoir son propre drapeau à la base pour
marquer. Les retours alliés sont résolus avant les captures du même tick.

Le résultat et les participants sont enregistrés dans PostgreSQL. La migration
`0002_squad_support.sql` étend la contrainte de taille à quatre joueurs et permet
les identifiants d’équipes déjà pris en charge par la simulation, sans effacer
les résultats antérieurs. Les comptes et transports restent décrits dans `accounts.md`.

## Vérifications

Contrats : `python backend/scripts/check_contracts.py` et `python contracts/generate_v2.py --check`.
Tests Rust : lancement exclusivement par le chef, transfert du rôle, refus des
modes/cartes retirés, tailles d’équipe, bases et captures sur les quatre cartes,
séparation des apparitions, vraies sockets et sauvegarde de résultats squad.
Tests navigateur : deux comptes réels dans une base isolée, choix mode/carte/squad,
affichage bureau/mobile, attente sans départ automatique, lancement du chef,
compte à rebours, rendu des deux clients, victoire et retour au lobby.
