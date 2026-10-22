# Architecture du back-end — protocole v1

## État initial et plan

Inspection du 21 octobre 2026 : dépôt Git vide sur `main`, aucun commit,
aucun contrat, aucun front-end et aucun AGENTS.md. Rust absent du PATH ;
outils C++ MSVC disponibles. Seuls `backend/` et `contracts/` sont modifiés.

Le front-end a ensuite été récupéré depuis `origin/main` en réunissant les deux
historiques Git initialement indépendants. Son code reste celui du développeur
front-end. Son `OfflineNetwork` n'utilise pas encore ces contrats, et sa physique
locale doit être alignée avant une prédiction multijoueur.

Ordre d'implémentation :
1. Contrat OpenAPI HTTP, JSON Schema WebSocket et guide d'intégration.
2. Configuration validée, démarrage Axum, santé et gestion des lobbies.
3. Identité temporaire par connexion et cycle entrée/sortie/déconnexion.
4. Simulation autoritaire à pas fixe, déplacements et sauts, snapshots séparés.
5. Limites de ressources, observabilité et arrêt propre.
6. Tests unitaires et réseau, validation des contrats, fmt et Clippy.

## Modules

- `api` : routes et erreurs HTTP uniformes.
- `config` : paramètres bornés chargés depuis l'environnement.
- `domain` : DTO publics et messages versionnés ; pas d'accès client à l'état interne.
- `lobby` : registre borné de parties en mémoire et expiration des parties vides.
- `simulation` : état privé d'une partie, intentions, physique et snapshots.
- `game` : équipes, phases, combat, objectifs et résultats v2.
- `combat` : validation des directions et intersection du rayon avec un corps.
- `network` : session WebSocket et limites de débit/taille/temps.
- `observability` : initialisation des logs structurés.

Un processus, une tâche Tokio par partie. Chaque partie possède son état derrière
un mutex court ; aucun verrou n'est conservé pendant une attente réseau. Les
intentions remplacent la commande en attente du joueur : aucune file illimitée.
Les boucles de simulation et de publication ont des fréquences indépendantes.
Un canal `watch` conserve seulement le dernier snapshot sérialisé une fois par
partie. Chaque socket a un délai d'écriture et ne bloque pas les autres sockets.

La simulation avance d'un pas fixe et ignore les ticks manqués, sans rattrapage
non borné. Sous surcharge le temps simulé peut donc ralentir ; on mesure les
dépassements avant toute optimisation. Le tick et `server_time_ms` (temps simulé)
servent à l'interpolation. La séquence traitée sert à une future réconciliation.

## Responsabilités

Le serveur crée les identités temporaires, attribue les places, vérifie les
commandes, calcule les positions/vitesses, le sol, les limites de l'arène et les
sauts, et supprime les joueurs déconnectés. Santé, bouclier et munitions sont des
valeurs contrôlées par le serveur. La v1 conserve ses ressources fixes ; la v2
applique dégâts, éliminations, rechargement, réapparition et objectifs.

Le client gère l'affichage, les contrôles, l'interpolation et éventuellement une
prédiction visuelle. Il envoie uniquement des intentions. Il utilise les contrats
de `contracts/`, jamais les structures privées de Rust.

## Limites assumées

Aucune authentification de compte, reprise de session, persistance, recherche
automatique d'adversaires, anti-triche complet ou collision entre joueurs.
Les seules collisions sont le sol et les limites de l'arène ; les tirs utilisent
des sphères corporelles sans obstacles ni compensation de latence.
Toutes les données disparaissent au redémarrage. La v1 reste une arène ouverte
(`active`). La v2 ajoute attente, compte à rebours, combat et résultats : voir
`contracts/modes-v2.md`. Le BR est limité à 8 équipes de 3 joueurs au maximum.

Le protocole est fixé par l'URL `/api/v1/ws` ou `/api/v2/ws`, sans changement
incompatible des enveloppes v1. Chaque partie sérialise uniquement la version
qu'elle expose. Les tableaux de joueurs/intentions/tirs sont bornés par capacité.

Le serveur écoute sur loopback par défaut. Une mise en ligne publique nécessite
un proxy TLS, une politique d'origine explicite, des limites par IP au proxy et
une authentification adaptée. Les quotas globaux du prototype ne remplacent pas
ces protections. Aucun secret ni contenu de commande n'est journalisé.
