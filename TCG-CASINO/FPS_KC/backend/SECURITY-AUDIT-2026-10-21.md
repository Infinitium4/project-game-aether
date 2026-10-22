# Audit de sécurité — 21 octobre 2026

Périmètre : interface React/Three.js, API Axum, authentification, administration,
WebSockets, simulation, PostgreSQL, dépendances, scripts de publication et configuration
Caddy de la VM LAN. Les essais d’écriture utilisent une base distincte `*_test` et des
comptes de test. Aucun essai de saturation n’est effectué sur les joueurs en production.
Les modifications d’administration de `4ebbb3d` et `41863b2` sont conservées ; les
marqueurs de conflit déjà présents dans le dernier push sont résolus.

| Constat | Correction et preuve |
| --- | --- |
| Identifiants et sessions transmis en HTTP sur le LAN | HTTPS avec l’autorité locale Caddy, redirection HTTP vers une destination fixe, refus HTTP côté comptes, vérification TLS du déploiement avec la racine publique. |
| Secret de session accessible depuis `sessionStorage` | Cookie sans domaine `HttpOnly`, `SameSite=Strict`, `Secure` en HTTPS, limité à `/api/v2`. Stockage Web limité au serveur et à l’échéance. Réponse navigateur sans secret. Migration ponctuelle des anciens jetons. |
| Risque de requêtes forgées avec la nouvelle authentification par cookie | Origine explicitement autorisée exigée pour les mutations navigateur, CORS avec liste précise, refus des origines absentes, `null` ou étrangères. Cookie utilisateur distinct des jetons administrateurs. |
| API invitée accessible malgré le retrait du bouton | `REQUIRE_AUTH_FOR_V2=true` en production ; création et accès aux parties authentifiés ; API v1 désactivée. Stockage absent ne réactive jamais les invités. Le client transmet maintenant l’identité du compte à la partie. |
| Dégâts calculés à partir d’une arme/rareté annoncées par le client | Les parties réseau appliquent les dégâts de base du serveur (35), sans bonus fondé sur une possession d’arme non prouvée. Régression avec une fausse arme sniper légendaire. Les variantes d’armes locales restent disponibles en entraînement. |
| Sockets non authentifiées gardées ouvertes par des pings | Échéance d’authentification de 5 secondes, indépendante de l’activité, et quota par IP (16 par défaut), en plus du quota global et des limites de messages existantes. |
| Génération de captchas sans budget de requêtes | Génération incluse dans le budget existant : 10 requêtes sensibles par minute/IP, 100 au total ; refus 429 vérifié. |
| Absence d’en-têtes de protection du contenu | CSP sans scripts externes/inline/eval, interdiction des frames et objets, `nosniff`, politique de référent et permissions limitées. Caméra conservée pour l’origine du jeu. |
| Une modification des cartes embarquées pouvait ne pas reconstruire le serveur | `backend/maps` ajouté aux chemins déclenchant le build Rust ; test du déploiement incrémental. |
| Configuration administrateur perdue au prochain déploiement | Conservation de `ADMIN_ACCOUNTS`, fichier d’environnement en mode 600. Les secrets et clés privées ne sont jamais inclus dans les artefacts publics. |
| Échec pendant l’activation d’une release | Restauration du lien précédent et de sa configuration d’authentification/proxy ; contrôle de santé HTTPS avec validation du certificat. |

L’actualisation valide la session sur le serveur. Une réponse de validation ne réémet
pas le cookie, afin de ne pas le restaurer après une déconnexion concurrente. Déconnexion,
révocation et changement du mot de passe restent effectifs côté serveur et sur les sockets.

Vérifications effectuées :

- Frontend : 118 tests, typecheck et build de production.
- Rust : formatage, Clippy sans avertissement, 35 tests unitaires et 12 tests d’intégration.
- PostgreSQL : 8 tests explicites, dont cookies/CSRF, propriété des résultats,
  révocation, tickets à usage unique, limites et délai d’authentification WebSocket.
- Navigateur réel : cookie HttpOnly, absence de secret dans JSON/stockage, profil à jour
  après refresh, identité authentifiée en partie, panne réseau, déconnexion et révocation.
- Contrats OpenAPI 3.1 et exemples JSON Schema validés ; configuration Caddy validée
  sur la VM ; syntaxe des scripts et simulation Linux de publication validées.
- `npm audit` (production et développement) : aucune alerte au jour de l’audit.
  OSV : aucune alerte pour les 260 versions de crates publiques du fichier Cargo.lock.
  Cela indique l’état des bases d’avis consultées, pas une garantie d’absence de faille.

La revue n’a pas identifié de requêtes SQL construites depuis une entrée utilisateur,
de rendu HTML brut de données utilisateur, ni de modification des scores/résultats
par les API de profil. Les résultats d’un autre compte restent inaccessibles.
Les limites existantes sur les corps, séquences, mouvements, munitions, tickets et
sessions restent appliquées et testées.

Limites restantes :

- La racine locale doit être approuvée sur chaque appareil via un canal vérifié.
  Ce certificat ne fournit pas la confiance publique d’un domaine enregistré.
- Le réseau demeure local. Pas de domaine, NAT, protection DDoS distribuée ou garantie
  de capacité. Plusieurs joueurs derrière la même IP partagent le quota configurable.
- Le système de butin réseau n’atteste pas encore la possession des armes côté serveur ;
  leurs bonus réseau restent donc désactivés. Ce travail est nécessaire avant de rétablir
  des dégâts variables sûrs.
- Pas de MFA, récupération de compte ou sauvegarde PostgreSQL externalisée automatique.
  Une panne forcée pendant une indisponibilité PostgreSQL peut perdre les résultats
  non confirmés en mémoire. Le compte opérateur/runner demeure une autorité de déploiement.
- Les règles natives de protection de branche sont indisponibles pour ce dépôt privé
  avec l’offre GitHub actuelle. Les scripts et instructions imposent le passage par
  `test`, mais un contributeur autorisé peut encore pousser directement sur `main`.
- Les identifiants ayant déjà transité sur l’ancien accès HTTP peuvent être renouvelés
  depuis la page de compte après activation de HTTPS.

Références : [OWASP, sessions](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html),
[OWASP, WebSocket](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html),
[Caddy, HTTPS et autorité locale](https://caddyserver.com/docs/automatic-https).
