import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useInfos } from "../api";
import type { Flux } from "../direct/flux";
import { useDirect, useVersion } from "../direct/useDirect";
import { adresse, type VuePage } from "../page";
import type { Infos } from "../types";
import "./accueil.css";
import { CarteSimple } from "./CarteSimple";
import { conseiller, type Groupe, GROUPES } from "./conseils";
import { type Couche, COUCHES, expliquer } from "./couches";
import { Icone, Visage } from "./Dessins";
import { type Lieu, meilleuresHeures, metres, MOT_AIR, niveau, type Niveau, pourPassagers, quartierProche, type Quartier, quartiers, repereProche, zones } from "./regles";
import { comprendre, type Demande, QUESTIONS, THEMES, repondre, type Reponse, type Sujet } from "./reponses";
import { useVoix } from "./voix";

type Voix = ReturnType<typeof useVoix>;
type NomIcone = Parameters<typeof Icone>[0]["nom"];
const DEMO = "Projet d’étudiants : ces chiffres sont des exemples, pas de vraies mesures.";
const APPELS = [["SAMU", "190"], ["Protection civile", "198"], ["Police", "197"]] as const;

/** Quartier choisi : dans l'adresse pour le partager, dans le téléphone pour la prochaine fois. */
function useQuartier() {
  const [nom, setNom] = useState(() => new URLSearchParams(location.search).get("zone") ?? localStorage.getItem("quartier"));
  const choisir = (q: string | null) => {
    if (q) localStorage.setItem("quartier", q);
    else localStorage.removeItem("quartier");
    history.replaceState(null, "", adresse("accueil", q ? { zone: q } : {}));
    setNom(q);
  };
  return [nom, choisir] as const;
}
/** Une donnée de santé : gardée dans le téléphone, jamais envoyée ni mise dans l'adresse. */
function useGroupe() {
  const [groupe, setGroupe] = useState<Groupe>(() => {
    const garde = localStorage.getItem("pour-qui");
    return garde && garde in GROUPES ? (garde as Groupe) : "tous";
  });
  const choisir = (g: Groupe) => {
    if (g === "tous") localStorage.removeItem("pour-qui");
    else localStorage.setItem("pour-qui", g);
    setGroupe(g);
  };
  return [groupe, choisir] as const;
}

export function Accueil({ ouvrir }: { ouvrir: (vue: VuePage) => void }) {
  const { donnees: d, erreur, enCours, actualiser, relire } = useInfos();
  const voix = useVoix();
  useEffect(() => void (document.title = "Mon quartier, Neo-Sousse"), []);
  return (
    <div className="accueil">
      <header><strong>Neo-Sousse</strong></header>
      <aside className="demo" aria-label="À savoir">{DEMO}</aside>
      <main>
        {erreur ? (
          <section className="reponse nx" role="alert">
            <h1>Nous n’arrivons pas à lire les mesures</h1>
            <p className="ou">Ce n’est pas votre téléphone. Nous réessayons tout seuls.</p>
            <button className="gros" onClick={actualiser} disabled={enCours}>Réessayer</button>
          </section>
        ) : d ? (
          <Contenu d={d} voix={voix} relire={relire} />
        ) : (
          <section className="reponse nx" role="status"><h1>Un instant…</h1></section>
        )}
      </main>
      <footer>
        <h2>Pour les étudiants et les professeurs</h2>
        {([["tableau", "Tous les chiffres"], ["base", "La base de données expliquée"]] as const).map(([vue, nom]) => (
          <a
            key={vue}
            href={adresse(vue)}
            onClick={(e) => {
              if (e.ctrlKey || e.metaKey || e.shiftKey) return;
              e.preventDefault();
              ouvrir(vue);
            }}
          >
            {nom}
          </a>
        ))}
      </footer>
    </div>
  );
}

function Choix({ titre, liste, prendre }: { titre?: string; liste: Quartier[]; prendre: (nom: string) => void }) {
  return (
    <>
      {titre && <h2 className="groupe">{titre}</h2>}
      <ul className="choix">
        {liste.map((x) => (
          <li key={x.nom}>
            <button className="gros" onClick={() => prendre(x.nom)}><Visage niveau={x.pm25 == null ? null : niveau(x.pm25)} />{x.nom}</button>
          </li>
        ))}
      </ul>
    </>
  );
}

function Ecouter({ voix, phrases }: { voix: Voix; phrases: string[] }) {
  if (!voix) return null;
  return (
    <button className="ecouter" onClick={() => voix.dire(phrases.join(" "))}>
      <Icone nom={voix.parle ? "stop" : "son"} />{voix.parle ? "Arrêter" : "Écouter"}
    </button>
  );
}

function vuIlYA(minutes: number) {
  if (minutes < 1) return "à l’instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  return minutes < 1440 ? `il y a ${Math.floor(minutes / 60)} h` : "il y a plus d’un jour";
}
const km = (m: number) => `${(m / 1000).toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
function direBus(d: Infos, flux: Flux | null, moi: Lieu | null) {
  const maintenant = flux ? Date.now() : Date.parse(d.charge_le);
  return (d.pilotage?.vehicules.lignes ?? []).filter(pourPassagers).map((v) => {
    const ici = flux?.lieu(v.plaque) ?? v;
    const r = repereProche(ici);
    const m = moi ? metres(moi, ici) : 0;
    const minutes = Math.max(0, Math.floor((maintenant - Date.parse(ici.instant)) / 60_000));
    const nom = /bus/i.test(v.type) ? "Bus" : "Navette sans chauffeur";
    return { m, phrase: [nom, moi && `à ${km(m)} de vous`, r.m < 900 ? `près ${r.de}` : `à ${km(r.m)} ${r.de}`, vuIlYA(minutes)].filter(Boolean).join(", ") + "." };
  }).sort((a, b) => a.m - b.m).map((b) => b.phrase);
}

function Contenu({ d, voix, relire }: { d: Infos; voix: Voix; relire: () => void }) {
  const flux = useDirect(d.direct?.demarre_le, false, relire);
  useVersion(flux);
  const tous = useMemo(() => quartiers(d), [d]);
  const vehicules = useMemo(() => (d.pilotage?.vehicules.lignes ?? []).filter(pourPassagers), [d]);
  const [nom, choisir] = useQuartier();
  const [groupe, setGroupe] = useGroupe();
  const [moi, setMoi] = useState<Lieu | null>(null);
  const [message, setMessage] = useState("");
  const [cherche, setCherche] = useState(false);
  const [couche, setCouche] = useState<Couche>("air");
  const lointains = useMemo(() => (d.vie ? zones(d, tous) : tous), [d, tous]);
  const [zone, setZone] = useState<string | null>(null);
  const [touche, setTouche] = useState<string | null>(null);
  const montres = zone ? tous.filter((x) => x.zone === zone) : lointains;
  const haut = useRef<HTMLHeadingElement>(null);
  const carte = useRef<HTMLElement>(null);
  const q = tous.find((x) => x.nom === nom) ?? null;

  // De loin, on touche un arrondissement ; la carte s'en approche et montre ses quartiers.
  const memeNiveau = zone && touche !== zone ? tous : lointains;
  const vu = memeNiveau.find((x) => x.nom === touche) ?? null;
  const toucher = (x: string) => {
    setTouche(x);
    if (!zone && tous.some((s) => s.zone === x)) setZone(x);
  };
  const reculer = () => {
    setZone(null);
    setTouche(null);
  };
  const defiler = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";

  const prendre = (nouveau: string | null) => {
    setMessage("");
    choisir(nouveau);
    // La réponse est en haut de page : on y mène, à l'écran comme au lecteur d'écran.
    requestAnimationFrame(() => {
      haut.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: defiler });
    });
  };
  const montrer = (c: Couche) => {
    setCouche(c);
    carte.current?.scrollIntoView({ behavior: defiler });
  };
  // La position ne quitte pas le téléphone. Les navigateurs ne la donnent qu'à une page sûre (HTTPS ou poste local).
  const situable = window.isSecureContext && "geolocation" in navigator;
  const trouver = () => {
    setCherche(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setCherche(false);
        const ici = { longitude: coords.longitude, latitude: coords.latitude };
        const proche = quartierProche(ici, tous);
        if (!proche) return setMessage("Vous êtes trop loin de Sousse. Touchez un quartier dans la liste.");
        setMoi(ici);
        prendre(proche.nom);
      },
      () => {
        setCherche(false);
        setMessage("Votre téléphone n’a pas donné sa position. Touchez votre quartier dans la liste.");
      },
      { timeout: 12_000, maximumAge: 300_000 },
    );
  };

  const n = q?.pm25 == null ? null : niveau(q.pm25);
  const titre = n == null ? "Nous ne savons pas" : `L’air est ${MOT_AIR[n]}`;
  const suite = q && n != null ? conseiller(groupe, n, q.chaleur?.maximum) : [];
  const ou = q && (n == null ? `Aucun appareil n’a mesuré l’air de ce quartier depuis hier : ${q.nom}.`
    : `${q.nom}, depuis hier.${q.chaleur ? ` Il fait ${Math.round(q.chaleur.maintenant)} degrés.` : ""}`);
  const estime = q?.estime && n != null ? ["Aucun appareil n’a mesuré ce quartier. C’est une estimation, d’après les voisins."] : [];
  const contexte = { d, tous, groupe, mien: q, bus: direBus(d, flux, moi) };
  const couches = [...(Object.keys(COUCHES) as Exclude<Couche, "bus">[]).filter((c) => c === "air" || d.vie), ...(vehicules.length ? ["bus" as const] : [])];

  return (
    <>
      <div className="haut" id="haut">
        <div>
          <section className={`reponse n${q ? (n ?? "x") : "x"}`}>
            {q ? (
              <>
                <div className="tete">
                  <Visage niveau={n} />
                  <h1 ref={haut} tabIndex={-1}>{titre}</h1>
                </div>
                <p className="ou">{ou}</p>
                {[...suite, ...estime].map((s) => <p key={s} className="conseil">{s}</p>)}
                <div className="actions">
                  <Ecouter voix={voix} phrases={[`${titre}.`, ou!, ...suite, ...estime]} />
                  <button onClick={() => prendre(null)}>Changer de quartier</button>
                </div>
              </>
            ) : (
              <>
                <h1 ref={haut} tabIndex={-1}>Où habitez-vous ?</h1>
                <p className="ou">Touchez votre quartier.</p>
                {situable && <button className="gros situer" onClick={trouver} disabled={cherche}><Icone nom="ici" />{cherche ? "Recherche…" : "Trouver mon quartier"}</button>}
                <p role="status" className="conseil">{message}</p>
                {d.vie ? [...lointains].sort((a, b) => Number(/^Sousse/.test(b.nom)) - Number(/^Sousse/.test(a.nom))).map((z) => <Choix key={z.nom} titre={z.nom} liste={tous.filter((x) => x.zone === z.nom)} prendre={prendre} />) : <Choix liste={tous} prendre={prendre} />}
              </>
            )}
          </section>
          <section className="pour-qui" aria-labelledby="pour-qui">
            <h2 id="pour-qui">Pour qui ?</h2>
            <div>
              {(Object.keys(GROUPES) as Groupe[]).map((g) => (
                <button key={g} aria-pressed={g === groupe} onClick={() => setGroupe(g)}><Icone nom={g} />{GROUPES[g].nom}</button>
              ))}
            </div>
            <p>Les conseils changent selon votre choix. Il reste dans votre téléphone : personne d’autre ne le voit.</p>
          </section>
        </div>
        <section className="sur-la-carte" id="carte" ref={carte}>
          <h2>La carte du Grand Sousse</h2>
          <div className="couches" role="group" aria-label="Ce que montre la carte">
            {couches.map((c) => (
              <button key={c} aria-pressed={c === couche} onClick={() => setCouche(c)}>
                <Icone nom={c === "bus" ? "bus" : COUCHES[c].dessin} />{c === "bus" ? "Bus" : COUCHES[c].nom}
              </button>
            ))}
          </div>
          <p>{couche === "bus" ? "Voici où les bus et les navettes ont été vus." : COUCHES[couche].phrase}</p>
          <CarteSimple titre="Carte de Sousse" couche={couche} quartiers={couche === "bus" ? lointains : montres} choix={touche} choisir={toucher} reculer={zone ? reculer : undefined} vehicules={vehicules} flux={flux} moi={moi} />
          {couche !== "bus" && <Legende couche={couche} />}
          <div className="explique" aria-live="polite">
            {couche === "bus" ? contexte.bus.map((b, i) => <p key={i}>{b}</p>)
              : vu ? (
                <>
                  {expliquer(couche, vu, memeNiveau).map((p, i) => <p key={i} className={i ? undefined : "forte"}>{p}</p>)}
                  {zone && vu.nom === zone && <p>La carte montre maintenant ses quartiers. Touchez-en un.</p>}
                  <div className="suites">
                    <Ecouter voix={voix} phrases={expliquer(couche, vu, memeNiveau)} />
                    {vu !== q && tous.includes(vu) && <button onClick={() => prendre(vu.nom)}>C’est mon quartier</button>}
                  </div>
                </>
              ) : <p className="forte">Touchez un quartier sur la carte : nous vous expliquons sa couleur.</p>}
          </div>
        </section>
      </div>
      <nav className="raccourcis" aria-label="Raccourcis">
        <a href="#haut"><Icone nom="ici" />Quartier</a>
        <a href="#carte"><Icone nom="carte" />Carte</a>
        <a href="#question"><Icone nom="savoir" />Question</a>
      </nav>
      <Demander tous={tous} nom={nom} dire={(x) => repondre(x, contexte)} d={d} voix={voix} montrer={montrer} />
    </>
  );
}

function Legende({ couche }: { couche: Exclude<Couche, "bus"> }) {
  return (
    <ul className="legende" aria-label="Couleurs de la carte">
      {COUCHES[couche].mots.map((mot, i) => (
        <li key={mot}>{couche === "air" ? <Visage niveau={i as Niveau} /> : <b className={`valeur ${couche} r${i}`} />}{mot}</li>
      ))}
      <li>{couche === "air" ? <Visage niveau={null} /> : <b className="valeur rx" />}pas mesuré</li>
    </ul>
  );
}

interface PropsDemander { d: Infos; nom: string | null; tous: ReturnType<typeof quartiers>; dire: (q: Demande) => Reponse; voix: Voix; montrer: (c: Couche) => void }

function Demander({ d, tous, nom, dire, voix, montrer }: PropsDemander) {
  const [texte, setTexte] = useState("");
  const [posee, setPosee] = useState<{ texte: string; demande: Demande | null } | null>(null);
  const [ouverte, setOuverte] = useState<Sujet | null>(null);
  const boite = useRef<HTMLDivElement>(null);
  const poser = (e: FormEvent) => {
    e.preventDefault();
    if (!texte.trim()) return;
    (document.activeElement as HTMLElement | null)?.blur(); // referme le clavier du téléphone
    setPosee({ texte: texte.trim(), demande: comprendre(texte, tous, nom) });
    requestAnimationFrame(() => boite.current?.focus());
  };
  const ouvrir = (s: Sujet) => {
    setOuverte(s);
    requestAnimationFrame(() => document.getElementById(`q-${s}`)?.focus());
  };
  const rendre = (r: Reponse, sujet?: Sujet) => (
    <>
      {r.phrases.map((p, i) => <p key={i} className={i ? undefined : "forte"}>{p}</p>)}
      {r.heures && <Journee d={d} />}
      <div className="suites">
        <Ecouter voix={voix} phrases={r.phrases} />
        {sujet === "urgence" && APPELS.map(([qui, numero]) => <a key={numero} href={`tel:${numero}`}>{qui} : {numero}</a>)}
        {r.carte && <button onClick={() => montrer(r.carte!)}>Voir sur la carte</button>}
        {r.aussi && <button onClick={() => ouvrir(r.aussi!)}>{QUESTIONS.find(([s]) => s === r.aussi)![2]}</button>}
      </div>
    </>
  );
  const heure = new Date(d.charge_le).toLocaleTimeString("fr-FR", { timeZone: d.fuseau, hour: "2-digit", minute: "2-digit" });
  return (
    <>
      <section className="demander" id="question">
        <h2>Posez votre question</h2>
        <form onSubmit={poser} role="search">
          <input value={texte} onChange={(e) => setTexte(e.target.value)} aria-label="Votre question" placeholder="Où l’air est-il bon ?" maxLength={200} autoComplete="off" enterKeyHint="search" />
          <button aria-label="Répondre"><Icone nom="envoyer" /></button>
        </form>
        {posee && (
          <div className="dite" ref={boite} tabIndex={-1} role="status">
            <h3>« {posee.texte} »</h3>
            {posee.demande ? rendre(dire(posee.demande), posee.demande.sujet)
              : <p className="forte">Nous n’avons pas compris. Essayez un mot simple, comme « pollution », « bus » ou « poubelles », ou touchez une question ci-dessous.</p>}
          </div>
        )}
      </section>
      <section className="questions" aria-labelledby="questions">
        <h2 id="questions">Ou touchez une question</h2>
        {THEMES.map(([theme, questions]) => (
          <div key={theme} className="theme">
            <h3>{theme}</h3>
            {questions.map(([cle, dessin, question]) => (
          <div key={cle} className="question">
            <h4>
              <button id={`q-${cle}`} aria-expanded={ouverte === cle} aria-controls={`r-${cle}`} onClick={() => setOuverte(ouverte === cle ? null : cle)}>
                <Icone nom={dessin as NomIcone} />{question}<i aria-hidden="true" />
              </button>
            </h4>
            <div id={`r-${cle}`} hidden={ouverte !== cle}>{ouverte === cle && rendre(dire({ sujet: cle }), cle)}</div>
          </div>
            ))}
          </div>
        ))}
        <p className="maj">Mis à jour à {heure}.</p>
      </section>
    </>
  );
}

/** La journée de 7 h à 20 h : une barre par heure, avec les deux créneaux cités dans la phrase. */
function Journee({ d }: { d: Infos }) {
  const creneaux = meilleuresHeures(d.sources.profil.lignes);
  if (!creneaux) return null;
  const [bon, mauvais] = [creneaux.bon.debut, creneaux.mauvais.debut];
  const heures = d.sources.profil.lignes.filter((h) => h.heure >= 7 && h.heure < 20);
  const max = Math.max(...heures.map((h) => h.pm25_moyen));
  return (
    <div className="journee" aria-hidden="true">
      {heures.map((h) => (
        <span key={h.heure} className={h.heure >= bon && h.heure < bon + 3 ? "bon" : h.heure >= mauvais && h.heure < mauvais + 3 ? "mauvais" : undefined}>
          <i style={{ height: `${(100 * h.pm25_moyen) / max}%` }} />
          <b>{h.heure === bon || h.heure === mauvais ? `${h.heure} h` : ""}</b>
        </span>
      ))}
    </div>
  );
}
