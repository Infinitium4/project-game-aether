# Monolithe modulaire autoritaire

React gère les entrées et Babylon le rendu. Les futures commandes de jeu seront validées dans une seule API .NET. Chaque module métier possédera ses règles, commandes et transactions. EF Core et PostgreSQL assurent la persistance. Le Sprint 00 prépare le contexte sans table métier. Caddy sert le client et relaie /api/* vers le processus ASP.NET Core.

## Développement local

Vite sert le client et relaie /api vers http://localhost:5080. Démarrer le serveur avec `dotnet run --project server/Aether.Api.csproj --urls http://localhost:5080`. Fournir ConnectionStrings__Aether pour vérifier la connexion PostgreSQL.

Dans Compose, seul Caddy publie un port sur l’hôte. Définir POSTGRES_PASSWORD avant la première initialisation du volume pour choisir un mot de passe distinct de la valeur de développement. Les migrations seront introduites avec le premier schéma métier.
