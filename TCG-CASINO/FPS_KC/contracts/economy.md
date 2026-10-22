# Passe de combat et Crédits KC

Le catalogue `cosmetics.json` est partagé par le serveur et le client. Saison permanente
« Première lumière », gratuite, sans expiration, sans paiement réel. Les tenues sont
cosmétiques : aucun changement de dégâts, vitesse, santé ou collision.

Chaque compte reçoit 150 crédits à l'initialisation de son portefeuille, y compris les
comptes existants. Le premier palier, disponible à 0 XP, offre 100 crédits. Les 12 paliers
progressent ensuite par tranches de 500 XP ; le dernier nécessite 5 500 XP. Une récompense
doit être récupérée explicitement. Les tenues du passe sont Volt (3), Bastion (6),
Ronin (9), Hélios (12). La boutique propose Spectre (250 crédits) et Glacier (600).
L'Éclaireur est disponible par défaut. Chaque tenue possède sa géométrie Three.js originale,
partagée entre l'aperçu, le salon et les joueurs distants, avec des repères d'équipe.

Une partie terminée donne 30 crédits et 120 XP ; jusqu'à 10 éliminations ajoutent chacune
3 crédits et 20 XP ; une victoire ajoute 20 crédits et 80 XP. Pour être éligible :
durée réelle de jeu >= 60 secondes (hors attente et compte à rebours), deux comptes
distincts dans au moins deux équipes, et au moins une élimination ou une mort pour
le joueur concerné. Plafonds par compte et jour UTC : 1 000 crédits et 6 000 XP.
Les résultats historiques ne sont pas crédités rétroactivement.

## API authentifiée

`GET /api/v2/profile/economy` retourne `Economy` de `economy.ts` : solde, XP, tenue
équipée, tenues possédées, paliers récupérés et catalogue. `POST` sur le même chemin :

```json
{"action":"claim","tier":1}
{"action":"buy","skin_id":"phantom"}
{"action":"equip","skin_id":"phantom"}
```

Même protection HTTPS, cookie HttpOnly/Bearer, Origin/CSRF et Cache-Control no-store que
les autres routes de compte. Aucun identifiant de compte, montant ou XP n'est accepté
dans une mutation. Erreurs : `tier_locked`, `insufficient_funds`, `skin_not_owned`,
`invalid_request`, ainsi que les erreurs de session/stockage habituelles.

L'attribution utilise exclusivement le résultat calculé par le serveur, dans la même
transaction que son insertion. Une clé `(match_id,user_id)` évite le double crédit.
Les mutations et plafonds verrouillent la ligne du portefeuille. Les récompenses et
achats répétés sont idempotents ; les dépenses et l'attribution de la tenue sont atomiques.
Les soldes ne peuvent pas devenir négatifs. La suppression d'un compte supprime son
portefeuille et son inventaire. Les tables s'ajoutent sans modifier les migrations antérieures.

À l'authentification WebSocket, le serveur charge la tenue équipée depuis PostgreSQL.
Le roster diffuse son `skin_id` ; le client ne peut pas fournir un choix de tenue au join.
Les changements de tenue s'appliquent à la prochaine connexion de jeu.

## Validation

Tests PostgreSQL isolés : achats et récupérations concurrents, solde insuffisant,
équipement non possédé, usurpation de compte/montant rejetée, reconnexion et tenue réseau,
résultats dupliqués, durée minimale, plafonds et changement de jour UTC.
Tests navigateur : récupération, achat, équipement, casier, mobile et actualisation,
puis partie de deux comptes qui vérifie la tenue dans les snapshots.
