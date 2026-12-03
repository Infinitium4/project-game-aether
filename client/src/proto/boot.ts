// Point d'entrée : récupère la sauvegarde serveur AVANT de charger le jeu (ses modules lisent le
// navigateur dès leur chargement), puis lance le jeu et la recopie régulière vers le serveur.
import { restoreFromServer, startCloudSync } from "./cloudSave";

void restoreFromServer()
  .then(() => import("./main"))
  .then(() => startCloudSync());
