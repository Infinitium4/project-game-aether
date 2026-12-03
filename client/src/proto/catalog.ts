/** Bâtiments proposés dans le menu du prototype. Les fichiers viennent de art/exports/batiments/. */
export interface BuildingType {
  id: string;
  label: string;
  /** Modèle terminé (niveau 1). */
  file: string;
  /** Version « en chantier » affichée pendant la construction. */
  siteFile: string;
  color: string;
  /** Rayon d'emplacement nécessaire (m), comparé à extras.radius des ancres BUILD_xx (port). */
  slotRadius: number;
  /** Côté de l'emprise en cases de la grille de construction (GRID_CELL m par case). */
  cells: number;
  /** Bâtiment exclusif d'une Voie (voies.ts) : visible dans la Boutique seulement après ce Serment. */
  voie?: "sceau" | "pacte";
}

export const BUILDINGS: BuildingType[] = [
  { id: "maison", label: "Maison", file: "batiments/maison.glb", siteFile: "batiments/maison-chantier.glb", color: "#5fc9b0", slotRadius: 5, cells: 4 },
  { id: "ferme", label: "Ferme", file: "batiments/ferme.glb", siteFile: "batiments/ferme-chantier.glb", color: "#d9b85c", slotRadius: 9, cells: 6 },
  // Extracteur d'élixir : commun à toutes les Voies (tools/art/build_extracteur.py).
  { id: "extracteur", label: "Extracteur d'élixir", file: "batiments/extracteur.glb", siteFile: "batiments/extracteur-chantier.glb", color: "#e43fb0", slotRadius: 4, cells: 3 },
  { id: "mine-de-cristal", label: "Mine de cristal", file: "batiments/mine-de-cristal.glb", siteFile: "batiments/mine-de-cristal-chantier.glb", color: "#a98be0", slotRadius: 8, cells: 7 },
  // Port aérien : art/exports/port/port.glb (modèle provisoire dans le code s'il manque).
  // Ses points d'amarrage sont les nœuds DOCK_01, DOCK_02… du modèle.
  { id: "port", label: "Port aérien", file: "port/port.glb", siteFile: "port/port-chantier.glb", color: "#6fb6e8", slotRadius: 5, cells: 0 },
  { id: "hotel-de-ville", label: "Hôtel de ville", file: "batiments/hotel-de-ville.glb", siteFile: "batiments/hotel-de-ville-chantier.glb", color: "#e8d9a8", slotRadius: 11, cells: 8 },
  // Défense : art/exports/defenses/canon.glb (nœuds TOURELLE, CANON_PIVOT, MUZZLE, clip « tir »).
  { id: "canon", label: "Canon de défense", file: "defenses/canon.glb", siteFile: "defenses/canon-chantier.glb", color: "#e0a24a", slotRadius: 4, cells: 3 },
  // Tour d'archers et mortier : art/exports/defenses/ (mêmes nœuds que le canon : TOURELLE, CANON_PIVOT, MUZZLE, clip « tir »).
  { id: "tour-archers", label: "Tour d'archers", file: "defenses/tour-archers.glb", siteFile: "defenses/tour-archers-chantier.glb", color: "#5fc9d0", slotRadius: 4, cells: 3 },
  { id: "mortier", label: "Mortier", file: "defenses/mortier.glb", siteFile: "defenses/mortier-chantier.glb", color: "#c07a4a", slotRadius: 4, cells: 3 },
  // Caserne : art/exports/batiments/caserne.glb (nœud SORTIE = où sortent les troupes formées).
  { id: "caserne", label: "Caserne", file: "batiments/caserne.glb", siteFile: "batiments/caserne-chantier.glb", color: "#3fae7a", slotRadius: 8, cells: 5 },
  // Dragonnerie : art/exports/batiments/dragonnerie.glb (nœuds NID, PERCHOIR_1, PERCHOIR_2, ENVOL). Élevage : creatures.ts.
  { id: "dragonnerie", label: "Dragonnerie", file: "batiments/dragonnerie.glb", siteFile: "batiments/dragonnerie-chantier.glb", color: "#b07ad0", slotRadius: 9, cells: 6 },
  // Exclusifs des Voies (tools/art/build_voies.py) : Fonderie d'éther (nœuds FUMEE_1, FUMEE_2, CUVE) et
  // Arbre-sanctuaire (nœud SEVE). Production de leur ressource : voies.ts / voiesScene.ts.
  { id: "fonderie-ether", label: "Fonderie d'éther", file: "batiments/fonderie-ether.glb", siteFile: "batiments/fonderie-ether-chantier.glb", color: "#b8306a", slotRadius: 7, cells: 4, voie: "sceau" },
  { id: "arbre-sanctuaire", label: "Arbre-sanctuaire", file: "batiments/arbre-sanctuaire.glb", siteFile: "batiments/arbre-sanctuaire-chantier.glb", color: "#3cae64", slotRadius: 7, cells: 4, voie: "pacte" },
];

// --- Créatures mystiques élevées à la Dragonnerie (creatures.ts) --------------------------------

export type CreatureId = "dragon-rouge" | "dragon-vert";
export type CreatureStage = "oeuf" | "bebe" | "adulte";

export interface CreatureType {
  id: CreatureId;
  label: string;
  /** Modèle adulte animé (art/exports/creatures/) : clips idle, marche, vol, vol_surplace, decollage,
   *  atterrissage, attaque, rugir. Le bébé est le même modèle en plus petit. */
  file: string;
  /** Œuf posé dans le nid pendant l'incubation. */
  egg: string;
  /** Prix de l'œuf, payé au lancement (ressources du HUD). */
  cost: Partial<Record<"cristaux" | "bois" | "pierre", number>>;
  /** Durées (s) : incubation de l'œuf, puis croissance du bébé jusqu'à l'âge adulte. */
  hatch: number;
  grow: number;
  /** Taille du bébé à l'éclosion puis à la fin de sa croissance (1 = adulte). */
  babyScale: [number, number];
  /** Taille de l'adulte (1 = taille du modèle livré). */
  adultScale: number;
  /** Vol : vitesse (m/s), altitude au-dessus du nid (m), rayon de ronde (m). */
  flySpeed: number;
  flyHeight: [number, number];
  flyRadius: [number, number];
  /** Défense pendant les raids : dégâts d'un souffle, temps entre deux souffles (s), portée du souffle (m). */
  damage: number;
  reload: number;
  breath: number;
  /** Couleurs du souffle (début, fin). */
  breathColor: [string, string];
  /** Texte de la carte dans le menu de la Dragonnerie. */
  role: string;
}

/** Créatures proposées à la Dragonnerie (valeurs de départ, à équilibrer). Pour en ajouter une : une
 *  entrée ici, son modèle et son œuf dans art/exports/creatures/, son icône dans hud/icons/. */
export const CREATURES: CreatureType[] = [
  {
    id: "dragon-rouge", label: "Dragon rouge", file: "creatures/dragon-rouge.glb", egg: "creatures/oeuf-dragon-rouge.glb",
    cost: { cristaux: 180, bois: 200 }, hatch: 25, grow: 50, babyScale: [0.3, 0.6], adultScale: 1.15,
    flySpeed: 13, flyHeight: [20, 30], flyRadius: [30, 48],
    damage: 1.4, reload: 3.4, breath: 34, breathColor: ["#fff0a0", "#e0401a"],
    role: "Grand et puissant. Pendant les raids, il crache des flammes sur les navires de la Secte X.",
  },
  {
    id: "dragon-vert", label: "Dragon vert", file: "creatures/dragon-vert.glb", egg: "creatures/oeuf-dragon-vert.glb",
    cost: { cristaux: 150, pierre: 180 }, hatch: 20, grow: 40, babyScale: [0.3, 0.6], adultScale: 1.0,
    flySpeed: 16, flyHeight: [16, 26], flyRadius: [24, 40],
    damage: 0.8, reload: 1.9, breath: 30, breathColor: ["#e8ffa0", "#3fae3a"],
    role: "Agile et rapide. Souffle acide moins fort mais plus fréquent contre les navires.",
  },
];

export const DRAGONRY = {
  /** Créatures (œufs compris) par Dragonnerie terminée : une par perchoir. */
  perBuilding: 2,
  /** Temps posé au perchoir puis temps de vol avant de revenir (s, au hasard entre les deux). */
  perch: [14, 28] as [number, number],
  flight: [16, 30] as [number, number],
  /** Distance (m, depuis le centre de l'île) à laquelle les dragons partent attaquer un navire. */
  raidRange: 170,
};

export type TroopId = "terre" | "ciel" | "police" | "templier" | "gardien";

export interface TroopType {
  id: TroopId;
  label: string;
  /** Modèle : le villageois avec armure, arme et gestes de troupe (art/exports/personnages/). */
  file: string;
  /** Coût de formation, payé au lancement (ressources du HUD). */
  cost: Partial<Record<"cristaux" | "bois" | "pierre", number>>;
  /** Durée de formation (s). */
  seconds: number;
  /** Rôle affiché dans le menu de la caserne. */
  role: string;
  /** Unité réservée à une Voie (Sceau ou Pacte) : formée seulement après le Serment. */
  voie?: "sceau" | "pacte";
  /** Combat : points de vie et dégâts par coup (sinon SOLDIER_FIGHT). */
  hp?: number;
  damage?: number;
  /** Teinte multipliée sur les couleurs du modèle (ex. armure de jade). */
  tint?: [number, number, number];
}

/** Troupes formées à la caserne (valeurs de départ, à équilibrer). */
export const TROOPS: TroopType[] = [
  { id: "terre", label: "Soldat de terre", file: "personnages/soldat-terre.glb", cost: { bois: 60, cristaux: 15 }, seconds: 10,
    role: "Lance et écu. Patrouille en escouade de 3 et part en reconnaissance au bord de l'île." },
  { id: "ciel", label: "Soldat de mer et d'air", file: "personnages/soldat-ciel.glb", cost: { pierre: 50, cristaux: 30 }, seconds: 12,
    role: "Aéronaute. Sert les canons (tir 2,5 fois plus rapide), sinon garde le port." },
  { id: "police", label: "Garde du village", file: "personnages/soldat-police.glb", cost: { bois: 40, pierre: 20 }, seconds: 7,
    role: "Matraque et lanterne. Fait la ronde à deux entre les maisons du village." },
  // Unités des Voies : modèles déjà là (templier de la Secte X, soldat de terre teinté de jade).
  { id: "templier", label: "Templier d'élite", file: "personnages/templier-secte-x.glb", cost: { pierre: 80, cristaux: 60 }, seconds: 14,
    voie: "sceau", hp: 10, damage: 2,
    role: "Voie du Sceau. Prêté par la Secte X : frappe deux fois plus fort qu'un soldat. Patrouille à deux." },
  { id: "gardien", label: "Gardien du Sanctuaire", file: "personnages/soldat-terre.glb", cost: { bois: 90, cristaux: 40 }, seconds: 14,
    voie: "pacte", hp: 16, tint: [0.55, 1.0, 0.6],
    role: "Voie du Pacte. Armure de jade bénie par la Sève : encaisse presque trois fois plus de coups. Patrouille à deux." },
];

export const ARMY = {
  /** Places de troupes par caserne terminée. */
  perBarracks: 12,
  /** Formations en attente au plus (toutes casernes confondues). */
  queueMax: 6,
  /** Taille des escouades : soldats de terre, aéronautes en garde, gardes du village. */
  squad: { terre: 3, ciel: 2, police: 2, templier: 2, gardien: 2 } as Record<TroopId, number>,
  /** Un canon sans servant tire plus lentement (multiplie le temps de rechargement). */
  uncrewedReload: 2.5,
};

/** Réglages des canons et du raid de test de la Secte X (?raids=off dans l'adresse pour le couper). */
export const DEFENSE = {
  /** Portée de tir (m) et cadence (s entre deux tirs). */
  range: 150,
  reload: 2.6,
  /** Vitesse moyenne du boulet (m/s) et gravité appliquée (m/s²). */
  ballSpeed: 55,
  gravity: 20,
  /** Imprécision du tir (fraction de la vitesse) : certains boulets manquent. */
  spread: 0.025,
  /** Vitesse de rotation de la tourelle (rad/s) et limites de hausse (rad). */
  turnSpeed: 1.6,
  minPitch: -0.2,
  maxPitch: 0.85,
  /** Raid : premier raid après la pose du premier canon, puis délai entre deux raids (s). */
  firstRaid: 120,
  raidEvery: 240,
  raiderFile: "port/bateau-pirate-sombre.glb",
  /** Équipage : templiers de la Secte X debout sur le pont de chaque navire de raid (modèle statique).
   *  Places en repère Babylon du navire : [x, hauteur du pont, z (proue vers +Z), cap en rad]. */
  crewFile: "personnages/templier-secte-x.glb",
  crewScale: 1.25,
  crewSpots: [[1.2, 1.22, -2.4, 1.57], [-1.2, 1.22, -2.4, -1.57], [0, 1.45, 3.6, 0], [0.9, 1.9, 1.4, 0.6]] as [number, number, number, number][],
  /** Touches avant de couler, vitesse (m/s), rayon de touche (m), distance de ronde hors de l'île (m). */
  raiderHp: 5,
  raiderSpeed: 9,
  hitRadius: 9,
  orbitMargin: 28,
};

/** Templiers de la Secte X qui sautent des navires sur l'île pendant un raid (templars.ts). */
export const TEMPLARS = {
  file: "personnages/templier-secte-x.glb",
  /** Points de vie, vitesse de marche (m/s). */
  hp: 8,
  speed: 1.3,
  /** Dégâts d'un coup d'épée sur un bâtiment / sur un soldat ; un coup toutes les `swing` s. */
  buildingDamage: 3,
  soldierDamage: 1,
  swing: 1.1,
  /** Temps entre deux sauts depuis un même navire (s), templiers à terre au plus, durée du saut (s). */
  leapEvery: 7,
  maxOnIsland: 8,
  leapTime: 1.7,
};

/** Combat au corps à corps des soldats contre les templiers : points de vie d'un soldat, dégâts
 *  d'un coup (un toutes les TEMPLARS.swing s), allonge (m), distance à laquelle il repère un templier
 *  (150 m : toute l'île, tous les soldats à pied accourent). */
export const SOLDIER_FIGHT = { hp: 6, damage: 1, reach: 2.3, sight: 150 };

export type Difficulty = "facile" | "normal" | "difficile";

/** Raid de la Secte X : vagues de navires qui bombardent l'île (valeurs de départ, à équilibrer).
 *  Difficulté : ?difficulte=facile|normal|difficile dans l'adresse, ou boutons du bilan. */
export const RAID = {
  difficulty: {
    // ships : navires par vague ; hp/damage/reload : multiplicateurs (points de vie du navire,
    // dégâts d'un boulet pirate, temps entre deux bordées).
    facile: { ships: [1, 2], hp: 0.8, damage: 0.6, reload: 1.35 },
    normal: { ships: [1, 2, 3], hp: 1, damage: 1, reload: 1 },
    difficile: { ships: [2, 3, 3, 4], hp: 1.25, damage: 1.4, reload: 0.8 },
  } as Record<Difficulty, { ships: number[]; hp: number; damage: number; reload: number }>,
  /** Pause entre deux vagues (s). */
  wavePause: 5,
  /** Portée des canons pirates (m, distance au sol entre le navire et la cible). */
  range: 120,
  /** Temps entre deux bordées d'un navire (s) et nombre de canons par flanc. */
  reload: 6.5,
  gunsPerSide: 3,
  /** Dégâts d'un boulet pirate (points de vie du bâtiment) et imprécision (m autour du point visé). */
  damage: 6,
  spread: 3.5,
  /** Points de vie des bâtiments et défenses. */
  buildingHp: {
    "maison": 60, "ferme": 80, "extracteur": 60, "mine-de-cristal": 90, "hotel-de-ville": 160, "caserne": 110,
    "canon": 70, "tour-archers": 60, "mortier": 75, "dragonnerie": 120,
  } as Record<string, number>,
  /** Part du coût de construction payée pour réparer une ruine. */
  repairShare: 0.4,
};

export type DefenseId = "canon" | "tour-archers" | "mortier";

/** Réglages d'une arme de défense (valeurs de départ, à équilibrer). Un navire de raid a DEFENSE.raiderHp points. */
export interface WeaponSpec {
  /** Portée (m), temps entre deux tirs (s), vitesse du projectile (m/s), gravité (m/s²), imprécision. */
  range: number;
  reload: number;
  speed: number;
  gravity: number;
  spread: number;
  /** Dégâts par touche, et rayon des dégâts de zone (m, 0 = une seule cible). */
  damage: number;
  splash: number;
  /** Vitesse de rotation (rad/s), limites de hausse et hausse au repos (rad). */
  turnSpeed: number;
  minPitch: number;
  maxPitch: number;
  restPitch: number;
  /** Tir en cloche : durée de vol = base + perMeter × distance (s), au lieu d'un tir tendu. */
  lob?: { base: number; perMeter: number };
  projectile: "boulet" | "carreau" | "obus";
  /** Servants préférés, dans l'ordre (le premier type libre monte au poste). */
  crew: TroopId[];
  /** Où se tient le servant : distance derrière l'axe de la tourelle (m). */
  crewOffset: number;
}

export const WEAPONS: Record<DefenseId, WeaponSpec> = {
  "canon": {
    range: DEFENSE.range, reload: DEFENSE.reload, speed: DEFENSE.ballSpeed, gravity: DEFENSE.gravity, spread: DEFENSE.spread,
    damage: 1, splash: 0, turnSpeed: DEFENSE.turnSpeed, minPitch: DEFENSE.minPitch, maxPitch: DEFENSE.maxPitch, restPitch: 0,
    projectile: "boulet", crew: ["ciel", "terre"], crewOffset: 1.55,
  },
  // Tir rapide et tendu, petits dégâts, tourne vite : un soldat de terre y monte en priorité.
  "tour-archers": {
    range: 125, reload: 0.85, speed: 95, gravity: 9, spread: 0.012,
    damage: 0.3, splash: 0, turnSpeed: 3.2, minPitch: -0.7, maxPitch: 0.9, restPitch: 0,
    projectile: "carreau", crew: ["terre", "ciel"], crewOffset: 1.5,
  },
  // Tir en cloche, lent, gros dégâts dans un rayon de 16 m (peut toucher deux navires d'un coup).
  "mortier": {
    range: 230, reload: 5.5, speed: 0, gravity: 22, spread: 0.02,
    damage: 2, splash: 16, turnSpeed: 0.9, minPitch: 0.45, maxPitch: 1.45, restPitch: 0.9,
    lob: { base: 2.0, perMeter: 0.012 }, projectile: "obus", crew: ["ciel", "terre"], crewOffset: 2.3,
  },
};

export const isDefense = (id: string): id is DefenseId => id in WEAPONS;

type Cost = Partial<Record<"cristaux" | "bois" | "pierre", number>>;

/** Un niveau du canon de défense : modèle, aspect et réglages de tir. */
export interface CannonLevel {
  level: number;
  /** Modèle (art/exports/) : niveaux 1-4 canon Sylvaris, 5-9 tourelle double, 10 artillerie navale. */
  file: string;
  /** Échelle du modèle (grossit un peu à chaque niveau d'un même modèle). */
  scale: number;
  /** Teinte multipliée sur la peinture / le blindage (#ffffff = d'origine) ; `glow` éclaircit cette peinture
   *  (×1+0,6·glow) et fait briller les cristaux (0 = d'origine). */
  tint: string;
  glow: number;
  /** Dégâts d'une salve (partagés entre les fûts), portée (m), temps entre deux salves (s). */
  damage: number;
  range: number;
  reload: number;
  /** Points de vie face aux raids. */
  hp: number;
  /** Où se tient le servant derrière l'axe de la tourelle (m). */
  crewOffset: number;
  /** Prix et durée de l'amélioration VERS ce niveau (le niveau 1 est le prix de construction). */
  cost: Cost;
  seconds: number;
  /** Nom affiché dans le panneau. */
  name: string;
}

const L = (level: number, file: string, name: string, scale: number, tint: string, glow: number,
  damage: number, range: number, reload: number, hp: number, crewOffset: number, cost: Cost, seconds: number): CannonLevel =>
  ({ level, file, name, scale, tint, glow, damage, range, reload, hp, crewOffset, cost, seconds });

/** Niveaux 1 à 10 du canon (valeurs de départ, à équilibrer). Un navire de raid a 5 points de vie (normal). */
export const CANNON_LEVELS: CannonLevel[] = [
  L(1, "defenses/canon.glb", "Canon de bronze", 1.0, "#ffffff", 0, 1.0, 150, 2.6, 70, 1.55, {}, 0),
  L(2, "defenses/canon.glb", "Canon de bronze renforcé", 1.03, "#fff0d0", 0.2, 1.15, 155, 2.5, 80, 1.6, { bois: 200, pierre: 300, cristaux: 60 }, 10),
  L(3, "defenses/canon.glb", "Canon de bronze cerclé", 1.06, "#ffe2a0", 0.4, 1.3, 160, 2.4, 92, 1.65, { bois: 260, pierre: 380, cristaux: 80 }, 15),
  L(4, "defenses/canon.glb", "Canon de bronze royal", 1.09, "#ffd070", 0.6, 1.5, 165, 2.3, 105, 1.7, { bois: 330, pierre: 470, cristaux: 110 }, 20),
  L(5, "defenses/canon-tourelle.glb", "Tourelle double", 1.0, "#ffffff", 0, 1.8, 175, 2.1, 125, 3.0, { bois: 450, pierre: 600, cristaux: 150 }, 30),
  L(6, "defenses/canon-tourelle.glb", "Tourelle double renforcée", 1.03, "#bff0d8", 0.3, 2.0, 180, 2.0, 140, 3.05, { bois: 520, pierre: 700, cristaux: 180 }, 35),
  L(7, "defenses/canon-tourelle.glb", "Tourelle double d'émeraude", 1.06, "#8ff0c0", 0.5, 2.25, 185, 1.9, 155, 3.1, { bois: 600, pierre: 800, cristaux: 220 }, 40),
  L(8, "defenses/canon-tourelle.glb", "Tourelle double turquoise", 1.09, "#86eef0", 0.7, 2.5, 190, 1.8, 170, 3.2, { bois: 700, pierre: 920, cristaux: 260 }, 50),
  L(9, "defenses/canon-tourelle.glb", "Tourelle double d'ivoire et d'or", 1.12, "#ffe08a", 0.9, 2.8, 195, 1.7, 190, 3.3, { bois: 800, pierre: 1050, cristaux: 300 }, 60),
  L(10, "defenses/canon-artillerie.glb", "Artillerie navale", 1.0, "#ffffff", 0, 3.5, 210, 1.5, 230, 2.4, { bois: 1000, pierre: 1300, cristaux: 400 }, 90),
];
export const CANNON_MAX_LEVEL = CANNON_LEVELS.length;
export const cannonLevel = (level: number) => CANNON_LEVELS[Math.min(CANNON_MAX_LEVEL, Math.max(1, Math.round(level))) - 1];

/** Réglages de tir du canon à un niveau donné (le reste vient de WEAPONS.canon). */
export function cannonSpec(level: number): WeaponSpec {
  const l = cannonLevel(level);
  return { ...WEAPONS.canon, damage: l.damage, range: l.range, reload: l.reload, crewOffset: l.crewOffset };
}

/** Essai : ?canon=7 dans l'adresse affiche tous les canons directement à ce niveau (sans payer). */
export function cannonLevelFromUrl(): number | undefined {
  const n = Number(new URLSearchParams(window.location.search).get("canon"));
  return Number.isInteger(n) && n >= 1 && n <= CANNON_MAX_LEVEL ? n : undefined;
}

export const VILLAGER_FILE = "personnages/villageois-base-jeu.glb";
/** Villageois présents au départ, puis ajoutés à chaque maison terminée (jusqu'au maximum). */
export const VILLAGERS = { start: 4, perHouse: 3, max: 40 };
/**
 * Île chargée par défaut, chemin relatif à art/exports/. Pour en essayer une autre sans toucher
 * au code : ajouter ?ile=chemin/vers/ile.glb à l'adresse (ex. /?ile=ile-a-travail/ile-a-texturee.glb).
 */
export const ISLAND_FILE = "ile-a-travail/ile-a-v2.glb";

export function islandFileFromUrl(): string {
  const asked = new URLSearchParams(window.location.search).get("ile");
  return asked && /^[\w\-/]+\.glb$/.test(asked) && !asked.includes("..") ? asked : ISLAND_FILE;
}
/**
 * Bateaux qui s'amarrent à chaque quai du port (nœuds DOCK_xx du modèle), à tour de rôle dans
 * l'ordre de la liste : le premier de la liste arrive en premier. Les fichiers absents sont
 * ignorés ; un quai sans bateau disponible reçoit n'importe quel bateau livré, ou le provisoire.
 */
export const SHIPS_BY_DOCK: Record<string, string[]> = {
  DOCK_01: ["port/bateau-pirate.glb", "port/bateau-galion.glb", "port/bateau-pirate-sombre.glb"],
  DOCK_02: ["port/bateau-caravelle.glb"],
  DOCK_03: ["port/bateau-planeur.glb"],
};

export const ASSET_ROOT = "/proto-assets/";

export function modelUrl(file: string) {
  if (file === ISLAND_FILE) return "/assets/islands/ile-a-v2.glb";
  if (/^batiments\/(maison|mine-de-cristal)(-chantier)?\.glb$/.test(file)) {
    return "/assets/buildings/" + file.slice("batiments/".length);
  }
  return ASSET_ROOT + file;
}
/** Durée de l'échafaudage avant d'afficher le bâtiment terminé (secondes). */
/** Taille d'une case de la grille de construction (m) et marge de bord, en cases. */
export const GRID_CELL = 3;
export const GRID_BORDER = 1;

export const BUILD_SECONDS = 3;
