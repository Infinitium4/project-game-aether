import "./progression"; // nouvelle partie : efface l'ancien état avant de le lire
// Voies d'AEDROMA, première tranche jouable : le Penchant (Faveur de la Secte, Confiance des
// créatures), quatre petits événements à choix, l'arrivée des deux visiteurs (la Voix du Sceau au
// port, Maëlis la Dernière Chanteuse), la scène du Serment, puis la Voie choisie : ressource propre
// (Éther raffiné ou Sève d'Aube), bonus et contreparties.
// Ce fichier ne connaît ni Babylon ni React : c'est l'état du royaume, gardé dans le navigateur
// (localStorage), en attendant le serveur (docs/game-design/factions/faction-system.md §5.3).
// Essais : ?serment=1 (visiteurs tout de suite), ?voie=sceau|pacte|aucune, ?penchant=35,10,
// ?evenements=vite, ?voies=reset ; console : __aetherProto.voies.
// Les chiffres sont des valeurs de départ (docs/game-design/factions/equilibrage.md).

export type Voie = "aucune" | "sceau" | "pacte";
export type Visitors = "absents" | "arrivent" | "presents" | "partent";

export const VOIES = {
  /** Jauge à atteindre pour prêter serment à une Voie (progression-et-choix.md §1). */
  oathThreshold: 30,
  /** Visiteurs : niveau du joueur (en attendant l'Hôtel de ville niveau 3) et événements répondus. */
  visitorsLevel: 3,
  visitorsAfterEvents: 3,
  /** Premier événement après le chargement, puis délai entre deux événements (s). */
  firstEvent: 25,
  eventEvery: 75,
  /** Sceau : production des fermes, du port et de la mine locale. Au-delà de la Souillure critique, le bonus baisse. */
  sealProduction: 1.25,
  sealProductionTainted: 1.1,
  taintCritical: 70,
  /** Souillure gagnée par minute et par bâtiment producteur (fumée des ateliers), plafond 100. */
  taintPerMinute: 0.5,
  /** Éther raffiné par minute : un filet de base (tribut des mines) + par Fonderie d'éther. */
  etherBase: 2,
  etherPerMine: 1,
  etherPerFoundry: 20,
  /** Souillure en plus par minute et par Fonderie d'éther. */
  taintPerFoundry: 1.5,
  /** Tribut à la Secte : part de l'Éther prélevée, toutes les `tributeEvery` secondes. */
  tributeShare: 0.1,
  tributeEvery: 60,
  /** Pacte : Sève d'Aube par minute (base + par ferme + par Arbre-sanctuaire), +50 % si un dragon adulte veille sur l'île. */
  sapBase: 2,
  sapPerFarm: 1,
  sapPerTree: 15,
  sapDragonBonus: 1.5,
  /** Pacte : régénération des bâtiments pendant un raid (fraction de la vitesse de réparation d'après-raid). */
  regenDuringRaid: 0.15,
  /** Dragons du Sceau (Fosse de dressage) : souffle plus fort, mais chaque souffle ajoute de la Souillure. */
  dragonSealDamage: 1.5,
  dragonTaintPerBreath: 0.4,
  /** Dragons du Pacte (Sanctuaire) : chaque souffle soigne les bâtiments proches (part des PV max, rayon en m). */
  dragonPactHeal: 0.06,
  dragonPactRadius: 20,
  /** Réserve maximale des deux ressources de Voie (affichage). */
  storage: 1000,
  /** Raid punitif de la Secte X après un Serment au Pacte (s). */
  punitiveRaidAfter: 90,
  /** Fonderie d'éther : cristaux consommés par seconde et par Fonderie (3 cristaux → 1 Éther). */
  foundryCrystalsPerSecond: 1,
};

/** Faveurs de la Voie : achats payés en Éther raffiné (Sceau) ou en Sève d'Aube (Pacte). */
export interface Favor { id: string; voie: "sceau" | "pacte"; label: string; text: string; cost: number; seconds?: number; }
export const FAVORS: Favor[] = [
  { id: "poudre", voie: "sceau", label: "Poudre de la Secte", text: "Les défenses rechargent 30 % plus vite pendant 5 min.", cost: 150, seconds: 300 },
  { id: "cadence", voie: "sceau", label: "Cadence forcée", text: "Production +25 % de plus pendant 5 min (Souillure +10).", cost: 120, seconds: 300 },
  { id: "epurateur", voie: "sceau", label: "Épurateur", text: "Filtre les fumées : Souillure −30.", cost: 100 },
  { id: "chant", voie: "pacte", label: "Chant de guérison", text: "Soigne aussitôt tous les bâtiments abîmés (pas les ruines).", cost: 100 },
  { id: "seve-fertile", voie: "pacte", label: "Sève fertile", text: "Production +20 % pendant 5 min.", cost: 120, seconds: 300 },
  { id: "rosee", voie: "pacte", label: "Rosée d'Aube", text: "Régénération pendant les raids ×3 pendant 5 min.", cost: 150, seconds: 300 },
];

/** Actions de la scène que les Faveurs déclenchent (branchées par voiesScene.ts). */
export const voiesHooks: { healAll?: () => void } = {};

export interface EventChoice {
  id: string;
  label: string;
  /** Effets sur le Penchant. */
  faveur?: number;
  confiance?: number;
  /** Ressources gagnées (positives) ou payées (négatives). */
  gain?: Partial<Record<"cristaux" | "bois" | "pierre", number>>;
  /** Phrase qui suit la décision (dans le ton du lore). */
  outcome: string;
  /** Rappel dans la scène du Serment. */
  recap: string;
}

export interface VoieEvent {
  id: string;
  title: string;
  speaker: string;
  text: string;
  choices: EventChoice[];
}

/** Événements de début de partie (progression-et-choix.md §2, chapitres 1 et 2). Chacun propose au
 *  moins un choix pour chaque camp, pour que les deux Voies restent atteignables. */
export const EVENTS: VoieEvent[] = [
  {
    id: "oeuf",
    title: "L'œuf dans les ruines",
    speaker: "Odran, tailleur de pierre",
    text: "Sous les pierres de la vieille tour, j'ai trouvé ça… Un œuf de dragon, fêlé, encore tiède. Depuis les Sept Nuits, plus personne n'en avait vu un. Qu'est-ce qu'on en fait ?",
    choices: [
      { id: "proteger", label: "Le protéger et le réchauffer", confiance: 10,
        outcome: "Tu l'enveloppes de laine près du foyer. Quelque part dans les arbres, quelque chose a senti ton geste.",
        recap: "Tu as gardé l'œuf de dragon au chaud." },
      { id: "vendre", label: "Le vendre au prochain marchand", faveur: 5, gain: { cristaux: 150 },
        outcome: "Un marchand de la Guilde des Vents paie sans poser de questions. On dit que ses meilleurs clients portent un sceau pourpre.",
        recap: "Tu as vendu l'œuf de dragon." },
      { id: "laisser", label: "Le laisser où il est",
        outcome: "Le lendemain, l'œuf a disparu. Seules restent des traces de griffes dans la poussière.",
        recap: "Tu as laissé l'œuf aux ruines." },
    ],
  },
  {
    id: "pillards",
    title: "Les pillards capturés",
    speaker: "Capitaine de la garde",
    text: "Trois pillards sans bannière rôdaient près des réserves. On les tient. Ils jurent qu'ils fuient la Secte X autant que nous. Ton ordre ?",
    choices: [
      { id: "executer", label: "Les exécuter pour l'exemple", faveur: 10, confiance: -3,
        outcome: "Le ciel d'AEDROMA l'apprendra vite : ton île ne pardonne pas. Au port, quelqu'un prend note.",
        recap: "Tu as fait exécuter les pillards." },
      { id: "enroler", label: "Les enrôler de force dans les carrières", faveur: 8, gain: { pierre: 120 },
        outcome: "Ils casseront la pierre pour toi. La Secte appelle cela de la bonne gestion.",
        recap: "Tu as enrôlé les pillards dans les carrières." },
      { id: "relacher", label: "Les relâcher contre une promesse", confiance: 8, faveur: -2,
        outcome: "Ils repartent à l'aube. Un aigle tourne longtemps au-dessus de leur barque, comme pour s'en souvenir.",
        recap: "Tu as relâché les pillards sur parole." },
    ],
  },
  {
    id: "foret",
    title: "La forêt ou la forge",
    speaker: "Maîtresse des bûcherons",
    text: "Au nord de l'île pousse un bosquet d'arbres très anciens. Avec une scierie, on aurait du bois pour tout l'hiver. Les anciens disent que des esprits y dorment encore.",
    choices: [
      { id: "abattre", label: "Abattre le bosquet pour la scierie", faveur: 10, confiance: -3, gain: { bois: 250 },
        outcome: "Les arbres tombent l'un après l'autre. Cette nuit-là, aucun oiseau ne chante sur l'île.",
        recap: "Tu as abattu le bois sacré." },
      { id: "batir", label: "Bâtir autour et le préserver", confiance: 10, gain: { bois: 60 },
        outcome: "On ne prend que les branches tombées. À la lune, des lucioles dansent entre les troncs.",
        recap: "Tu as préservé le bois sacré." },
    ],
  },
  {
    id: "ecailles",
    title: "Le marchand d'écailles",
    speaker: "Un colporteur au manteau sombre",
    text: "Écailles de dragon, mon bon seigneur ! Arrachées à des bêtes vivantes, plus dures que l'acier. De quoi rendre tes murailles imprenables. Pour toi, presque rien.",
    choices: [
      { id: "acheter", label: "Acheter les écailles (80 cristaux)", faveur: 10, gain: { cristaux: -80, pierre: 150 },
        outcome: "Les écailles renforcent tes murs. Le colporteur glisse une carte frappée d'un sceau pourpre : « Mes amis aimeraient te rencontrer. »",
        recap: "Tu as acheté des écailles arrachées aux dragons." },
      { id: "denoncer", label: "Le dénoncer et confisquer sa marchandise", confiance: 10,
        outcome: "Tu fais enterrer les écailles au pied de la cascade. Le vent porte, très loin, une sorte de chant.",
        recap: "Tu as dénoncé le marchand d'écailles." },
    ],
  },
];

export interface VoiesState {
  version: 1;
  faveur: number;
  confiance: number;
  /** Décisions prises (événement → choix). */
  choices: Record<string, string>;
  /** Événement affiché, en attente d'une réponse. */
  pending?: string;
  /** Temps avant le prochain événement (s). */
  nextEventIn: number;
  /** Dernière conséquence à afficher (après une décision). */
  outcome?: { title: string; text: string };
  visitors: Visitors;
  /** Scène du Serment ouverte. */
  sceneOpen: boolean;
  /** Après « Pas encore » : niveau auquel les visiteurs reviennent. */
  backAtLevel?: number;
  notYet: number;
  voie: Voie;
  oathAt?: number;
  ether: number;
  seve: number;
  souillure: number;
  tributeIn: number;
  tributeTotal: number;
  /** Raid punitif de la Secte à venir (s), après un Serment au Pacte. */
  punitiveIn?: number;
  /** Faveurs actives : id → fin (ms, Date.now()). */
  boosts?: Record<string, number>;
  /** Fonderies à l'arrêt faute de cristaux. */
  starved?: boolean;
}

/** Événements et visiteurs en pause (pendant le tutoriel de Maëlis). */
export const voiesPause = { on: false };

const KEY = "aether-voies-v1";
const params = new URLSearchParams(window.location.search);

function fresh(): VoiesState {
  return {
    version: 1, faveur: 0, confiance: 0, choices: {}, nextEventIn: VOIES.firstEvent, visitors: "absents", sceneOpen: false,
    notYet: 0, voie: "aucune", ether: 0, seve: 0, souillure: 0, tributeIn: VOIES.tributeEvery, tributeTotal: 0,
  };
}

function load(): VoiesState {
  if (params.get("voies") === "reset") return fresh();
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as VoiesState;
      if (s?.version === 1) {
        // Visiteurs en route ou présents au rechargement : ils refont leur arrivée ; partants : partis.
        const visitors: Visitors = s.visitors === "presents" || s.visitors === "arrivent" ? "arrivent" : "absents";
        return { ...fresh(), ...s, visitors, sceneOpen: false, outcome: undefined };
      }
    }
  } catch { /* stockage indisponible : partie sans sauvegarde */ }
  return fresh();
}

const clamp = (n: number) => Math.max(0, Math.min(100, n));

let state = load();
const listeners = new Set<() => void>();
let saveTimer = 0;

function save() {
  try { window.localStorage.setItem(KEY, JSON.stringify({ ...state, sceneOpen: false, outcome: undefined })); } catch { /* sans sauvegarde */ }
}

function set(patch: Partial<VoiesState>, persist = true) {
  state = { ...state, ...patch };
  listeners.forEach(l => l());
  if (!persist) return;
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(save, 300);
}

// --- Raccourcis d'essai (URL) ------------------------------------------------------------------------
{
  const lean = params.get("penchant");
  if (lean) {
    const [f = 0, c = 0] = lean.split(",").map(n => clamp(Number(n) || 0));
    state = { ...state, faveur: f, confiance: c };
  }
  if (params.get("evenements") === "vite") state = { ...state, nextEventIn: Math.min(state.nextEventIn, 6) };
  const forced = params.get("voie");
  if (forced === "sceau" || forced === "pacte") state = { ...state, voie: forced, oathAt: state.oathAt ?? Date.now(), visitors: "absents" };
  if (forced === "aucune") state = { ...state, voie: "aucune", oathAt: undefined, ether: 0, seve: 0, souillure: 0, punitiveIn: undefined };
  if (params.get("serment") === "1" && state.voie === "aucune") {
    // Essai : les deux visiteurs arrivent tout de suite, les deux Voies sont accessibles.
    state = { ...state, faveur: Math.max(state.faveur, VOIES.oathThreshold), confiance: Math.max(state.confiance, VOIES.oathThreshold),
      visitors: "arrivent", backAtLevel: undefined };
  }
}

// --- Lecture ----------------------------------------------------------------------------------------
let playerLevel = 1;

export const voies = {
  get state(): VoiesState { return state; },
  /** Souffle d'un dragon adulte : facteur de dégâts selon la Voie (le Sceau ajoute de la Souillure). */
  dragonBreath(): number {
    if (state.voie !== "sceau") return 1;
    set({ souillure: Math.min(100, state.souillure + VOIES.dragonTaintPerBreath) });
    return VOIES.dragonSealDamage;
  },
  /** Niveau du joueur (fourni par le HUD), en attendant l'Hôtel de ville à niveaux. */
  get level() { return playerLevel; },
  set level(n: number) { playerLevel = n; },
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
  event(id = state.pending) { return EVENTS.find(e => e.id === id); },
  answered() { return EVENTS.filter(e => state.choices[e.id]).length; },
  /** Raison de refuser le Serment à cette Voie, ou undefined. */
  oathRefusal(v: Exclude<Voie, "aucune">) {
    const n = v === "sceau" ? state.faveur : state.confiance;
    if (n >= VOIES.oathThreshold) return undefined;
    return `Il faut ${VOIES.oathThreshold} de ${v === "sceau" ? "Faveur de la Secte" : "Confiance des créatures"} (tu en as ${Math.floor(n)}).`;
  },
  /** Multiplicateur de la production locale (fermes, port, mine sans serveur). */
  productionFactor() {
    if (state.voie === "pacte") return this.boosted("seve-fertile") ? 1.2 : 1;
    if (state.voie !== "sceau") return 1;
    return (state.souillure >= VOIES.taintCritical ? VOIES.sealProductionTainted : VOIES.sealProduction) + (this.boosted("cadence") ? 0.25 : 0);
  },
  /** Faveur encore active ? */
  boosted(id: string) { return (state.boosts?.[id] ?? 0) > Date.now(); },
  /** Secondes restantes d'une Faveur active. */
  boostLeft(id: string) { return Math.max(0, Math.ceil(((state.boosts?.[id] ?? 0) - Date.now()) / 1000)); },
  reloadFactor() { return state.voie === "sceau" && this.boosted("poudre") ? 0.7 : 1; },
  regenFactor() { return this.boosted("rosee") ? 3 : 1; },
  /** Achète une Faveur ; renvoie la raison du refus ou undefined. */
  buyFavor(id: string) {
    const f = FAVORS.find(x => x.id === id);
    if (!f || f.voie !== state.voie) return "Cette Faveur n'appartient pas à ta Voie.";
    const have = f.voie === "sceau" ? state.ether : state.seve;
    if (have < f.cost) return `Il manque ${Math.ceil(f.cost - have)} ${f.voie === "sceau" ? "Éther raffiné" : "Sève d'Aube"}.`;
    if (f.seconds && this.boosted(f.id)) return "Cette Faveur est déjà active.";
    const patch: Partial<VoiesState> = f.voie === "sceau" ? { ether: state.ether - f.cost } : { seve: state.seve - f.cost };
    if (f.seconds) patch.boosts = { ...state.boosts, [f.id]: Date.now() + f.seconds * 1000 };
    if (f.id === "cadence") patch.souillure = Math.min(100, state.souillure + 10);
    if (f.id === "epurateur") patch.souillure = Math.max(0, state.souillure - 30);
    if (f.id === "chant") voiesHooks.healAll?.();
    set(patch);
    return undefined;
  },
  /** Rappels des décisions, pour la scène du Serment. */
  recap(): string[] {
    return EVENTS.flatMap(e => {
      const c = e.choices.find(x => x.id === state.choices[e.id]);
      return c ? [c.recap] : [];
    });
  },

  // --- Actions ------------------------------------------------------------------------------------
  /** Répond à l'événement affiché ; renvoie les ressources gagnées/payées pour le HUD. */
  answer(eventId: string, choiceId: string) {
    const e = EVENTS.find(x => x.id === eventId);
    const c = e?.choices.find(x => x.id === choiceId);
    if (!e || !c || state.choices[eventId]) return undefined;
    set({
      faveur: clamp(state.faveur + (c.faveur ?? 0)), confiance: clamp(state.confiance + (c.confiance ?? 0)),
      choices: { ...state.choices, [eventId]: choiceId }, pending: undefined, nextEventIn: VOIES.eventEvery,
      outcome: { title: e.title, text: c.outcome },
    });
    return c;
  },
  dismissOutcome() { set({ outcome: undefined }, false); },
  /** Montre un événement tout de suite (essai : __aetherProto.voies.evenement("oeuf")). */
  showEvent(id?: string) {
    const e = id ? EVENTS.find(x => x.id === id) : EVENTS.find(x => !state.choices[x.id]);
    if (!e) return false;
    const choices = { ...state.choices };
    delete choices[e.id];
    set({ choices, pending: e.id, outcome: undefined });
    return true;
  },
  /** Fait venir les deux visiteurs (le Serment devient possible). */
  callVisitors() {
    if (state.voie !== "aucune" || state.visitors === "presents" || state.visitors === "arrivent") return;
    set({ visitors: "arrivent", backAtLevel: undefined });
  },
  visitorsArrived() { if (state.visitors === "arrivent") set({ visitors: "presents", sceneOpen: true }); },
  visitorsGone() { if (state.visitors === "partent") set({ visitors: "absents" }); },
  openScene() { if (state.visitors === "presents" && state.voie === "aucune") set({ sceneOpen: true }, false); },
  closeScene() { set({ sceneOpen: false }, false); },
  /** « Pas encore » : les visiteurs repartent et reviennent au prochain niveau. */
  notYet(level: number) {
    set({ sceneOpen: false, visitors: "partent", notYet: state.notYet + 1, backAtLevel: level + 1 });
  },
  /** Le Serment. Renvoie la raison du refus, ou undefined. */
  swear(v: Exclude<Voie, "aucune">) {
    const refused = this.oathRefusal(v);
    if (refused) return refused;
    set({
      voie: v, oathAt: Date.now(), sceneOpen: false, visitors: "partent", tributeIn: VOIES.tributeEvery,
      punitiveIn: v === "pacte" ? VOIES.punitiveRaidAfter : undefined,
    });
    save();
    return undefined;
  },
  /** Essai : ajoute de la ressource de Voie (bouton + du HUD). */
  addVoieResource(n: number) {
    if (state.voie === "sceau") set({ ether: Math.min(VOIES.storage, state.ether + n) });
    if (state.voie === "pacte") set({ seve: Math.min(VOIES.storage, state.seve + n) });
  },
  setLean(faveur: number, confiance: number) { set({ faveur: clamp(faveur), confiance: clamp(confiance) }); },
  /** Efface tout (Sans serment, jauges à zéro). */
  reset() {
    state = fresh();
    save();
    listeners.forEach(l => l());
  },

  /** Avance le temps (une fois par seconde environ). `ctx` : ce que la scène sait de l'île. */
  tick(dt: number, ctx: { level: number; producers: number; mines: number; farms: number; foundries: number; trees: number; starved?: boolean; adultDragons: number; raiding: boolean }) {
    const patch: Partial<VoiesState> = {};
    const notes: string[] = [];
    // Événements de début de partie (pas pendant un raid, un à la fois).
    if (!voiesPause.on && state.voie === "aucune" && !state.pending && !state.sceneOpen && !ctx.raiding && (state.visitors === "absents" || state.visitors === "partent")) {
      const next = EVENTS.find(e => !state.choices[e.id]);
      if (next) {
        const left = state.nextEventIn - dt;
        if (left <= 0) { patch.pending = next.id; patch.outcome = undefined; patch.nextEventIn = VOIES.eventEvery; }
        else patch.nextEventIn = left;
      }
    }
    // Arrivée des visiteurs : niveau atteint et assez de décisions prises (ou retour après « Pas encore »).
    if (!voiesPause.on && state.voie === "aucune" && state.visitors === "absents" && !ctx.raiding) {
      const ready = state.backAtLevel !== undefined
        ? ctx.level >= state.backAtLevel
        : ctx.level >= VOIES.visitorsLevel && this.answered() >= VOIES.visitorsAfterEvents;
      if (ready) { patch.visitors = "arrivent"; patch.backAtLevel = undefined; }
    }
    if (state.voie === "sceau") {
      if (!!ctx.starved !== !!state.starved) {
        patch.starved = !!ctx.starved;
        if (ctx.starved) notes.push("Fonderie d'éther à l'arrêt : plus assez de cristaux à raffiner.");
      }
      const ether = Math.min(VOIES.storage, state.ether + (VOIES.etherBase + VOIES.etherPerMine * ctx.mines + VOIES.etherPerFoundry * ctx.foundries) * dt / 60);
      patch.ether = ether;
      patch.souillure = Math.min(100, state.souillure + (VOIES.taintPerMinute * ctx.producers + VOIES.taintPerFoundry * ctx.foundries) * dt / 60);
      if (state.souillure < VOIES.taintCritical && patch.souillure >= VOIES.taintCritical) {
        notes.push("Souillure critique : la fumée étouffe les champs, le bonus de production du Sceau baisse.");
      }
      const tributeIn = state.tributeIn - dt;
      if (tributeIn <= 0) {
        const paid = Math.floor(ether * VOIES.tributeShare);
        patch.tributeIn = VOIES.tributeEvery;
        if (paid > 0) {
          patch.ether = ether - paid;
          patch.tributeTotal = state.tributeTotal + paid;
          notes.push(`La Secte prélève son tribut : ${paid} Éther raffiné.`);
        }
      } else patch.tributeIn = tributeIn;
    }
    if (state.voie === "pacte") {
      const rate = (VOIES.sapBase + VOIES.sapPerFarm * ctx.farms + VOIES.sapPerTree * ctx.trees) * (ctx.adultDragons > 0 ? VOIES.sapDragonBonus : 1);
      patch.seve = Math.min(VOIES.storage, state.seve + rate * dt / 60);
    }
    let punitive = false;
    if (state.punitiveIn !== undefined) {
      const left = state.punitiveIn - dt;
      if (left <= 0) { patch.punitiveIn = undefined; punitive = true; } else patch.punitiveIn = left;
    }
    set(patch);
    return { notes, punitive };
  },
};

/** Libellés et couleurs de chaque Voie (HUD, scène). */
export const VOIE_INFO = {
  aucune: { name: "Sans serment", title: "Gardien de Sylvaris", resource: undefined },
  sceau: { name: "Voie du Sceau", title: "Vassal du Sceau", resource: "Éther raffiné" },
  pacte: { name: "Voie du Pacte", title: "Gardien du Pacte", resource: "Sève d'Aube" },
} as const;
