# Exploitation

## En local

Lancer `docker compose up -d --build --wait`, puis tester /api/health et /api/ready sur localhost:8080. Inspecter `docker compose logs web api db` en cas d’échec. `docker compose down` conserve le volume PostgreSQL.

## Sur la VM (production)

Prérequis sur la VM (Debian/Ubuntu) : Docker avec le plugin compose, `git`, `git-lfs`, ports 80 et 443 ouverts. Depuis Windows :

    powershell -File infrastructure\deploy-vm.ps1 -Target utilisateur@IP [-Domain mon-domaine.fr]

Le script clone ou met à jour la branche `fusion/proto-codex` dans `~/aether`, récupère les modèles 3D (Git LFS), crée `.env` (mot de passe PostgreSQL aléatoire, `SITE_ADDRESS`) puis lance `docker compose -f compose.yaml -f compose.prod.yaml up -d --build --wait`. Avec un domaine, Caddy obtient le certificat HTTPS tout seul ; sans domaine, le jeu est servi en HTTP sur l’IP. La base n’est pas exposée ; l’API ne l’est que sur 127.0.0.1:5080.

À faire avant d’ouvrir au public : sauvegarder PostgreSQL (`docker compose exec db pg_dump -U aether aether`) et tester la restauration. Toute opération distante nécessite un accord.
