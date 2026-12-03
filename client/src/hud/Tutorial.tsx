// Tutoriel de départ, narré par Maëlis : arrivée cinématique (fondu, titre, musique douce), caméra
// guidée, boutons mis en avant ; le joueur pose lui-même ses premiers bâtiments puis en améliore un.
// Joué une seule fois ; l'étape en cours est gardée dans la sauvegarde de partie (proto/progression.ts).
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { partie, tutoEvents } from "../proto/progression";
import { voiesPause } from "../proto/voies";
import "./tutorial.css";

export interface TutoCamera {
  cameraTo: (goal: { x?: number; z?: number; radius?: number; snap?: boolean }) => void;
  cinematic: (on: boolean) => void;
  survivorsArrive: () => void;
  tutorialRaid: () => void;
  setAutoRaids: (on: boolean) => void;
  select: (id: string | undefined) => void;
}
type Gift = Partial<Record<"bois" | "pierre" | "cristaux", number>>;

interface Step {
  /** Réplique de Maëlis. */
  say: string;
  /** Bâtiment que le joueur doit construire à cette étape. */
  build?: string;
  label?: string;
  /** Réplique quand le bâtiment est fini. */
  done?: string;
  /** Étape : récolter une bulle. */
  collect?: boolean;
  /** Étape : améliorer ce bâtiment (clic dessus, puis Améliorer). */
  upgrade?: string;
  /** Plan large qui tourne lentement autour de l'île. */
  cinematic?: boolean;
  /** Ressources remises en passant cette réplique. */
  gift?: Gift;
  /** Étape scriptée : le dirigeable des survivants arrive, ou un petit raid. */
  event?: "survivors" | "raid";
  /** Réplique si le raid du tutoriel est perdu. */
  lost?: string;
  /** Petit titre de chapitre affiché au début de l'étape. */
  chapter?: string;
}

const STEPS: Step[] = [
  { cinematic: true, chapter: "Prologue · L'île sans nom",
    say: "Doucement… pose le pied ici. Le rocher est solide, même s'il dérive. Bienvenue, Gardien. Je suis Maëlis, la Dernière Chanteuse de Sylvaris." },
  { cinematic: true,
    say: "Il y a trois hivers, la Guerre des Sept Nuits a brisé le ciel d'AEDROMA. Les hommes et les créatures vivaient ensemble ; la Secte X a semé la peur entre eux, et les îles sont tombées une à une." },
  { cinematic: true,
    say: "Les mages de la Secte ont brûlé nos bibliothèques. Leurs pirates pillent encore les routes des nuages, et leurs espions écoutent même le vent. Méfie-toi des voiles noires." },
  { cinematic: true,
    say: "Cette île, elle, a survécu. Regarde ses cristaux : ils chantent encore. Là où ils chantent, la vie peut revenir." },
  { cinematic: true, gift: { pierre: 400 },
    say: "Les derniers survivants de notre flotte attendent ton signal. Prends ces 400 Pièces, c'est tout ce que Sylvaris a pu sauver. Ensemble, nous allons réveiller ce rocher." },
  { cinematic: true, event: "survivors",
    say: "Regarde, là-bas, entre les nuages : le dirigeable de la flotte ! Il a tenu jusqu'ici. Les survivants vont descendre par les échelles de corde.",
    done: "Ils posent enfin le pied sur la terre ferme. Certains pleurent, d'autres rient. Tous comptent sur toi, Gardien." },
  { build: "hotel-de-ville", label: "Hôtel de ville", chapter: "Chapitre I · Un cœur pour l'île",
    say: "Tout commence par un cœur. Construis l'Hôtel de ville : c'est là que se prendront les décisions, et c'est lui qui décidera jusqu'où ton île pourra grandir.",
    done: "Écoute… l'île respire déjà. Ses réserves s'agrandissent, et les cristaux chantent un peu plus fort." },
  { build: "extracteur", label: "Extracteur d'élixir",
    say: "L'élixir est la sève des bâtisseurs. Avant la guerre, chaque île en puisait dans ses racines. Un Extracteur va réveiller la source.",
    done: "La pompe s'est mise en marche. L'élixir monte doucement dans la cuve, rose comme l'aube." },
  { collect: true,
    say: "Quand la cuve se remplit, une bulle apparaît au-dessus de l'Extracteur. Clique-la pour récolter ton élixir. Sans élixir, aucun chantier ne tient." },
  { build: "maison", label: "Maison", chapter: "Chapitre II · Les survivants",
    say: "Les survivants ont dormi trois nuits dans les cales. Bâtis-leur une Maison : trois villageois viendront s'y installer et travailler pour l'île.",
    done: "Les voilà ! Ils ont posé leurs sacs, et l'un d'eux chante déjà. Cela faisait longtemps." },
  { build: "mine-de-cristal", label: "Mine de cristal", gift: { bois: 600, pierre: 400 },
    say: "Les survivants ont ouvert leurs coffres pour toi : 600 élixir et 400 Pièces. Les cristaux kyber dorment sous la roche. Creuse une Mine : ils alimentent les défenses et les grands ouvrages.",
    done: "Entends-tu les pioches ? Les mineurs remonteront le kyber dans leurs traîneaux." },
  { build: "ferme", label: "Ferme",
    say: "Un village qui a faim ne tient pas longtemps. Une Ferme nourrira les tiens. Autrefois, les dragons gardaient les champs de Sylvaris… peut-être reviendront-ils un jour.",
    done: "Les premiers sillons sont tracés. L'île commence à ressembler à un foyer." },
  { build: "canon", label: "Canon de défense", chapter: "Chapitre III · Les voiles noires",
    say: "Je les ai vues ce matin : deux voiles noires, loin dans les nuages. Les pillards de la Secte X sentent toujours une île qui se réveille. Un Canon tirera seul sur leurs navires.",
    done: "Bien. Ton île n'est plus une proie facile." },
  { event: "raid",
    say: "Trop tard pour se cacher : une voile noire fonce vers nous ! C'est un éclaireur de la Secte X. Ton canon tire seul : regarde-le faire, et garde ton calme.",
    done: "Le navire sombre dans les nuages ! Ce n'était qu'un éclaireur. La Secte X reviendra, plus nombreuse : il faudra d'autres défenses.",
    lost: "L'éclaireur s'éloigne… Il a abîmé quelques murs, mais nous sommes vivants. Les ruines se réparent avec des ressources." },
  { upgrade: "hotel-de-ville", label: "Hôtel de ville", gift: { bois: 400, pierre: 400, cristaux: 250 },
    say: "Voici le dernier trésor de Sylvaris. Utilise-le pour améliorer l'Hôtel de ville : tes réserves grandiront, et tes autres bâtiments pourront monter de niveau à leur tour.",
    done: "Niveau 2 ! Chaque niveau de l'Hôtel de ville permet d'améliorer d'un cran tout le reste de l'île." },
  { cinematic: true, chapter: "Épilogue · Le chant reprend",
    say: "Ton île est éveillée, Gardien. Gagne de l'expérience pour débloquer la suite : la caserne, la tour d'archers et le port au niveau 3, le mortier au niveau 4, puis la dragonnerie." },
  { cinematic: true,
    say: "Un jour, deux voix viendront te demander ton serment : celle du Sceau, et la mienne. Ce choix t'appartiendra. D'ici là, que le vent te porte." },
];

type Phase = "waiting" | "talk" | "shop" | "card" | "place" | "building" | "done" | "collect" | "find" | "panel" | "upgrading";

export function Tutorial(p: {
  selectedId?: string;
  camera?: TutoCamera;
  onGift: (gift: Gift) => void;
  /** Bâtiment autorisé dans la Boutique pendant l'étape (undefined : aucun). */
  onFocus: (buildingId: string | undefined) => void;
  onFinish: () => void;
}) {
  // Reprise après un rechargement : l'étape gardée dans la sauvegarde de partie.
  const [index, setIndex] = useState(() => Math.min(partie.state.tutoStep ?? 0, STEPS.length - 1));
  const [phase, setPhase] = useState<Phase>("talk");
  const [target, setTarget] = useState<DOMRect>();
  const [shopOpen, setShopOpen] = useState(false);
  const [voice, setVoice] = useState(() => "speechSynthesis" in window);
  const [music, setMusic] = useState(true);
  const [shown, setShown] = useState(0);
  const [intro, setIntro] = useState(index === 0);
  const [chapter, setChapter] = useState<string>();
  const [lost, setLost] = useState(false);
  const step = STEPS[index];
  const started = useRef(false);
  /** Haut des bâtiments finis (pour y ramener la caméra). */
  const tops = useRef<Record<string, { x: number; z: number }>>({});
  const live = useRef({ step, phase, index, selectedId: p.selectedId });
  live.current = { step, phase, index, selectedId: p.selectedId };
  const song = useRef<Music | undefined>(undefined);

  // Pas de raid surprise pendant le tutoriel : seulement l'éclaireur scripté.
  useEffect(() => {
    p.camera?.setAutoRaids(false);
    voiesPause.on = true; // pas d'événement de Voie par-dessus les répliques de Maëlis
    return () => { p.camera?.setAutoRaids(true); voiesPause.on = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Arrivée : fondu au noir, titre, caméra qui descend du ciel.
  useEffect(() => {
    if (!intro) return;
    p.camera?.cameraTo({ radius: 260, snap: true });
    p.camera?.cameraTo({ radius: 175 });
    const id = window.setTimeout(() => setIntro(false), 4200);
    return () => window.clearTimeout(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Début d'étape : caméra, bâtiment autorisé, titre de chapitre.
  useEffect(() => {
    started.current = false;
    partie.setTutoStep(index);
    // Cadeau remis dès le début de l'étape (une seule fois, même après un rechargement).
    if (step.gift && !partie.giftGiven(index)) { partie.markGift(index); p.onGift(step.gift); }
    setPhase(step.build ? "shop" : step.collect ? "collect" : step.upgrade ? "find" : step.event ? "waiting" : "talk");
    setLost(false);
    if (step.event === "survivors") p.camera?.survivorsArrive();
    if (step.event === "raid") { p.camera?.cameraTo({ radius: 165 }); window.setTimeout(() => p.camera?.tutorialRaid(), 2500); }
    p.onFocus(step.build);
    p.camera?.cinematic(!!step.cinematic);
    if (step.cinematic && index > 0) p.camera?.cameraTo({ radius: 175 });
    else if (!step.cinematic && STEPS[index - 1]?.cinematic) p.camera?.cameraTo({ radius: 120 });
    if (step.upgrade) {
      const t = tops.current[step.upgrade];
      p.camera?.cameraTo(t ? { ...t, radius: 75 } : { radius: 110 });
    }
    if (step.chapter && index > 0) {
      setChapter(step.chapter);
      const id = window.setTimeout(() => setChapter(undefined), 3200);
      return () => window.clearTimeout(id);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  // Événements de la scène : chantier lancé, fini, récolte, amélioration.
  useEffect(() => tutoEvents.on(e => {
    const { step: s, phase: ph } = live.current;
    if (e.kind === "finished") tops.current[e.typeId] = { x: e.top.x, z: e.top.z };
    // Bâtiment à améliorer rechargé après le début de l'étape : la caméra va le montrer.
    if (e.kind === "finished" && e.typeId === s.upgrade && ph === "find") p.camera?.cameraTo({ x: e.top.x, z: e.top.z, radius: 75 });
    if (e.kind === "started" && e.typeId === s.build) {
      started.current = true; setPhase("building"); song.current?.chime();
      p.camera?.select(undefined); // un seul exemplaire pendant le tuto : on quitte le mode pose
    }
    if (e.kind === "finished" && e.typeId === s.build && started.current && ph !== "done") {
      setPhase("done");
      partie.setTutoStep(live.current.index + 1); // bâtiment fait : un rechargement reprend à l'étape suivante
      p.onFocus(undefined);
      p.camera?.cameraTo({ x: e.top.x, z: e.top.z, radius: 70 });
      song.current?.fanfare();
    }
    if (e.kind === "collect" && s.collect) { song.current?.chime(); next(); }
    if ((e.kind === "survivors" && s.event === "survivors") || (e.kind === "raid" && s.event === "raid")) {
      if (e.kind === "raid" && !e.victory) setLost(true);
      setPhase("done");
      partie.setTutoStep(live.current.index + 1);
      song.current?.fanfare();
    }
    if (e.kind === "level" && e.typeId === s.upgrade && ph !== "done") {
      setPhase("done");
      partie.setTutoStep(live.current.index + 1);
      song.current?.fanfare();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);

  // Suit l'élément à mettre en avant (bouton Boutique, carte, bulle, bouton Améliorer) à chaque image.
  useEffect(() => {
    let raf = 0, last = "";
    const loop = () => {
      const { step: s, phase: ph, selectedId } = live.current;
      const open = !!document.querySelector(".ah-shop-panel");
      let selector: string | undefined;
      if (s.build && ph !== "building" && ph !== "done") {
        const nextPhase: Phase = selectedId === s.build ? "place" : open ? "card" : "shop";
        if (nextPhase !== ph) setPhase(nextPhase);
        selector = nextPhase === "shop" ? ".ah-shop" : nextPhase === "card" ? `.ah-card-${s.build}` : undefined;
      } else if (s.collect) selector = ".ah-bubble";
      else if (s.upgrade && ph !== "done") {
        const panel = document.querySelector(".ah-defense");
        const working = !!panel?.querySelector(".ah-defense-work");
        const nextPhase: Phase = working ? "upgrading" : panel ? "panel" : "find";
        if (nextPhase !== ph) setPhase(nextPhase);
        selector = nextPhase === "panel" ? ".ah-defense-upgrade" : undefined;
      }
      const el = selector ? document.querySelector(selector) : null;
      const r = el?.getBoundingClientRect();
      const sig = r ? `${r.x | 0},${r.y | 0},${r.width | 0},${r.height | 0}` : "";
      if (sig !== last) { last = sig; setTarget(r && r.width ? r : undefined); }
      setShopOpen(open || !!document.querySelector(".ah-defense"));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Au changement d'étape, la phase « done » de l'étape précédente peut durer une image : on retombe sur la réplique.
  const text = (phase === "done" && (lost && step.lost ? step.lost : step.done)) || step.say;
  const hint = phase === "shop" ? "Ouvre la Boutique."
    : phase === "card" ? `Choisis « ${step.label} ».`
    : phase === "place" ? "Clique une case libre de la grille pour le poser (R : tourner)."
    : phase === "building" ? "Les bâtisseurs sont au travail…"
    : phase === "collect" && !target ? "La bulle apparaît dans quelques secondes…"
    : phase === "find" ? `Clique sur ton ${step.label} (au pied du bâtiment).`
    : phase === "panel" ? "Appuie sur « Améliorer »."
    : phase === "upgrading" ? "L'échafaudage est monté : patiente quelques secondes…"
    : phase === "waiting" && step.event === "survivors" ? "Le dirigeable approche…"
    : phase === "waiting" && step.event === "raid" ? "Le canon vise le navire…" : undefined;

  // Texte qui s'écrit, et voix de Maëlis (synthèse vocale du navigateur, en français).
  useEffect(() => {
    if (intro) return;
    setShown(0);
    const id = window.setInterval(() => setShown(n => (n >= text.length ? n : n + 2)), 22);
    if (voice) speak(text);
    return () => window.clearInterval(id);
  }, [text, voice, intro]);
  useEffect(() => () => { window.speechSynthesis?.cancel(); song.current?.stop(); }, []);

  /** La musique ne peut démarrer qu'après un clic (règle des navigateurs). */
  function startMusic() {
    if (music && !song.current) song.current = createMusic();
  }
  function next() {
    startMusic();
    const { index: i } = live.current;
    if (i + 1 >= STEPS.length) finish();
    else { live.current.index = i + 1; setIndex(i + 1); }
  }
  function finish() {
    window.speechSynthesis?.cancel();
    song.current?.stop();
    partie.setTutoStep(undefined);
    p.camera?.setAutoRaids(true);
    voiesPause.on = false;
    p.camera?.cinematic(false);
    p.camera?.cameraTo({ radius: 130 });
    p.onFocus(undefined);
    p.onFinish();
  }

  const typing = shown < text.length;
  const canContinue = phase === "talk" || phase === "done";
  return (
    <div className={`at-root${step.cinematic ? " at-cinema" : ""}`} onPointerDown={startMusic}>
      {step.cinematic && <><div className="at-bar at-bar-top" /><div className="at-bar at-bar-bottom" /></>}
      <div className="at-vignette" />
      {intro && (
        <div className="at-intro" onClick={() => setIntro(false)}>
          <h1>AEDROMA</h1>
          <p>Royaume de Sylvaris · trois hivers après les Sept Nuits</p>
        </div>
      )}
      {chapter && <div className="at-chapter" key={chapter}>{chapter}</div>}
      {target && (
        <div className="at-spot" style={{ left: target.x - 8, top: target.y - 8, width: target.width + 16, height: target.height + 16 }}>
          <span className="at-arrow">▼</span>
        </div>
      )}
      {!intro && (
        <section className={`at-box${shopOpen || phase === "collect" ? " at-box-top" : ""}`} aria-live="polite" key={index}>
          <Portrait />
          <div className="at-body">
            <header>
              <b className="at-name">Maëlis</b> <small>la Dernière Chanteuse</small>
              <span className="at-step">{index + 1} / {STEPS.length}</span>
            </header>
            <p className="at-text" onClick={() => setShown(text.length)}>{text.slice(0, shown)}</p>
            {hint && !typing && <p className="at-hint">{hint}</p>}
            {step.gift && phase === "talk" && !typing && (
              <p className="at-gift">Cadeau : {Object.entries(step.gift).map(([r, n]) => `${n} ${GIFT_LABEL[r]}`).join(", ")}</p>
            )}
            <footer>
              <button className="at-link" onClick={() => { setVoice(v => !v); window.speechSynthesis?.cancel(); }}>
                {voice ? "Couper la voix" : "Voix"}
              </button>
              <button className="at-link" onClick={() => {
                if (song.current) { song.current.stop(); song.current = undefined; setMusic(false); }
                else { setMusic(true); song.current = createMusic(); }
              }}>{music ? "Couper la musique" : "Musique"}</button>
              <button className="at-link" onClick={finish}>Passer le tutoriel</button>
              {canContinue && (
                <button className="at-next" onClick={() => (typing ? setShown(text.length) : next())}>
                  {index === STEPS.length - 1 && !typing ? "À toi de jouer !" : "Continuer"}
                </button>
              )}
            </footer>
          </div>
        </section>
      )}
    </div>
  );
}

/** Filet de sécurité : une erreur du tutoriel le ferme au lieu de vider tout l'écran du jeu. */
export class TutorialGuard extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { console.error("Tutoriel interrompu :", error); this.props.onError(); }
  render() { return this.state.failed ? null : this.props.children; }
}

const GIFT_LABEL: Record<string, string> = { bois: "élixir", pierre: "Pièces", cristaux: "cristaux kyber" };

function speak(text: string) {
  const synth = window.speechSynthesis;
  if (!synth) return;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const voices = synth.getVoices().filter(v => v.lang.toLowerCase().startsWith("fr"));
  u.voice = voices.find(v => /amélie|amelie|hortense|julie|denise|audrey|aurélie|marie|female|femme/i.test(v.name)) ?? voices[0] ?? null;
  u.lang = "fr-FR";
  u.rate = 0.95;
  u.pitch = 1.15;
  synth.speak(u);
}

interface Music { stop: () => void; chime: () => void; fanfare: () => void }

/** Musique d'ambiance douce composée dans le code (accords tenus + arpège de harpe), aucune piste copiée. */
function createMusic(): Music | undefined {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return undefined;
  const ctx = new Ctx();
  const master = ctx.createGain();
  master.gain.value = 0;
  master.gain.linearRampToValueAtTime(0.11, ctx.currentTime + 3);
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 1800;
  filter.connect(master);
  master.connect(ctx.destination);
  // Écho léger, comme dans une grande salle.
  const delay = ctx.createDelay();
  delay.delayTime.value = 0.38;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.32;
  delay.connect(feedback).connect(delay);
  delay.connect(filter);

  const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
  // Ré mineur, Si bémol, Fa, Do : quatre mesures lentes.
  const chords = [[50, 57, 62, 65], [46, 53, 58, 62], [41, 53, 57, 60], [48, 55, 60, 64]];
  const note = (midi: number, at: number, len: number, vol: number, type: OscillatorType) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = hz(midi);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol, at + Math.min(0.9, len * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(g);
    g.connect(filter);
    g.connect(delay);
    o.start(at);
    o.stop(at + len + 0.1);
  };
  const bar = 4.8;
  let n = 0, nextAt = ctx.currentTime + 0.1;
  const schedule = () => {
    while (nextAt < ctx.currentTime + 2 * bar) {
      const c = chords[n % chords.length];
      c.forEach(m => note(m, nextAt, bar * 1.1, 0.05, "sine"));
      for (let i = 0; i < 8; i++) note(c[(i * 3 + n) % 4] + 12, nextAt + i * bar / 8, 1.6, 0.035, "triangle");
      n++;
      nextAt += bar;
    }
  };
  schedule();
  const id = window.setInterval(schedule, 1000);
  let stopped = false;
  return {
    stop() {
      if (stopped) return; // fin du tuto puis fermeture du composant : un seul arrêt
      stopped = true;
      window.clearInterval(id);
      master.gain.linearRampToValueAtTime(0, ctx.currentTime + 1.2);
      window.setTimeout(() => { if (ctx.state !== "closed") ctx.close().catch(() => {}); }, 1500);
    },
    chime() { [74, 81].forEach((m, i) => note(m, ctx.currentTime + i * 0.12, 1.4, 0.06, "sine")); },
    fanfare() { [62, 66, 69, 74].forEach((m, i) => note(m + 12, ctx.currentTime + i * 0.14, 1.8, 0.06, "triangle")); },
  };
}

/** Portrait de Maëlis (dessin original : chanteuse encapuchonnée aux couleurs de Sylvaris). */
function Portrait() {
  return (
    <svg className="at-portrait" viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <radialGradient id="at-bg" cx="50%" cy="40%" r="60%">
          <stop offset="0" stopColor="#3fd0b4" /><stop offset="1" stopColor="#0c4a44" />
        </radialGradient>
      </defs>
      <circle cx="50" cy="50" r="47" fill="url(#at-bg)" stroke="#e6c46a" strokeWidth="5" />
      <path d="M22 92 C20 55 30 22 50 18 C70 22 80 55 78 92 Z" fill="#1f7a55" />
      <ellipse cx="50" cy="52" rx="15" ry="18" fill="#f3dcc4" />
      <path d="M35 50 C35 34 65 34 65 50 C60 42 40 42 35 50 Z" fill="#f4ecd6" />
      <path d="M35 50 C33 66 36 78 40 86 L44 60 Z M65 50 C67 66 64 78 60 86 L56 60 Z" fill="#f4ecd6" />
      <path d="M42 53 q3 -2 6 0 M52 53 q3 -2 6 0" stroke="#3a2a3a" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      <ellipse cx="50" cy="62" rx="2.6" ry="2" fill="#b0506a" />
      <path d="M38 41 Q50 35 62 41" stroke="#e6c46a" strokeWidth="2.4" fill="none" />
      <circle cx="50" cy="37.5" r="2.6" fill="#a06ad8" stroke="#e6c46a" strokeWidth="1" />
      <path d="M78 26 v12 M78 26 l7 -2 v10" stroke="#f4ecd6" strokeWidth="2" fill="none" />
      <circle cx="76" cy="38" r="2.6" fill="#f4ecd6" /><circle cx="83" cy="34" r="2.6" fill="#f4ecd6" />
    </svg>
  );
}
