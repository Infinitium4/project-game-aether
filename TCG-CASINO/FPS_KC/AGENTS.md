# Branches et publication

- Utiliser `test` pour les modifications, essais, commits et pushes de travail.
- Chaque push sur `test` lance le workflow GitHub Actions `Tests` ; il ne publie pas sur la VM.
- `main` est la branche de production. Un push sur `main` publie automatiquement sur la VM.
- Promouvoir `test` vers `main` uniquement après réussite des trois vérifications : `Frontend`, `Backend`, `Contracts and deployment`.
- La promotion est une étape distincte du push sur `test` : ne pas publier automatiquement chaque essai sur `main`.
- Conserver les changements des autres contributeurs. Ne jamais forcer le push de ces branches.
