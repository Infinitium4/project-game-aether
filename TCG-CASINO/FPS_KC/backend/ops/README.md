# Déploiement Debian dans Proxmox

Installation effectuée sur Debian 13, 2 vCPU et 4 Go de RAM. Sur la VM préparée,
le jeu est servi par Caddy en HTTPS sur le port 443 (80 redirige) et Rust sur loopback:3000, sous un
compte système dédié `fps-kc`. `systemd` redémarre les services au démarrage.
Le disque initial fait 10 Go ; environ 6 Go restaient libres après le premier
build. Ces ressources sont un environnement d'essai, pas une capacité de charge
compétitive certifiée.

## Construire une version

### Branches de travail et de production

`test` sert aux développements et aux essais. Chaque push y lance le workflow
`Tests` sur des machines GitHub séparées de la VM : tests et build du front-end,
formatage et Clippy Rust, tests serveur et PostgreSQL dans une base jetable,
client réseau contre un vrai serveur isolé, contrats et scripts de déploiement.
Les mêmes vérifications s'exécutent sur une pull request vers `main`.

`main` reste la version de production : seule cette branche est publiée sur la VM.
Une fois les trois vérifications vertes et la version validée, fusionner `test`
vers `main` (pull request GitHub ou commandes ci-dessous), puis revenir sur `test` :

```sh
git switch test
# Modifier, committer, puis lancer les vérifications :
git push origin test
# Après réussite du workflow Tests :
git switch main
git pull --ff-only origin main
git merge --ff-only test
git push origin main
git switch test
```

Si `main` a évolué entre-temps, intégrer `origin/main` dans `test`, repousser
`test` et attendre ses nouvelles vérifications avant de promouvoir cette version.

Outils utilisés : git, curl, ca-certificates, build-essential, pkg-config,
nodejs/npm et caddy du dépôt Debian ; Rust stable minimal via rustup officiel.
Node doit satisfaire les engines Vite (20.19+ sur la branche 20 ou 22.12+).

```sh
cd /chemin/vers/FPS_KC/frontend
npm ci --no-audit --no-fund
npm run build
cd ../backend
~/.cargo/bin/cargo test --locked -j 2
~/.cargo/bin/cargo build --release --locked -j 2
```

Le premier déploiement utilisait une archive des sources commitées transférée
par SSH. La VM possède désormais une clé de déploiement GitHub **en lecture
seule**, limitée au dépôt FPS_KC. Aucun jeton personnel GitHub n'est installé
sur la VM. La clé privée reste dans `~/.ssh/fps_kc_deploy` ; le dépôt est cloné
dans `/home/ckeenan/FPS_KC` via SSH sur le port 443. Les clés d'hôte proviennent
de l'API HTTPS officielle GitHub et sont vérifiées strictement.

`fps-kc-pull.timer` lance un `git pull --ff-only origin main` chaque minute,
avec un verrou et un délai de 45 s. Le timer conserve les changements locaux et
échoue si une fusion serait nécessaire. Consulter son état :

```sh
systemctl list-timers fps-kc-pull.timer --no-pager
journalctl -u fps-kc-pull.service -n 20 --no-pager
git -C ~/FPS_KC log -1 --oneline
```

Le déclenchement principal est désormais le workflow `.github/workflows/deploy-vm.yml` :
chaque push sur `main` lance la mise à jour via le runner GitHub Actions privé
`fps-kc-vm`, installé dans `/home/ckeenan/actions-runner` et démarré par systemd.
Il utilise une connexion sortante vers GitHub, sans ouvrir de port sur la VM.
Le workflow n'utilise ni checkout supplémentaire ni action tierce ; il appelle
le script installé, avec le même verrou que le service de secours. Aucun jeton
personnel GitHub n'est conservé sur la VM.
Le service du runner est `actions.runner.PignoufCoco-FPS_KC.fps-kc-vm.service`.
Pour le réinstaller, ajouter un runner Linux x64 dans les paramètres Actions du
dépôt, lui attribuer le label `fps-kc-deploy`, puis installer `svc.sh` sous `ckeenan`.

Les timers restent actifs comme secours. Le script `update-game.sh` compare la
version servie au dernier commit, reconstruit uniquement les composants modifiés
et réutilise les autres artefacts. Les dépendances npm ne sont réinstallées que
si leurs manifests changent. Un changement d'interface ne redémarre pas le serveur
de jeu. La publication du lien de release est atomique et la readiness est vérifiée ;
un échec de compilation conserve la version précédente, un échec de readiness
restaure son lien. Le verrou est partagé avec le pull et les nouveaux commits
arrivés pendant la construction sont récupérés avant la fin du déploiement.

Les déploiements rapides effectuent le build (avec typecheck du front-end) et le
contrôle de readiness. Les suites complètes s'exécutent sur `test` avant la promotion vers `main` ;
`FPS_KC_DEPLOY_TESTS=true` permet aussi de les imposer au script de déploiement.

```sh
sh backend/ops/install-auto-update.sh
systemctl list-timers fps-kc-update.timer --no-pager
journalctl -u fps-kc-update.service -n 40 --no-pager
readlink -f /srv/fps-kc/current
```

La VM suit la branche `main` ; les changements non commités/non poussés et les
autres branches ne sont pas déployés. Le push déclenche le workflow sans attendre
le timer ; le délai réel comprend la distribution du job GitHub et la compilation
des composants modifiés. Un redémarrage du binaire Rust ferme les parties en cours.
Le service de mise à jour utilise le compte opérateur existant et son accès sudo
pour installer la release sur cette VM dédiée.

Les scripts `prepare-github-pull.py` et `install-github-pull.sh` permettent de
reconstituer l'installation après ajout de la clé publique au dépôt GitHub.

Depuis le dépôt local, après les tests et un commit :

```powershell
git pull --no-rebase
$release = git rev-parse --short HEAD
git archive --format=tar --output=backend/.tools/release.tar HEAD
ssh ckeenan@172.16.120.115 "mkdir -p /home/ckeenan/fps-releases/$release"
scp backend/.tools/release.tar "ckeenan@172.16.120.115:/home/ckeenan/fps-releases/$release/source.tar"
```

Puis sur la VM, remplacer COMMIT par la valeur de `$release` :

```sh
cd ~/fps-releases/COMMIT
tar -xf source.tar
# Construire selon les commandes ci-dessus, puis :
sudo sh backend/ops/install-release.sh "$PWD" COMMIT \
  'https://172.16.120.115,http://localhost:5180,http://127.0.0.1:5180'
```

Le script copie les artefacts dans `/srv/fps-kc/releases/COMMIT`, bascule le lien
`/srv/fps-kc/current`, installe le service, valide et recharge Caddy. La première
configuration Caddy est sauvegardée dans `/etc/caddy/Caddyfile.pre-fps-kc`.
Les anciennes versions d'artefacts sont conservées. Utiliser ce script sur la VM
dédiée : il gère `/etc/caddy/Caddyfile` et `/etc/fps-kc/backend.env`.
Les fichiers shell utilisent LF via `backend/.gitattributes`, y compris dans
les archives produites depuis Windows.

## Vérifier et diagnostiquer

```sh
systemctl is-active caddy fps-kc
curl --fail --cacert /etc/fps-kc/lan-root.crt https://172.16.120.115/health/ready
curl --fail --cacert /etc/fps-kc/lan-root.crt https://172.16.120.115/api/v2/matches
journalctl -u fps-kc -n 50 --no-pager
journalctl -u caddy -n 50 --no-pager
readlink -f /srv/fps-kc/current
```

La santé garde son enveloppe v1 (`protocol_version: 1`) pour compatibilité.
Les routes `/api/v2/*` exposent séparément les modes compétitifs. Le front-end
publié inclut le client multijoueur de son développeur ; les routes HTTP et
WebSocket passent par Caddy sur la même origine.

Sur le réseau local, ouvrir `https://172.16.120.115`. Le port HTTP redirige vers cette adresse fixe. Le rendu existant utilise
WebGL2 lorsque WebGPU n'est pas disponible. Pour accéder via localhost et disposer
d'un contexte navigateur sûr sans installer de certificat, laisser ce tunnel
ouvert dans un terminal du PC :

```powershell
ssh -N -L 127.0.0.1:5180:127.0.0.1:8080 ckeenan@172.16.120.115
```

Ouvrir alors `http://127.0.0.1:5180`. Pour un accès Internet, remplacer le site
`https://172.16.120.115` par le domaine public dans Caddy, configurer DNS/HTTPS et adapter
`ALLOWED_ORIGINS`. Aucun domaine, NAT ou accès public n'a été configuré ici.

Retour à une version précédente (identifier d'abord un dossier existant) :

```sh
ls /srv/fps-kc/releases
sudo ln -sfn /srv/fps-kc/releases/ANCIEN_COMMIT /srv/fps-kc/current
sudo systemctl restart fps-kc
```

Un redémarrage abandonne les parties en mémoire. Les paramètres de service
restent dans `/etc/fps-kc/backend.env`. Les comptes et résultats commités restent
dans PostgreSQL, indépendamment des dossiers de release.

## PostgreSQL et comptes

Installer PostgreSQL sur la VM dédiée, puis provisionner les bases :

```sh
sudo apt-get install -y postgresql
sudo python3 backend/ops/bootstrap-postgres.py
```

Le compte système `fps-kc` se connecte à la base `fps_kc` par socket Unix et
authentification peer : aucun mot de passe de production n'est nécessaire.
`/etc/fps-kc/database.env`, propriétaire root, mode 600, est chargé par systemd
et conservé à travers les déploiements. SQLx applique les migrations embarquées
au démarrage ; un échec empêche la readiness et déclenche le retour de release.
Le schéma initial ajoute des tables et ne supprime pas les données existantes.

Une base distincte `fps_kc_test` et un rôle dédié servent aux tests ; son URL est
dans `~/.config/fps-kc/test-database.url`, mode 600, jamais dans Git ou les logs :

```sh
cd backend
TEST_DATABASE_URL=$(cat ~/.config/fps-kc/test-database.url) \
  ~/.cargo/bin/cargo test --locked --test persistence -- --ignored
```

Les comptes sont accessibles directement sur `https://172.16.120.115`, sans tunnel.
Caddy gère son autorité locale (`tls internal`) et renouvelle les certificats. Le
script publie uniquement sa racine **publique** dans `/etc/fps-kc/lan-root.crt`.
Les clés privées restent dans le stockage du service Caddy. Le backend refuse HTTP
et exige un compte pour les parties. Les réponses sensibles ne sont pas mises en cache.

Pour approuver le certificat sur un PC Windows, copier la racine via le canal SSH
déjà vérifié, puis l’importer pour l’utilisateur courant. Ne jamais importer une
racine récupérée depuis un lien HTTP non vérifié :

```powershell
scp ckeenan@172.16.120.115:/etc/fps-kc/lan-root.crt .\kc-arena-root.crt
Import-Certificate -FilePath .\kc-arena-root.crt -CertStoreLocation Cert:\CurrentUser\Root
```

Répéter cette confiance sur chaque appareil qui utilise le jeu. Sans import, le
navigateur affiche un avertissement de certificat. Cela reste un service LAN ;
aucun domaine ni accès Internet n’est configuré. Pour supprimer la confiance,
retirer uniquement cette racine à partir de son empreinte dans le magasin courant.
Le déploiement vérifie HTTPS avec cette racine, sans désactiver la validation TLS,
et restaure l’ancien binaire et sa configuration si l’activation échoue.

Le tunnel SSH vers `127.0.0.1:8080` reste disponible. Ce listener Caddy est
limité à loopback ; le listener LAN retire les en-têtes de confiance du tunnel.

Pour une sauvegarde manuelle, exporter PostgreSQL dans un emplacement protégé
en dehors des releases (ces données incluent des hachages de mots de passe) :

```sh
umask 077
sudo -u postgres pg_dump --format=custom fps_kc > fps_kc.backup
```

La rotation et l'externalisation des sauvegardes ne sont pas automatisées ici.

## Administration (`/admin`)

Le tableau de bord ne s'ouvre **qu'à travers le tunnel SSH** : il faut donc une clé SSH de la VM.
Le serveur applique trois verrous indépendants :

1. **Réseau** : les routes `/api/v2/admin/*` répondent 404 sauf si la requête vient du listener
   Caddy en loopback (`X-FPS-Local-Tunnel: 1`). Le listener LAN HTTPS (`:443`) renvoie lui aussi 404
   sur `/admin` et `/api/v2/admin`. `AUTH_ALLOW_INSECURE_HTTP` ne change rien à cela.
2. **Comptes individuels** : `ADMIN_ACCOUNTS` liste un identifiant et un hash Argon2id par
   administrateur (plus de mot de passe partagé). Un identifiant inconnu coûte la même vérification
   qu'un mot de passe faux.
3. **Limites** : 10 tentatives par minute et par IP, puis 5 échecs par identifiant verrouillent
   cet identifiant 15 minutes. Session de 1 h au plus, coupée après 15 minutes d'inactivité,
   jeton en mémoire uniquement. Chaque connexion, refus, suppression de compte et déconnexion
   forcée est journalisé (`journalctl -u fps-kc | grep admin`).

Créer un administrateur (sur sa propre machine, le mot de passe ne transite pas) :

```sh
pip install argon2-cffi
python -c "import getpass; from argon2 import PasswordHasher as P; print(P(time_cost=2, memory_cost=19456, parallelism=1).hash(getpass.getpass()))"
```

Ajouter la ligne suivante dans `/etc/fps-kc/backend.env` (fichier en mode 600), avec **un mot de passe
fort de plus de 16 caractères**, puis `sudo systemctl restart fps-kc` :

```sh
ADMIN_ACCOUNTS='prenom1:$argon2id$v=19$m=19456,t=2,p=1$...;prenom2:$argon2id$v=19$m=19456,t=2,p=1$...'
```

Les déploiements conservent la ligne `ADMIN_ACCOUNTS` et le mode 600 du fichier.

Identifiants : 3 à 32 caractères parmi `a-z`, `0-9`, `_`, `-`. Sans `ADMIN_ACCOUNTS`, le tableau de bord est désactivé.
Après modification de `Caddyfile.lan`, recharger Caddy (`sudo systemctl reload caddy`).

Accès : laisser ce tunnel ouvert, puis ouvrir `http://127.0.0.1:5180/admin` :

```powershell
ssh -N -L 127.0.0.1:5180:127.0.0.1:8080 ckeenan@172.16.120.115
```

Retirer un administrateur : supprimer son entrée et redémarrer le service (ses sessions tombent).
