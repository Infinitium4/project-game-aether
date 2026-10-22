# KC Arena — interface multijoueur

Après connexion, le salon affiche le personnage et permet de choisir :

- Match à mort, rouge contre bleu ou capture du drapeau.
- Solo (1), duo (2), trio (3) ou squad (4 joueurs par équipe).
- Campus EPSI, Nantes/château, dépôt de conteneurs ou stand de tir.

Créer un salon ou rejoindre une partie affichée avec les mêmes choix. Le chef
(premier joueur à rejoindre) lance manuellement avec au moins deux équipes
présentes ; les équipes peuvent être incomplètes. Il n’y a pas de départ automatique.
Le compte à rebours dure 15 secondes, puis la carte multijoueur s’ouvre.
Quitter la partie ramène au salon avec les choix conservés. L’ancien accès
Entraînement et le battle royale ont été retirés du parcours public.

Le moteur local (bots, véhicules, cinématique) reste dans les sources ; ces entités
ne sont pas synchronisées par le protocole en ligne et leurs réglages ne sont
pas proposés dans ce parcours. Les règles et limites sont dans
[`contracts/modes-v2.md`](../contracts/modes-v2.md).

## Développement

```sh
npm ci
npm run dev
```

Vite utilise le port 5173 et le backend de développement le port 3000. Pour les
comptes, configurer PostgreSQL selon [`backend/README.md`](../backend/README.md).
En production, le site et l’API utilisent la même origine HTTPS sur la VM.
La session est conservée avec un cookie HttpOnly ; aucun secret de compte dans
le stockage Web. Les préférences du lobby sont conservées localement.

```sh
npm test
npm run build
```

Le test réseau réel utilise `KC_SERVER`. Les essais Chromium de sessions et de
salon à deux comptes se lancent via `backend/scripts/check_session_browser.sh`
avec une base isolée `*_test`. Ils couvrent aussi le rendu bureau/mobile,
le départ manuel et le retour après victoire.

## Passe, boutique et casier

Le salon donne accès au passe gratuit « Première lumière » (12 paliers), au casier et
à une boutique en Crédits KC gagnés en jouant. Sept tenues 3D originales, dont la tenue
de départ, sont modélisées dans `CosmeticModel.ts` et visibles en multijoueur.
Le compte conserve le solde, l'XP et les tenues côté serveur après une actualisation.
Voir [les règles et le contrat](../contracts/economy.md). Aucun achat en argent réel.

## Fluidité

La qualité **Automatique** adapte la résolution 3D. Dans Paramètres, **Performance**
allège le rendu et **Qualité** privilégie la définition. Les menus gardent leur netteté.
Voir [les optimisations, mesures et vérifications](PERFORMANCE.md).
