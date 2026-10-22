# Serveur FPS — arène libre et modes compétitifs

Serveur Rust stable, Tokio et Axum. HTTP et WebSocket JSON, parties en mémoire,
identités temporaires, déplacements et sauts autoritaires. La v2 ajoute capture
du drapeau, rouge contre bleu, match à mort, en solo/duo/trio/squad,
avec tirs, rechargement, scores et fin de partie calculés côté serveur.
Le front-end inclut un mode entraînement local et un client multijoueur v2.
Avec PostgreSQL configuré, les comptes, profils et résultats terminés survivent
aux redémarrages. Les parties en cours restent en mémoire. Inscription,
connexion et changement de mot de passe sont reliés au serveur ; les invités
restent compatibles. Voir `../contracts/accounts.md` et `ops/README.md`.

**Solo/duo/trio/squad désigne la taille des équipes (1/2/3/4 joueurs)**, sans bots. Les règles et
paramètres complets sont dans `../contracts/modes-v2.md`.

## Lancer

Avec Rust stable (Cargo) et les outils natifs de compilation installés :

```powershell
cd backend
$env:RUST_LOG = 'fps_backend=info,tower_http=info'
cargo run --locked
```

Sur cette machine, une chaîne Rust a été installée localement, sans modification
du PATH système. Depuis `backend/`, activer cette chaîne pour le terminal courant :

```powershell
$env:CARGO_HOME = Join-Path $PWD '.tools\cargo'
$env:RUSTUP_HOME = Join-Path $PWD '.tools\rustup'
$env:PATH = "$env:CARGO_HOME\bin;$env:PATH"
cargo run --locked
```

Le serveur écoute sur `http://127.0.0.1:3000`. Ctrl+C déclenche l'arrêt des
simulations, ferme les WebSockets et attend leur nettoyage.

Sous Linux/macOS : `RUST_LOG=fps_backend=info,tower_http=info cargo run --locked`.
Les valeurs de `.env.example` sont à exporter dans le shell : aucun fichier
`.env` n'est chargé automatiquement.

| Variable | Défaut | Valeurs acceptées |
| --- | --- | --- |
| `BIND_ADDR` | `127.0.0.1:3000` | adresse IP:port, pas de nom DNS |
| `TICK_HZ` | `60` | 10–128 |
| `SNAPSHOT_HZ` | `20` | 1–60 et ≤ TICK_HZ |
| `MAX_MATCHES` | `32` | 1–1024 |
| `MAX_CONNECTIONS_PER_IP` | `16` | 1–1024 WebSockets simultanés par IP |
| `MAX_CONNECTIONS` | `256` | 1–4096 WebSockets simultanés |
| `EMPTY_MATCH_TTL_SECS` | `60` | 1–3600 secondes depuis création ou dernier départ |
| `ALLOWED_ORIGINS` | localhost et 127.0.0.1 sur port 5173 | origines HTTP(S) explicites séparées par virgules, sans slash final |
| `RUST_LOG` | `fps_backend=info` si absent | filtre tracing |
| `DATABASE_URL` | absent | PostgreSQL ; migrations SQLx au démarrage, aucun compte de démonstration |
| `REQUIRE_AUTH_FOR_V2` | `false` | `true` impose un compte pour créer/rejoindre en v2 et désactive la v1 ; stockage manquant = service indisponible |
| `AUTH_ALLOW_INSECURE_HTTP` | `false` | `true` uniquement pour les tests isolés ; comptes en HTTPS ou tunnel SSH sinon |

La fréquence 60/20 Hz est un point de départ configurable, pas une capacité
certifiée. Logs par partie toutes les 10 s : temps moyen/max de simulation,
ticks dépassant leur budget et nombre de joueurs. En `debug`, RTT des pings
WebSocket ; en `trace`, octets et temps de construction des snapshots.
`tower_http=debug` montre la durée des requêtes HTTP. Aucun benchmark de charge
compétitif n'a encore été effectué.

## Essai HTTP

Les tests PostgreSQL sont séparés des tests sans base :

```powershell
# TEST_DATABASE_URL doit désigner une base dédiée dont le nom finit par _test.
cargo test --locked --test persistence -- --ignored
```

Chaque test crée son propre schéma, applique les migrations et supprime ce
schéma à la fin. Ces tests couvrent comptes, mots de passe, révocation, tickets
concurrents, WebSockets authentifiés, résultats atomiques/idempotents et
relecture après recréation du serveur. Ne pas utiliser la base de production.

Le contrôle navigateur optionnel `tests/browser-accounts.cjs` utilise Playwright
installé dans `.tools/browser`, le front-end Vite local et un serveur configuré
sur la base de test. Il vérifie inscription, connexion au multijoueur, profil,
changement de mot de passe et déconnexion ; les captures restent dans `.tools/`.

```powershell
Invoke-RestMethod http://127.0.0.1:3000/health/ready
$match = Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3000/api/v1/matches -ContentType application/json -Body '{"name":"Arena","max_players":8}'
Invoke-RestMethod http://127.0.0.1:3000/api/v1/matches
Invoke-RestMethod "http://127.0.0.1:3000/api/v1/matches/$($match.match_id)"
```

Dans la console du navigateur ouvert sur `http://127.0.0.1:5173`, remplacer
`MATCH_ID` par le UUID créé :

```javascript
const ws = new WebSocket('ws://127.0.0.1:3000/api/v1/ws');
ws.onmessage = ({data}) => console.log(JSON.parse(data));
ws.onopen = () => ws.send(JSON.stringify({
  protocol_version: 1, type: 'join', match_id: 'MATCH_ID', display_name: 'Pilote'
}));
// Après joined : une impulsion de mouvement et saut (direction périmée après 250 ms).
ws.send(JSON.stringify({protocol_version: 1, type: 'input', sequence: 1, move_x: 1, move_z: 0, jump: true}));
// Quitter proprement :
ws.send(JSON.stringify({protocol_version: 1, type: 'leave'}));
ws.close();
```

Voir `../contracts/README.md` pour les séquences, snapshots, erreurs, constantes
de simulation, limites et responsabilités. La physique locale du front-end
(accélération, sprint, obstacles et arène de 30 m) diffère de cette arène serveur
minimale (vitesse constante, sol et bords à 50 m). Elle ne doit pas être employée
pour prédire cette simulation sans alignement préalable. Les tirs et ressources
du mode local ne sont pas une implémentation du combat serveur.

Pour créer une partie compétitive :

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3000/api/v2/matches -ContentType application/json -Body '{"name":"CTF duo","mode":"capture_the_flag","squad_size":2,"team_count":2}'
```

Se connecter ensuite à `/api/v2/ws` avec `protocol_version: 2` et le ticket
d’authentification du compte. Les joueurs choisissent leur mode, leur carte et
leur équipe (solo/duo/trio/squad). Le premier joueur est chef du salon : lui seul
envoie `start_match` pour déclencher les 15 secondes de préparation, une fois
au moins deux équipes présentes. Aucun départ automatique. Le rôle est transmis
si le chef quitte. Les camps capture/rouge contre bleu respectent la taille
choisie (8 joueurs maximum en squad) ; le match à mort peut ouvrir d’autres équipes.
Le battle royale n’est plus créable. Voir `../contracts/modes-v2.md`.

## Vérifier

Depuis `backend/`, avec Cargo dans le PATH :

```powershell
cargo test --locked
cargo clippy --locked --all-targets --all-features -- -D warnings
cargo fmt --check
```

Les tests couvrent validation physique/séquences, vitesse indépendante du débit,
diagonales, sauts, sol/bords, expiration et capacité des parties, HTTP/CORS,
deux joueurs sur de vraies sockets, isolation entre parties, départ explicite,
perte TCP, limites réseau et arrêt. Les messages réseau réels et les exemples
sont validés contre le JSON Schema partagé.

Les tests v2 couvrent les douze combinaisons mode/taille, attribution et capacité
des équipes, annulation du compte à rebours, chargeur et rechargement, dégâts et
tir allié bloquant, éliminations simultanées, réapparition, captures/retours de
drapeaux, limites de score, zone, égalité et forfait. Un test réseau joue un
battle royale jusqu'à son résultat autoritaire, en validant les snapshots v2.

Validation supplémentaire OpenAPI et exemples (Python 3.10+) :

```powershell
python -m venv .tools/contracts-venv
.tools/contracts-venv/Scripts/python.exe -m pip install -r requirements-contracts.txt
.tools/contracts-venv/Scripts/python.exe scripts/check_contracts.py
```

## Portée

Pas d'authentification de compte, reconnexion, persistance, matchmaking,
ni anti-triche complet. Une identité est un UUID nouveau par
connexion, pas une preuve d'identité. Aucun mot de passe ni session durable.
Les quotas sont globaux et par socket ; un proxy public doit gérer TLS et les
limites par IP. Le canal du dernier snapshot et un délai d'écriture de 2 s
empêchent une socket lente de bloquer les autres joueurs. L'arrêt d'inactivité
est fixé à 15 s et les messages texte/trames à 2048 octets.

Architecture et choix : `docs/architecture.md`.
Déploiement Debian/Proxmox et mises à jour : `ops/README.md`.
