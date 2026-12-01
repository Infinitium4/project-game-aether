# Feuille de route

1. **Socle technique.** Babylon, API .NET, PostgreSQL, Caddy et contrôle des livraisons. La pile du Sprint 00 a été validée sur un runner Linux.
2. **Livraison des modèles.** Aligner les budgets et recevoir les paires GLB/JSON des îles, bâtiments, personnages et décors.
3. **Construction dans le client principal.** Charger les GLB, vérifier le rendu Chrome avec les vrais modèles, intégrer soleil, ciel et ombres, puis placer des bâtiments sur des emplacements libres de taille suffisante.
4. **Îles sauvegardées et comptes.** Associer chaque île à son propriétaire et stocker bâtiments, emplacements, niveaux et échéances dans PostgreSQL. Le serveur valide les placements et refuse deux constructions concurrentes au même emplacement.
5. **Production et améliorations.** Faire produire des cristaux à la mine, gérer récolte et coûts, puis introduire les niveaux supérieurs et leurs chantiers. Étendre ensuite le partage entre joueurs.

Voir [l’état du projet](../PROJECT_STATUS.md).
