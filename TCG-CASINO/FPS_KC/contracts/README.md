# Contrats partagés v1

**Modes compétitifs v2** : voir `modes-v2.md`, `websocket.v2.schema.json` et
`protocol-v2.ts`. Les routes et les messages v1 décrits ici restent disponibles.
`python contracts/generate_v2.py` régénère le schéma et les exemples v2 ;
`--check` vérifie leur cohérence sans écrire.

**Comptes et persistance** : `accounts.md` décrit inscription, connexion,
profils, sessions et résultats ; `accounts.ts` expose les types HTTP.
Le message v2 optionnel `authenticate` utilise un ticket à usage unique avant
`join`. Le parcours invité et les messages v1 restent disponibles.

Sources de vérité : `openapi.yaml` pour HTTP, `websocket.schema.json` pour les
messages texte WebSocket. Les enveloppes client et serveur sont séparées via
`#/$defs/ClientMessage` et `#/$defs/ServerMessage`. Le schéma racine valide les deux.
Les propriétés inconnues sont rejetées. Le JSON Schema Draft 2020-12 permet la
génération de types TypeScript (ex. `json-schema-to-typescript`) sans importer Rust.
`protocol.ts` fournit les types correspondants et `examples.json` des échanges
validables. Les tests du back-end valident ses messages contre ce schéma.

## Parcours d'intégration

1. `GET /health/ready`, puis `POST /api/v1/matches` avec
   `{"name":"Arène de test","max_players":8}`. Conserver `match_id`.
2. Ouvrir `ws://127.0.0.1:3000/api/v1/ws`. Attendre `hello` et conserver `player_id`.
3. Envoyer `join` avec le `match_id` et un `display_name` ; attendre `joined`.
4. Envoyer `input` à 30–60 Hz et interpoler les `snapshot` reçus à 20 Hz par défaut.
5. Envoyer `leave`, attendre `left`, puis rejoindre une autre partie sur la même
   socket si souhaité. Fermer la socket supprime aussi le joueur.

Toutes les enveloppes ont `protocol_version: 1` et un discriminant `type`.
Une version différente produit `unsupported_version` puis une fermeture 1008.
Les changements incompatibles nécessiteront une nouvelle version négociée et une
coordination front/back. Aucun contrat précédent n'existait lors de cette création.

## Autorité et coordonnées

Le client envoie uniquement `move_x`, `move_z` entre -1 et 1 et `jump` booléen.
Le serveur normalise la diagonale, applique une vitesse de 6 unités/s, une gravité
de 20 unités/s² et une impulsion de saut de 8 unités/s. Une unité représente un
mètre. Repère droit : Y vers le haut, sol Y=0, X/Z dans [-50,50]. Position initiale
déterministe dans l'arène ; pas de collisions entre joueurs dans cette tranche.
Les axes sont des axes monde, la caméra reste une responsabilité client.

`sequence` est un entier sûr JavaScript de 1 à 9007199254740991, strictement
croissant pendant une présence dans une partie ; il repart à 1 après `left`.
Les séquences répétées ou anciennes sont rejetées. `last_processed_sequence`
vaut 0 avant le premier tick appliquant une commande. Les entrées successives
avant un tick sont regroupées : la dernière direction et la demande de saut
cumulée sont appliquées, avec l'acquittement de la dernière séquence.
`jump: true` est une demande ponctuelle consommée au prochain tick. Elle est
ignorée en vol et ne reste pas en attente jusqu'à l'atterrissage.

La direction est conservée pendant 250 ms après le dernier input, puis remise à
zéro. Le temps est mesuré côté serveur. La physique est indépendante de la
fréquence des commandes. Le client ne peut transmettre ni position, ni dégâts,
ni santé, ni bouclier, ni munitions. Leurs valeurs initiales sont 100, 50 et 30 ;
le combat n'est pas implémenté. Les snapshots représentent tous les joueurs.

`tick` augmente à chaque pas de simulation, `server_time_ms` est le temps simulé
depuis la création de la partie (pas une date UTC). Les snapshots sont des états
complets ; il est permis d'en sauter. Utiliser le tick pour ignorer les anciens
états et interpoler entre les nouveaux. La prédiction et la réconciliation
visuelles pourront utiliser `last_processed_sequence` et les mêmes constantes.

## Cycle et erreurs

Une connexion possède une identité temporaire UUID v4, sans compte, secret,
authentification ni reconnexion. Elle ne peut être présente que dans une partie.
`join` attend une partie existante, non pleine et un nom de 1–24 caractères
Unicode sans espaces extérieurs ni caractères de contrôle. Un nom de partie
suit les mêmes règles avec 48 caractères. Les noms ne sont pas uniques et
doivent être rendus comme du texte par le client.

`joined` contient un snapshot initial ; seuls les snapshots de cette partie
suivent. `left` confirme le retrait. Une seconde demande `leave` renvoie
`not_joined`. Une partie vide expire après 60 secondes par défaut ; la liste et
le détail peuvent donc ne plus la contenir. Toutes les parties ont le statut
`active` : aucun écran ready/start ni résultat de match côté serveur.

Erreurs WebSocket : `invalid_message`, `unsupported_version`, `invalid_name`,
`not_found`, `match_full`, `already_joined`, `not_joined`, `invalid_sequence`,
`rate_limited`, `shutting_down`. Une erreur conserve la connexion sauf version
incompatible ou débit dépassé. Les messages invalides comptent dans le débit.
`ping` applicatif renvoie `pong` avec le même `nonce` ; le client mesure le RTT
avec son horloge monotone. Le serveur journalise le RTT de ses propres pings
de contrôle toutes les 5 s. Un pong de contrôle valide ou un message texte
renouvelle le délai d'inactivité de 15 s.

Limites : JSON texte de 2048 octets, trames de 2048 octets, 120 messages/trames
par fenêtre glissante d'une seconde par socket. Les entrées binaires sont
refusées (fermeture 1003), les messages trop grands interrompent la connexion au
niveau transport (une fermeture propre n'est pas garantie). Les erreurs de
JSON/champs produisent `invalid_message`. Une écriture
de plus de 2 s ou 15 s sans activité valide ferme la connexion. Les fermetures
de politique (débit/inactivité/version) utilisent 1008 ; arrêt serveur 1001.
Les snapshots en retard sont remplacés par le plus récent, jamais empilés.

## Configuration et responsabilités front/back

Le serveur impose les capacités, positions, collisions sol/bords, ressources et
séquences. Le client assure rendu, caméra, saisie et interpolation. Il ne doit
pas supposer qu'un joueur reste connecté entre deux snapshots.

Le serveur écoute sur `127.0.0.1:3000`. Les origines navigateur par défaut sont
`http://localhost:5173` et `http://127.0.0.1:5173` ; `ALLOWED_ORIGINS` les remplace.
Une origine présente et non autorisée est refusée en HTTP et WebSocket. Les
clients natifs peuvent omettre Origin. CORS autorise GET/POST et Content-Type,
sans credentials. Le quota HTTP de création est global : 10/s, rafale de 20.
Le corps HTTP est limité à 2048 octets. Les routes inconnues répondent 404 et
les méthodes incorrectes 405 avec l'enveloppe d'erreur commune.

Voir `backend/README.md` pour les commandes et toutes les variables de lancement.
