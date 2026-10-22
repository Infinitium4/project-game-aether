# Comptes, profils et résultats persistants

Extension HTTP v2 et message WebSocket optionnel `authenticate`. La v1 reste compatible en développement ; elle est désactivée quand un compte est exigé. PostgreSQL est nécessaire : sans `DATABASE_URL`, ces routes répondent
503 `auth_unavailable` et les arènes de développement continuent à fonctionner.
Aucun compte ni mot de passe de démonstration n'est créé au démarrage.

## Parcours front-end

1. Charger `GET /api/v2/auth/captcha`, puis `POST /api/v2/auth/register` avec
   `username`, `password`, `captcha_id`, `captcha_answer` et éventuellement `display_name`.
2. Ou `POST /api/v2/auth/login` avec `username` et `password`.
3. Le navigateur envoie `X-FPS-Browser-Session: 1` et `credentials: include`.
   Le serveur pose `fps_kc_session`, cookie sans domaine, `HttpOnly`, `SameSite=Strict`,
   `Path=/api/v2`, `Secure` sur HTTPS, valable au plus 7 jours. La réponse contient le
   profil et l’échéance, avec `access_token` vide. Aucun secret dans le stockage Web.
   Toute mutation depuis le navigateur exige une origine explicitement autorisée.
   Les clients natifs peuvent conserver `Authorization: Bearer TOKEN` sans cet en-tête.
4. `GET /api/v2/profile`, `PATCH /api/v2/profile`, `GET /api/v2/profile/stats`,
   `GET /api/v2/profile/results?limit=20&before=UUID`.
5. `POST /api/v2/auth/ws-ticket` avec le cookie ou Bearer donne un ticket à usage
   unique, valable 30 secondes. Ouvrir `/api/v2/ws`, attendre `hello`, puis envoyer :

```json
{"protocol_version":2,"type":"authenticate","ticket":"64_caracteres_hexadecimaux"}
```

Le serveur répond `authenticated` avec `user_id`, `player_id` et `display_name`.
L'identité de joueur de la socket reste stable ; l'identité de compte est
associée uniquement côté serveur. S'authentifier avant `join`, une seule fois
par socket. Le nom du profil remplace le nom libre de `join` pour ce joueur.
Le ticket ne peut être rejoué, même après déconnexion. Le même compte ne peut
participer deux fois à une même partie. Les sessions expirées/révoquées ferment
les sockets associées ; une vérification périodique couvre aussi l'expiration.

`POST /api/v2/auth/logout` révoque la session courante ; `logout-all` toutes les
sessions du compte. `POST /api/v2/auth/password` exige `current_password` et
`new_password`, change le hachage et révoque toutes les sessions. Retour 204
pour ces opérations ; se reconnecter après changement de mot de passe.

## Validation et limites

- `username` : 3–24 caractères ASCII `[a-zA-Z0-9_]`, normalisé en minuscules ;
  unique indépendamment de la casse.
- Nouveau mot de passe : 12 caractères minimum, 128 octets UTF-8 maximum ;
  aucune troncature ni suppression des espaces. Connexion : 1–128 octets.
- `display_name` : règles de nom v1, 1–24 caractères Unicode.
- Profil modifiable : `display_name`, `bio` (0–160 caractères, texte simple sans
  contrôles), `avatar_color` (`#RRGGBB`). Une mise à jour vide est refusée.
  Identifiant de compte, statistiques, nom de connexion et résultats ne sont
  jamais modifiables par cette route. Pas de stockage de photos ou de données
  faciales dans cette première implémentation.
- Corps HTTP : 2048 octets comme les autres routes. Réponses sensibles avec
  `Cache-Control: no-store`. CORS autorise les cookies, Authorization, X-FPS-Browser-Session et PATCH, uniquement pour les origines configurées.
- Captcha et tentatives de mot de passe partagent le budget : 10/minute/IP et 100/minute au total ; travail
  Argon2id limité à quatre tâches simultanées, exécutées hors des ticks.
- Session : secret aléatoire de 256 bits, valable 7 jours, révocable et stocké
  uniquement sous forme de SHA-256 en base. Un hachage rapide convient aux
  secrets de session aléatoires ; les mots de passe utilisent Argon2id salé,
  19 MiB, 2 passes, parallélisme 1.

## Transport et déploiement

Les opérations de compte exigent HTTPS ou un accès via localhost (par exemple
le tunnel SSH documenté dans `backend/ops/README.md`). Les mots de passe et les
Bearer ne doivent pas passer par l'adresse HTTP du réseau local.
`AUTH_ALLOW_INSECURE_HTTP=true` est réservé aux tests/développements isolés.
Les en-têtes de proxy ne sont fiables que depuis le proxy loopback.

`REQUIRE_AUTH_FOR_V2=true` exige un compte pour créer
ou rejoindre une partie v2. Le défaut est `false` pour préserver le client invité
en développement. La production active ce réglage et désactive les routes v1 ; une base absente ne réactive jamais les invités.
La liste et la consultation des lobbies restent publiques. Les identités v1
temporaires ne sont jamais présentées comme des comptes authentifiés.

## Résultats

Seules les parties v2 effectivement terminées produisent un résultat. Le serveur
capture équipes, scores, participants, éliminations, morts, dates UTC et résultat
autoritaire. L'association au compte vient de l'authentification de la socket,
jamais d'un `user_id` envoyé dans `join` ou d'un score fourni par le client.

L'enregistrement du résultat et de ses participants est transactionnel et
idempotent par `match_id`. Les statistiques sont calculées depuis ces données
canoniques ; rejouer une écriture ne double pas les victoires ni les éliminations.
Une partie interrompue avant sa fin ne compte pas comme une partie terminée.

L'écriture asynchrone n'attend jamais dans le tick. Pendant une panne de base,
les résultats restent en attente dans leurs parties bornées et sont réessayés ;
ces parties ne sont pas expirées avant confirmation d'écriture. L'historique
HTTP ne retourne que des transactions commitées. Un arrêt forcé pendant une
panne de base peut encore perdre les résultats en mémoire non confirmés.

`GET /api/v2/results/{match_id}` exige une session du compte ayant participé.
Les autres comptes reçoivent 404. L'historique est paginé par date de fin puis
UUID, 1–100 résultats par page ; `next_cursor` est un UUID de résultat appartenant
au compte. Les statistiques exposent parties, victoires, nuls, éliminations et
morts. Aucun classement compétitif certifié n'est annoncé.

Pas encore de vérification d'adresse e-mail, récupération de mot de passe,
MFA ou reconnexion à une partie en cours.

L’interface navigateur propose inscription, connexion, modification du profil,
historique, statistiques, changement de mot de passe et déconnexion des sessions.
Après actualisation, le client relit uniquement le serveur et l’échéance dans
`sessionStorage`, puis valide le cookie avec `GET /api/v2/auth/session` avant de
revenir au menu. Les anciens jetons v1 de l’onglet sont migrés une fois et effacés.
Une session expirée ou révoquée est rejetée ; une panne réseau permet de réessayer.
Déconnexion et changement de mot de passe révoquent les sessions concernées et
suppriment le cookie. Le client authentifie sa socket avant de rejoindre ; lorsque
les comptes sont exigés, une socket sans authentification ferme après 5 secondes,
même si elle envoie des pings. La limite est de 16 sockets par IP (configurable)
et 256 au total par défaut. La photo reste traitée uniquement dans le navigateur.
Actualiser une partie ramène au menu du compte ; la partie n’est pas reprise.

La VM utilise `https://172.16.120.115`, avec une autorité locale Caddy à approuver
sur chaque appareil. Les comptes HTTP distants sont refusés. L’administration est
réservée au tunnel SSH et à des comptes administrateurs individuels, distincts des
comptes de jeu ; voir `backend/ops/README.md`.

Référence des paramètres de hachage :
[OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
