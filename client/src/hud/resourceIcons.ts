// Icônes des ressources (SVG dessinés ici, sans fichier) : Élixir, Pièces, Gemmes.
// Les Cristaux kyber gardent l'icône PNG des cristaux.
const svg = (body: string) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${body}</svg>`)}`;

export const RESOURCE_SVG = {
  /** Fiole d'élixir rose. */
  elixir: svg(`<path d="M25 6h14v5h-3v12l14 22c3 6-1 13-8 13H20c-7 0-11-7-8-13l14-22V11h-3z" fill="#fff3fb" stroke="#5a1846" stroke-width="3" stroke-linejoin="round"/>
<path d="M17 42h30l3 5c2 4-1 8-5 8H19c-4 0-7-4-5-8z" fill="#e43fb0"/><circle cx="28" cy="46" r="3" fill="#ffc2ec"/><circle cx="37" cy="50" r="2" fill="#ffc2ec"/>`),
  /** Pièce d'or. */
  pieces: svg(`<circle cx="32" cy="34" r="24" fill="#b07a12"/><circle cx="32" cy="30" r="24" fill="#ffd34d" stroke="#8a5a08" stroke-width="3"/>
<circle cx="32" cy="30" r="16" fill="none" stroke="#e0a520" stroke-width="3"/><path d="M27 22h10l-2 4h-3v12h-4V26h-3z" fill="#b07a12"/>`),
  /** Gemme verte taillée. */
  gemmes: svg(`<path d="M18 10h28l12 14-26 32L6 24z" fill="#3ee07a" stroke="#0d5a2c" stroke-width="3" stroke-linejoin="round"/>
<path d="M6 24h52M18 10l8 14 6-14 6 14 8-14M26 24l6 32 6-32" fill="none" stroke="#0d5a2c" stroke-width="2"/><path d="M20 13l-6 9h10z" fill="#c8ffd8"/>`),
};
