# Feuille de route

1. **Socle technique.** Babylon, API .NET, PostgreSQL, Caddy et contrôle des livraisons. La pile du Sprint 00 a été validée sur un runner Linux.
2. **Livraison des modèles.** Aligner les budgets et recevoir les paires GLB/JSON des îles, bâtiments, personnages et décors.
3. **Construction dans le client principal.** Charger les GLB, vérifier le rendu Chrome avec les vrais modèles, intégrer soleil, ciel et ombres, puis placer des bâtiments sur des emplacements libres de taille suffisante.
4. **Îles sauvegardées et comptes.** Associer chaque île à son propriétaire et stocker bâtiments, emplacements, niveaux et échéances dans PostgreSQL. Le serveur valide les placements et refuse deux constructions concurrentes au même emplacement.
5. **Production et améliorations.** Faire produire des cristaux à la mine, gérer récolte et coûts, puis introduire les niveaux supérieurs et leurs chantiers. Étendre ensuite le partage entre joueurs.

Voir [l’état du projet](../PROJECT_STATUS.md).

## Système de Voies (factions) : plan par étapes

_Ajouté le 1er décembre 2026. Conception complète dans [docs/game-design/factions/](game-design/factions/README.md). Chaque étape se termine par une version jouable._

### F0. Fondations (prérequis, avant toute mécanique de Voie)

- Catalogue de données unique `gamedata/` (bâtiments, coûts, tailles, niveaux), lu par le client et le serveur, vérifié par la CI.
- Économie complète sauvegardée et calculée par le serveur : bois, pierre, cristaux, XP, niveau.
- Caserne, tour d’archers, mortier, Dragonnerie, troupes et créatures sauvegardées.
- Niveaux de l’Hôtel de ville (1 à 4 au moins), qui débloquent les bâtiments.

### F1. Le choix (premier prototype du système)

- Module serveur `Kingdom` : Voie, jauges de Penchant, journal des choix, Serment.
- Système d’événements narratifs (fenêtre de dialogue à choix), décrits en données.
- Chapitres 1 à 3 : l’œuf dans les ruines, l’émissaire de la Secte et la gardienne, la scène du Serment au HDV 3.
- Échantillons : canon de la Secte prêté, Pierre d’appel.

### F2. Deux identités visibles

- Variantes de 4 bâtiments par Voie : Hôtel de ville, mine, caserne, Dragonnerie (repli sur le modèle commun si une variante manque).
- Ambiance par Voie (brume, particules, lumière, musique), HUD aux couleurs de la Voie.
- Villageois habillés selon la Voie.
- Palette du Sceau ajoutée à la bible artistique.

### F3. Deux économies

- Ressources propres : Éther raffiné (Raffinerie) et Sève d’Aube (Source d’Aube).
- Souillure et Équilibre, visibles sur l’île.
- Créatures dressées ou alliées (règles, harnais, humeur).
- Tributs de la Secte et règles des clans.

### État du prototype client (1er décembre 2026, local au navigateur, sans serveur)

- **F1 fait en prototype** : jauges de Penchant, 4 événements à choix (œuf, pillards, forêt, écailles), arrivée de la Voix du Sceau au port et de Maëlis, scène du Serment (Sceau, Pacte, « Pas encore ») au niveau 3 du joueur (en attendant l'Hôtel de ville à niveaux). Code : `client/src/proto/voies.ts`, `voiesScene.ts`, `hud/VoiesHud.tsx`.
- **F2 en partie** : ambiance, sons et HUD par Voie faits ; variantes de bâtiments et villageois habillés à faire.
- **F3 en partie** : Éther raffiné et Sève d'Aube dans le HUD ; premiers exclusifs **Fonderie d'éther** (Sceau, +20 Éther/min, Souillure) et **Arbre-sanctuaire** (Pacte, +15 Sève/min), modèles `tools/art/build_voies.py`. Tribut et Souillure du Sceau en place ; Équilibre, Raffinerie à cristaux, dépenses des ressources de Voie à faire.
- Essais : `?serment=1`, `?voie=sceau|pacte|aucune`, `?penchant=F,C`, `?evenements=vite`, `?voies=reset` ; console `__aetherProto.voies`.

### F4. Deux armées

- Unités exclusives : Templier et Fusilier (Sceau), Druide et Chevaucheur de griffon (Pacte).
- Canon niveaux 5 à 10 en deux branches (tourelle et artillerie existantes pour le Sceau, canon de cristal à créer pour le Pacte).
- Raids PvE selon la Voie : Secte X contre le Pacte, Insurgés et créatures en colère contre le Sceau.
- Triangle des dégâts (siège, arcane, physique).

### F5. Profondeur

- Laboratoire et arbre de recherche (tronc commun et deux branches par Voie).
- Exclusifs de haut niveau (Forteresse, Arbre-cœur, Chancellerie, Bosquet des pactes).
- Grades de la Secte et pactes de clans.
- Rupture du serment.
- Script de simulation d’équilibrage dans `tools/dev/`.

### F6. Multijoueur et monde (après comptes et combat validé par le serveur)

- Ports francs et commerce entre joueurs.
- Alliances (Ordre, Cercle, Concordat) et coalitions.
- Espionnage et sabotage limités.
- Saisons des Fronts sur les Îles des Sept Nuits.
- Balance d’AEDROMA et premier événement mondial.

### F7. Extensions

- Troisième Voie : les Affranchis.
- Événements mondiaux scénarisés (la Huitième Nuit, le Réveil du Vieux Dragon).
- Autres cultures (Ignarys, Nivéria…), indépendantes de la Voie.
