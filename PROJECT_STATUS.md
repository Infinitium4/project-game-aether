# État de PROJECT AETHER

État constaté le 30 novembre 2026 à partir de `main` (`b3183d4`) et du manifeste du prototype.

AETHER est un jeu de stratégie et de construction dans AEDROMA, un monde de milliers d’îles flottantes. La Guerre des Sept Nuits et la Secte X font partie de son histoire. Humains et créatures s’allient. Le joueur développe son île. Sylvaris donne la direction visuelle avec l’émeraude, le turquoise, l’ivoire, l’or et le violet floral.

| Partie | État |
| --- | --- |
| Client principal | Cette branche ajoute le chargement depuis assets/, le soleil et les ombres, ainsi que le placement local avec chantier. Le visualiseur et les cylindres restent disponibles. |
| Prototype | PR #4 fusionnée dans `main`. Page `client/proto.html`, avec placement, chantier, villageois et décor selon le manifeste. Depuis `client/`, lancer `npm.cmd run proto`. |
| Rendu Chrome | Le propriétaire signale des modèles invisibles avec les nuages visibles. La cause reste à reproduire et à confirmer. |
| Art | Ce clone contient la calibration et l’île A en couleurs de sommet. L’île texturée, les bâtiments, les villageois et les décors sont décrits dans la passation. Ils n’ont pas été trouvés ni testés dans ce clone. `assets/` attend ses premières paires GLB/JSON. |
| Serveur | Routes de santé et connexion PostgreSQL via EF Core. La pile du Sprint 00 a passé ses tests sous Linux. Comptes, commandes de construction et sauvegarde des îles restent à créer. |

La Couronne des Vents est retenue. Ses huit emplacements ont un rayon de 5,6 m. Dans le prototype, un bâtiment sans emplacement compatible peut déborder. La version principale appliquera strictement les dimensions. Une île plus vaste avec au moins vingt emplacements est en préparation côté art.

Voir [le manifeste](MANIFESTE-PROTOTYPE-CONSTRUCTION.md) et [la feuille de route](docs/ROADMAP.md).
