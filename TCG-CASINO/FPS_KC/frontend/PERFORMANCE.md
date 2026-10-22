# Fluidité du rendu

Le rendu regroupe les blocs opaques par matériau et cellule de 32 m. Les cellules
gardent l'élimination des éléments hors champ ; chaque fenêtre reste séparée pour le
tri de transparence. Les UV d'origine, les collisions et les surfaces de tir sont
conservés. Les parties rigides des tenues et des armes sont également regroupées ; les
jambes, chargeurs et mains gardent leurs animations. Les armes en vue subjective sont
créées à leur première sélection puis réutilisées.

Le réglage **Automatique**, actif par défaut pour les nouveaux réglages et les anciens
profils, limite l'image 3D à 2,4 millions de pixels et le ratio de pixels à 1,5. Il baisse
progressivement la résolution après plusieurs secondes de rendu lent et la rétablit
plus lentement lorsque le temps disponible le permet. Les ombres utilisent 2 048² pixels.
Le HUD et les menus restent à la résolution native. Les options **Performance**
(1,3 million de pixels, ombres 1 024², sans anticrénelage MSAA) et **Qualité**
(8 millions de pixels, ratio maximal 2, ombres 4 096²) permettent un choix explicite.
La cible automatique est un rendu proche de 60 images/s ; cela ne garantit pas cette
cadence sur tous les appareils.

La caméra multijoueur consomme la souris à chaque image. La simulation reste à 60 Hz
et les intentions de déplacement à 30 Hz. Les échantillons interpolés sont réutilisés
au lieu de créer une nouvelle Map et un objet par joueur à chaque image. Le compteur
FPS utilise les images effectivement rendues.

Les aperçus de tenue gardent le même contexte WebGL lors d'un changement de tenue.
Ils dessinent à 30 images/s au maximum, s'arrêtent hors écran ou dans un onglet masqué,
et dessinent à la demande si l'utilisateur préfère réduire les animations. La boucle
de jeu suspend aussi son rendu dans un onglet masqué ; le réseau continue de recevoir
les snapshots. Les recherches de salons et de portefeuille évitent les requêtes qui
se chevauchent et se suspendent lorsque l'onglet est masqué. Le salon n'est redessiné
par React qu'en cas de changement visible du roster, de phase ou de seconde du décompte.

## Vérification

Les tests couvrent les rayons de tir et UV des quatre cartes, les transformations
imbriquées, les articulations conservées, le budget de pixels, l'adaptation sans
oscillation et le retour d'un onglet sans rejouer son temps d'absence.
Les tests Chromium vérifient le contexte unique des sept tenues, l'arrêt/reprise des
aperçus, les réglages persistants, puis une vraie partie à deux comptes en haute densité.

Le benchmark manuel se lance depuis la racine avec Vite sur `127.0.0.1:5173` et
Playwright installé comme pour les tests navigateur :

```sh
node backend/tests/render-benchmark.cjs
```

Il mesure quatre scènes en WebGL, à 1 280 × 720, ratio 1, style toon et sept tenues.
La caméra reste identique, trois images préchauffent les shaders puis douze images sont
chronométrées avec attente GPU explicite. Les appels de dessin incluent les ombres.
Il ne crée aucun compte ni aucune partie et écrit les résultats dans
`backend/.tools/performance/latest.json`. Les durées servent de comparaison locale,
pas de promesse de FPS sur un autre ordinateur.

Mesure locale du 21 octobre 2026, comparée au commit `df92619` avec le même navigateur
Edge sur Windows et les mêmes scènes (mode automatique après optimisation) :

| Carte | Appels avant | Appels après | Temps médian avant | Temps médian après |
| --- | ---: | ---: | ---: | ---: |
| EPSI Nantes | 686 | 312 | 18,6 ms | 6,5 ms |
| Nantes château | 619 | 367 | 17,6 ms | 6,5 ms |
| Dépôt | 452 | 169 | 11,3 ms | 5,4 ms |
| Stand de tir | 430 | 157 | 12,4 ms | 3,1 ms |

Cela représente 41 à 63 % d'appels de dessin en moins sur ces scènes. Le chronométrage
reste sensible au matériel et à la charge du système. La mesure compare le regroupement
des objets et les ombres par défaut ; elle n'inclut pas les gains supplémentaires de la
résolution adaptative sur un écran à haute densité.
