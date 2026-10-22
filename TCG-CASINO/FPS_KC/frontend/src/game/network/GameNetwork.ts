/**
 * INTERFACE TEMPORAIRE — isolée volontairement.
 *
 * Aucun contrat réseau n'existe encore dans le dépôt (`contracts/openapi.yaml` et le
 * protocole WebSocket sont à la charge du back-end). Rien ici ne suppose d'endpoint ni de
 * format de message. Quand le contrat sera publié, l'implémentation réelle (client HTTP +
 * WebSocket, types générés) remplacera `OfflineNetwork` derrière cette interface.
 */
export type ConnectionStatus = 'offline' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export interface GameNetwork {
  readonly status: ConnectionStatus;
  connect(): Promise<void>;
  disconnect(): void;
}

/** Mode d'entraînement local : aucune connexion, aucune donnée serveur. */
export class OfflineNetwork implements GameNetwork {
  readonly status: ConnectionStatus = 'offline';
  async connect(): Promise<void> {
    throw new Error('Multijoueur indisponible : contrat back-end non publié.');
  }
  disconnect(): void {}
}
