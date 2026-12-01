// Pictogrammes originaux du HUD Aether (SVG dessinés ici, aucune ressource externe).
export type IconName = "mail" | "chat" | "swords" | "map" | "calendar" | "shop" | "plus" | "close" | "help" | "reset";

const S = { fill: "none", stroke: "currentColor", strokeWidth: 2.4, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export function Icon({ name }: { name: IconName }) {
  return <svg className="ah-icon" viewBox="0 0 32 32" aria-hidden="true">{PATHS[name]}</svg>;
}

const PATHS: Record<IconName, React.ReactNode> = {
  mail: <g {...S}><rect x="4" y="8" width="24" height="17" rx="3" fill="#f6efd9" /><path d="M5 10l11 8 11-8" /></g>,
  chat: <g {...S}><path d="M6 7h20a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H15l-6 5v-5H6a3 3 0 0 1-3-3v-9a3 3 0 0 1 3-3z" fill="#f6efd9" />
    <circle cx="11" cy="14.5" r="1.2" fill="currentColor" /><circle cx="16" cy="14.5" r="1.2" fill="currentColor" /><circle cx="21" cy="14.5" r="1.2" fill="currentColor" /></g>,
  // Deux lames croisées à garde en feuille (motif sylvarien).
  swords: <g {...S}><path d="M6 5l14 14M26 5L12 19" strokeWidth={3.2} /><path d="M17 22l5-5M10 17l5 5" />
    <path d="M21 21l5 5M11 21l-5 5" strokeWidth={3.2} /><path d="M6 5l2.5 0.5L7 8z M26 5l-2.5 0.5L25 8z" fill="currentColor" /></g>,
  map: <g {...S}><path d="M4 8l7-3 10 3 7-3v19l-7 3-10-3-7 3z" fill="#f6efd9" /><path d="M11 5v19M21 8v19" />
    <ellipse cx="16" cy="15" rx="3.2" ry="1.6" fill="#3ccfc4" stroke="none" /></g>,
  calendar: <g {...S}><rect x="5" y="7" width="22" height="20" rx="3" fill="#f6efd9" /><path d="M5 13h22M11 4v6M21 4v6" />
    <path d="M16 16.5l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.3-2.4 1.3.5-2.6-1.9-1.8 2.6-.4z" fill="#9b6fd6" stroke="none" /></g>,
  // Bourse de cristaux.
  shop: <g {...S}><path d="M10 11c-4 3-6 7-5 11 1 4 5 6 11 6s10-2 11-6c1-4-1-8-5-11z" fill="#f6efd9" />
    <path d="M11 11l2-5h6l2 5M12 11h8" /><path d="M16 15l3 4-3 5-3-5z" fill="#3ccfc4" /></g>,
  plus: <g {...S} strokeWidth={4}><path d="M16 7v18M7 16h18" /></g>,
  close: <g {...S} strokeWidth={3.5}><path d="M8 8l16 16M24 8L8 24" /></g>,
  help: <g {...S} strokeWidth={3}><path d="M11.5 12a4.5 4.5 0 1 1 6.5 4c-1.4.7-2 1.6-2 3v1" /><circle cx="16" cy="25" r="1.4" fill="currentColor" /></g>,
  reset: <g {...S} strokeWidth={2.8}><path d="M7 16a9 9 0 1 0 3-6.7" /><path d="M6 5v6h6" /></g>,
};
