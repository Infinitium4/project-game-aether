import "./progression"; // nouvelle partie : efface l'ancien état avant de le lire
// Gemmes : monnaie premium. Plus tard achetées en boutique avec de l'argent réel ; pour l'instant
// le bouton + en donne gratuitement (aucun paiement). Gardées dans le navigateur (localStorage).
const KEY = "aether-gemmes-v1";
const listeners = new Set<() => void>();
let amount = (() => { try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; } })();

export const gemmes = {
  /** Gemmes offertes par le bouton + (gratuit pendant le prototype). */
  FREE_GIFT: 100,
  get amount() { return amount; },
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
  add(n: number) {
    amount = Math.max(0, Math.round(amount + n));
    try { localStorage.setItem(KEY, String(amount)); } catch { /* navigation privée */ }
    listeners.forEach(l => l());
  },
};
