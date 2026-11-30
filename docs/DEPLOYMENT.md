# Exploitation

Lancer `docker compose up -d --build --wait`, puis tester /api/health et /api/ready sur localhost:8080. Inspecter `docker compose logs web api db` en cas d’échec. `docker compose down` conserve le volume PostgreSQL.

Sur Debian, seul le navigateur a besoin d’un GPU. Avant publication, configurer le domaine et le stockage des certificats Caddy, remplacer le secret local, sauvegarder PostgreSQL et tester la restauration. Toute opération distante nécessite un accord.
