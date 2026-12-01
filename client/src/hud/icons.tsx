// Pictogrammes illustrés originaux du HUD Aether (SVG dessinés ici, aucune ressource externe).
// Style : formes pleines colorées, contour sombre épais, petit reflet clair, comme des icônes peintes.
export type IconName =
  | "mail" | "chat" | "alliance" | "swords" | "map" | "calendar" | "shop" | "plus" | "close" | "help"
  | "reset" | "quest" | "settings" | "shield" | "hammer" | "castle" | "lock" | "sound" | "mute" | "star";

const INK = "#0b2a22";
const O = { stroke: INK, strokeWidth: 1.8, strokeLinejoin: "round", strokeLinecap: "round" } as const;
const L = { fill: "none", stroke: INK, strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return <svg className={className ? `ah-icon ${className}` : "ah-icon"} viewBox="0 0 32 32" aria-hidden="true">{PATHS[name]}</svg>;
}

const PATHS: Record<IconName, React.ReactNode> = {
  // Lettre scellée à la cire émeraude.
  mail: <g>
    <rect x="3.5" y="7.5" width="25" height="18" rx="2.5" fill="#fbf3dc" {...O} />
    <path d="M4.5 9l11.5 9 11.5-9" {...L} fill="#eadbb2" />
    <circle cx="16" cy="18.5" r="3.6" fill="#1f8a63" {...O} />
    <path d="M14.6 17.6l2.8 1.8" stroke="#9ff0cf" strokeWidth="1.3" strokeLinecap="round" />
  </g>,
  chat: <g>
    <path d="M6 6h20a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H15l-6 5v-5H6a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3z" fill="#fbf3dc" {...O} />
    <circle cx="11" cy="13.5" r="1.6" fill={INK} /><circle cx="16" cy="13.5" r="1.6" fill={INK} /><circle cx="21" cy="13.5" r="1.6" fill={INK} />
  </g>,
  // Écu d'alliance : feuille d'or sur émeraude, deux bulles de discussion.
  alliance: <g>
    <path d="M16 3l11 4v8c0 7-5 11.5-11 14-6-2.5-11-7-11-14V7z" fill="#1f8a63" {...O} />
    <path d="M16 6l8 3v6c0 5-3.6 8.4-8 10.4" fill="#3ccfc4" opacity=".55" />
    <path d="M16 9c3.5 2.5 4.2 6.8 0 12-4.2-5.2-3.5-9.5 0-12z" fill="#ffe596" {...O} />
    <path d="M16 11.5v8" stroke="#9a6b1c" strokeWidth="1.2" strokeLinecap="round" />
  </g>,
  // Deux épées croisées, lames d'acier, gardes et pommeaux dorés.
  swords: <g>
    <g transform="rotate(45 16 16)">
      <path d="M14.6 2.5h2.8l.6 17h-4z" fill="#eef4f7" {...O} />
      <path d="M16 3.5v15" stroke="#a9bcc6" strokeWidth="1" />
      <rect x="10.5" y="19" width="11" height="3" rx="1.5" fill="#e6bd4f" {...O} />
      <rect x="14.5" y="22" width="3" height="5.5" rx="1" fill="#7a4a22" {...O} />
      <circle cx="16" cy="29" r="2" fill="#e6bd4f" {...O} />
    </g>
    <g transform="rotate(-45 16 16)">
      <path d="M14.6 2.5h2.8l.6 17h-4z" fill="#eef4f7" {...O} />
      <path d="M16 3.5v15" stroke="#a9bcc6" strokeWidth="1" />
      <rect x="10.5" y="19" width="11" height="3" rx="1.5" fill="#e6bd4f" {...O} />
      <rect x="14.5" y="22" width="3" height="5.5" rx="1" fill="#7a4a22" {...O} />
      <circle cx="16" cy="29" r="2" fill="#e6bd4f" {...O} />
    </g>
  </g>,
  // Carte des îles sur parchemin.
  map: <g>
    <path d="M3.5 8l8-3 9 3 8-3v19l-8 3-9-3-8 3z" fill="#fbf3dc" {...O} />
    <path d="M11.5 5v19M20.5 8v19" {...L} strokeWidth="1.2" />
    <ellipse cx="16" cy="15" rx="4.2" ry="2.4" fill="#5cc48a" {...O} strokeWidth="1.3" />
    <path d="M14 15.5l-1 3h6l-1-3" fill="#8a6a46" stroke={INK} strokeWidth="1" />
    <path d="M23 18l3 3M26 18l-3 3" stroke="#d9533f" strokeWidth="1.8" strokeLinecap="round" />
  </g>,
  calendar: <g>
    <rect x="4.5" y="6.5" width="23" height="21" rx="3" fill="#fbf3dc" {...O} />
    <path d="M4.5 9.5a3 3 0 0 1 3-3h17a3 3 0 0 1 3 3V13h-23z" fill="#d9533f" {...O} />
    <path d="M10.5 4v5M21.5 4v5" {...L} strokeWidth="2.4" />
    <path d="M16 15.2l1.6 3.2 3.5.5-2.5 2.4.6 3.5-3.2-1.7-3.2 1.7.6-3.5-2.5-2.4 3.5-.5z" fill="#e6bd4f" {...O} strokeWidth="1.2" />
  </g>,
  // Coffre au trésor cerclé d'or, gemme turquoise.
  shop: <g>
    <path d="M4 14c0-5 4-8 12-8s12 3 12 8z" fill="#b2763a" {...O} />
    <path d="M7 13c.5-3 3.5-5 9-5" stroke="#e3a865" strokeWidth="1.4" fill="none" strokeLinecap="round" />
    <rect x="4" y="14" width="24" height="13" rx="1.5" fill="#8f5a2a" {...O} />
    <path d="M4 18h24" stroke={INK} strokeWidth="1.4" />
    <path d="M9 6.6V27M23 6.6V27" stroke="#e6bd4f" strokeWidth="2.6" />
    <path d="M9 6.6V27M23 6.6V27" stroke={INK} strokeWidth=".8" opacity=".5" />
    <rect x="12.5" y="12.5" width="7" height="8.5" rx="1.5" fill="#e6bd4f" {...O} />
    <path d="M16 14.3l2 2.4-2 2.6-2-2.6z" fill="#3ccfc4" stroke={INK} strokeWidth="1" />
  </g>,
  plus: <g><path d="M16 6v20M6 16h20" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" /></g>,
  close: <g><path d="M8 8l16 16M24 8L8 24" fill="none" stroke="#fff" strokeWidth="4.2" strokeLinecap="round" /></g>,
  help: <g>
    <circle cx="16" cy="16" r="12.5" fill="#3ccfc4" {...O} />
    <path d="M11.8 12.4a4.3 4.3 0 1 1 6.2 3.8c-1.4.7-2 1.5-2 2.8v.8" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
    <circle cx="16" cy="23.6" r="1.8" fill="#fff" />
  </g>,
  reset: <g><path d="M7 16a9 9 0 1 0 3-6.7" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" /><path d="M5.5 4.5v6.5H12" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></g>,
  // Parchemin de quête roulé, ruban violet.
  quest: <g>
    <rect x="7" y="5" width="18" height="22" rx="1.5" fill="#fbf3dc" {...O} />
    <rect x="4.5" y="3.5" width="23" height="4" rx="2" fill="#e3c58a" {...O} />
    <rect x="4.5" y="24.5" width="23" height="4" rx="2" fill="#e3c58a" {...O} />
    <path d="M10.5 11h11M10.5 14.5h11M10.5 18h7" stroke="#8a7a58" strokeWidth="1.6" strokeLinecap="round" />
    <path d="M20 17l3 0v8l-1.5-1.4L20 25z" fill="#9b6fd6" {...O} strokeWidth="1.2" />
  </g>,
  // Engrenage de fer à cœur doré.
  settings: <g>
    <path d="M14 3h4l.7 3.4 2.6 1.1 2.9-1.9 2.8 2.8-1.9 2.9 1.1 2.6L29.6 14v4l-3.4.7-1.1 2.6 1.9 2.9-2.8 2.8-2.9-1.9-2.6 1.1L18 29.6h-4l-.7-3.4-2.6-1.1-2.9 1.9-2.8-2.8 1.9-2.9-1.1-2.6L2.4 18v-4l3.4-.7 1.1-2.6-1.9-2.9 2.8-2.8 2.9 1.9 2.6-1.1z"
      fill="#c9d3da" {...O} />
    <circle cx="16" cy="16" r="5" fill="#e6bd4f" {...O} />
    <circle cx="16" cy="16" r="2" fill={INK} />
  </g>,
  // Bouclier de défense : canon et boulet.
  shield: <g>
    <path d="M16 3l11 4v8c0 7-5 11.5-11 14-6-2.5-11-7-11-14V7z" fill="#2f86c8" {...O} />
    <path d="M16 6l8 3v6c0 5-3.6 8.4-8 10.4z" fill="#b8e2ff" opacity=".45" />
    <path d="M10 17.5l9-5 1.8 3.2-9 5z" fill="#4a4f5c" {...O} strokeWidth="1.4" />
    <circle cx="12.5" cy="20.5" r="2.6" fill="#7a4a22" {...O} strokeWidth="1.3" />
    <circle cx="22.5" cy="10.5" r="1.8" fill={INK} />
  </g>,
  // Marteau de bâtisseur.
  hammer: <g>
    <path d="M17.5 13.5l-11 11a2.2 2.2 0 0 0 3 3l11-11z" fill="#b2763a" {...O} />
    <path d="M13 6.5l6-3 9 9-3 6-3.5-3.5-2.5 2.5-4-4 2.5-2.5z" fill="#c9d3da" {...O} />
    <path d="M19.5 5l7.5 7.5" stroke="#fff" strokeWidth="1.2" opacity=".7" strokeLinecap="round" />
  </g>,
  // Tour de château sylvarienne (bâtiments).
  castle: <g>
    <path d="M6 28V13h3v-3h3v3h2V9h4v4h2v-3h3v3h3v15z" fill="#efe6cf" {...O} />
    <path d="M16 2.5l3.5 6.5h-7z" fill="#1f8a63" {...O} />
    <path d="M13.5 28v-5a2.5 2.5 0 0 1 5 0v5z" fill="#7a4a22" {...O} strokeWidth="1.4" />
    <rect x="8.5" y="16.5" width="2.4" height="3.4" rx="1.2" fill={INK} />
    <rect x="21.1" y="16.5" width="2.4" height="3.4" rx="1.2" fill={INK} />
  </g>,
  lock: <g>
    <path d="M10 14v-3.5a6 6 0 0 1 12 0V14" fill="none" stroke={INK} strokeWidth="5" />
    <path d="M10 14v-3.5a6 6 0 0 1 12 0V14" fill="none" stroke="#c9d3da" strokeWidth="2.4" />
    <rect x="6.5" y="13.5" width="19" height="15" rx="3" fill="#e6bd4f" {...O} />
    <circle cx="16" cy="20" r="2.2" fill={INK} /><path d="M16 21v3.5" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
  </g>,
  sound: <g>
    <path d="M5 12h5l7-6v20l-7-6H5z" fill="#fbf3dc" {...O} />
    <path d="M21 11.5a6 6 0 0 1 0 9M24 8a10.5 10.5 0 0 1 0 16" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
  </g>,
  mute: <g>
    <path d="M5 12h5l7-6v20l-7-6H5z" fill="#fbf3dc" {...O} />
    <path d="M21 12l7 8M28 12l-7 8" fill="none" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" />
  </g>,
  star: <g><path d="M16 3.5l3.7 7.6 8.3 1.2-6 5.9 1.4 8.3-7.4-3.9-7.4 3.9 1.4-8.3-6-5.9 8.3-1.2z" fill="#ffe596" {...O} /></g>,
};
