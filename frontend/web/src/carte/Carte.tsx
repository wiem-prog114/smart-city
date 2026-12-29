import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { decimal, ilYA, numeroCapteur, pluriel, pm25 } from "../format";
import type { Estimation, Mesure, Vehicule, Zone } from "../types";
import { cadrer, ECHELLE_CAPTEURS, interpoler, limiter, projeter, type Point, type Vue } from "./projection";
import { dessinerChaleur, dessinerFond, dessinerGrains, dessinerRues, type Fond, preparer, semer, type Traces } from "./rendu";

/** Coins de la vue d'ensemble : la mer rejoint le panneau sur grand écran, les zones remplissent un petit. */
const VILLE_LARGE: Point[] = [{ x: -6000, y: -6500 }, { x: 4400, y: 5700 }];
const VILLE_ETROITE: Point[] = [{ x: -5200, y: -6700 }, { x: 1800, y: 6200 }];
const DUREE_VOL = 1100;
const DUREE_ARRIVEE = 1800;
const mouvementReduit = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

interface Props {
  mesures: Mesure[];
  zones: Zone[];
  /** Arrondissement choisi, ou null pour toute la ville. */
  choix: string | null;
  choisir: (zone: string | null) => void;
  /** Extension : dernières positions et zones sans sonde (vides si elle est absente). */
  vehicules: Vehicule[];
  estimations: Estimation[];
  maintenant: string;
  theme: string;
  survol: string | null;
  survoler: (zone: string | null) => void;
}

export function Carte({ mesures, zones, choix, choisir, vehicules, estimations, maintenant, theme, survol, survoler }: Props) {
  const cadre = useRef<HTMLDivElement>(null);
  const toileFond = useRef<HTMLCanvasElement>(null);
  const toileRues = useRef<HTMLCanvasElement>(null);
  const toileGrains = useRef<HTMLCanvasElement>(null);
  const traces = useRef<Traces | null>(null);
  const vueCourante = useRef<Vue | null>(null);
  const vol = useRef(0);

  const [taille, setTaille] = useState({ l: 0, h: 0 });
  const [vue, setVue] = useState<Vue | null>(null);
  const [enVol, setEnVol] = useState(false);
  const [thermique, setThermique] = useState(false);
  const [flotte, setFlotte] = useState(true);
  const [plaque, setPlaque] = useState<string | null>(null);
  const [fond, setFond] = useState<"attente" | "pret" | "absent">("attente");

  const capteurs = useMemo(
    () => mesures.map((m) => ({ ...m, ...projeter(m.longitude, m.latitude) })),
    [mesures],
  );
  const nuages = useMemo(() => capteurs.map((c) => semer(c.uuid_capteur, c.arrondissement, c, c.pm25_moyen)), [capteurs]);
  const visibles = choix ? capteurs.filter((c) => c.arrondissement === choix) : capteurs;

  useEffect(() => {
    let actif = true;
    fetch("/carte/sousse.json")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((f: Fond) => {
        if (!actif) return;
        traces.current = preparer(f);
        setFond("pret");
      })
      .catch(() => actif && setFond("absent"));
    return () => {
      actif = false;
    };
  }, []);

  useLayoutEffect(() => {
    const observateur = new ResizeObserver(([e]) =>
      setTaille({ l: e!.contentRect.width, h: e!.contentRect.height }),
    );
    observateur.observe(cadre.current!);
    return () => observateur.disconnect();
  }, []);

  const poser = useCallback((v: Vue) => {
    vueCourante.current = v;
    setVue(v);
  }, []);

  const volerVers = useCallback(
    (cible: Vue, duree = DUREE_VOL) => {
      cancelAnimationFrame(vol.current);
      const depart = vueCourante.current;
      if (!depart || mouvementReduit()) {
        poser(cible);
        setEnVol(false);
        return;
      }
      setEnVol(true);
      const t0 = performance.now();
      const image = (t: number) => {
        const p = Math.min(1, (t - t0) / duree);
        poser(interpoler(depart, cible, p, cadre.current!.clientWidth));
        if (p < 1) vol.current = requestAnimationFrame(image);
        else setEnVol(false);
      };
      vol.current = requestAnimationFrame(image);
    },
    [poser],
  );
  useEffect(() => () => cancelAnimationFrame(vol.current), []);

  // Choix d'une zone ou changement de cadre : la carte rejoint la bonne vue.
  const cible = useMemo(() => {
    if (!taille.l || !taille.h) return null;
    const points = choix ? capteurs.filter((c) => c.arrondissement === choix) : [];
    return points.length
      ? cadrer(points, taille.l, taille.h, Math.min(taille.l, taille.h) * 0.3, 0.9)
      : cadrer(taille.l > 700 ? VILLE_LARGE : VILLE_ETROITE, taille.l, taille.h, 0, 1);
  }, [choix, capteurs, taille]);
  const precedent = useRef<{ choix: string | null; taille: typeof taille } | null>(null);
  useEffect(() => {
    if (!cible) return;
    const p = precedent.current;
    precedent.current = { choix, taille };
    if (p && p.choix !== choix) volerVers(cible);
    else if (p?.taille !== taille) poser(cible);
    // Sinon, seules les données ont été relues : la vue choisie à la main reste en place.
  }, [cible, choix, taille, poser, volerVers]);

  useEffect(() => {
    if (vue && traces.current) dessinerFond(toileFond.current!, taille.l, taille.h, vue, traces.current);
  }, [vue, taille, fond, theme]);
  useEffect(() => {
    if (vue && !enVol && traces.current)
      dessinerRues(toileRues.current!, taille.l, taille.h, vue, traces.current);
  }, [vue, enVol, taille, fond, theme]);

  // Grains : une boucle à 30 images/s, arrêtée hors de l'écran.
  const debut = useRef<number | null>(null);
  const zoneSurvolee = useRef(survol);
  zoneSurvolee.current = survol;
  useEffect(() => {
    if (!taille.l || thermique) return;
    const fixe = mouvementReduit();
    let image = 0;
    let dernier = 0;
    let aLEcran = true;
    const boucle = (t: number) => {
      if (aLEcran && t - dernier > 30 && vueCourante.current) {
        dernier = t;
        debut.current ??= t;
        const arrivee = fixe ? 1 : Math.min(1, (t - debut.current) / DUREE_ARRIVEE);
        dessinerGrains(toileGrains.current!, taille.l, taille.h, vueCourante.current, nuages, fixe ? 0 : t / 1000, arrivee, zoneSurvolee.current);
      }
      image = requestAnimationFrame(boucle);
    };
    image = requestAnimationFrame(boucle);
    const observateur = new IntersectionObserver(([e]) => (aLEcran = e!.isIntersecting));
    observateur.observe(cadre.current!);
    return () => {
      cancelAnimationFrame(image);
      observateur.disconnect();
    };
  }, [nuages, taille, theme, thermique]);
  useEffect(() => {
    if (thermique && vue) dessinerChaleur(toileGrains.current!, taille.l, taille.h, vue, nuages);
  }, [thermique, vue, taille, nuages, theme]);

  /** Change d'échelle en gardant fixe le point visé (le centre par défaut). */
  const zoomer = useCallback(
    (facteur: number, clientX?: number, clientY?: number, duree = 350) => {
      const v = vueCourante.current;
      if (!v) return;
      const r = cadre.current!.getBoundingClientRect();
      const dx = clientX == null ? 0 : clientX - r.left - r.width / 2;
      const dy = clientY == null ? 0 : clientY - r.top - r.height / 2;
      const k = limiter({ ...v, k: v.k * facteur }).k;
      const cibleZoom = limiter({ x: v.x + dx / v.k - dx / k, y: v.y + dy / v.k - dy / k, k });
      if (duree) volerVers(cibleZoom, duree);
      else {
        cancelAnimationFrame(vol.current);
        poser(cibleZoom);
      }
    },
    [poser, volerVers],
  );

  // Molette avec Ctrl (ou pincement du pavé tactile) ; seule, elle fait défiler la page.
  // Écouteur natif : React déclare « wheel » passif, donc sans preventDefault.
  useEffect(() => {
    const c = cadre.current!;
    let repos = 0;
    const molette = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setEnVol(true);
      zoomer(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.006), e.clientX, e.clientY, 0);
      clearTimeout(repos);
      repos = window.setTimeout(() => setEnVol(false), 160);
    };
    c.addEventListener("wheel", molette, { passive: false });
    return () => {
      c.removeEventListener("wheel", molette);
      clearTimeout(repos);
    };
  }, [zoomer]);

  // Déplacement à la souris ; au doigt, la page garde son défilement.
  const prise = useRef<{ x: number; y: number; vue: Vue } | null>(null);
  const saisir = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse" || e.button !== 0 || !vueCourante.current) return;
    cancelAnimationFrame(vol.current);
    prise.current = { x: e.clientX, y: e.clientY, vue: vueCourante.current };
    e.currentTarget.setPointerCapture(e.pointerId);
    setEnVol(true);
  };
  const deplacer = (e: React.PointerEvent) => {
    const p = prise.current;
    if (!p) return;
    poser(limiter({ ...p.vue, x: p.vue.x - (e.clientX - p.x) / p.vue.k, y: p.vue.y - (e.clientY - p.y) / p.vue.k }));
  };
  const lacher = () => {
    if (!prise.current) return;
    prise.current = null;
    setEnVol(false);
  };

  const ecran = (p: Point) => ({
    left: taille.l / 2 + (p.x - vue!.x) * vue!.k,
    top: taille.h / 2 + (p.y - vue!.y) * vue!.k,
  });
  const detail = vue != null && vue.k > ECHELLE_CAPTEURS;

  return (
    <div className="carte" ref={cadre}>
      <canvas ref={toileFond} aria-hidden="true" />
      <canvas ref={toileRues} className={enVol ? "rues en-vol" : "rues"} aria-hidden="true" />
      <canvas ref={toileGrains} aria-hidden="true" />
      <div
        className="prise"
        onPointerDown={saisir}
        onPointerMove={deplacer}
        onPointerUp={lacher}
        onPointerCancel={lacher}
        onDoubleClick={(e) => zoomer(2, e.clientX, e.clientY)}
      />
      {vue && !detail &&
        zones.map((z) => {
          const siens = capteurs.filter((c) => c.arrondissement === z.arrondissement);
          if (!siens.length) return null;
          const centre = {
            x: siens.reduce((s, c) => s + c.x, 0) / siens.length,
            y: siens.reduce((s, c) => s + c.y, 0) / siens.length,
          };
          return (
            <button
              key={z.arrondissement}
              className={centre.x > -1000 ? "repere-zone a-droite" : "repere-zone"}
              style={ecran(centre)}
              onClick={() => choisir(z.arrondissement)}
              onPointerEnter={() => survoler(z.arrondissement)}
              onPointerLeave={() => survoler(null)}
              aria-label={`${z.arrondissement}, ${pm25(z.pm25_moyen)}. Voir ses capteurs.`}
            >
              <span>
                <b>{z.arrondissement.replace("Sousse ", "")}</b> {decimal(z.pm25_moyen)}
              </span>
            </button>
          );
        })}
      {vue && detail && (
        <ul className="reperes" aria-label="Capteurs avec mesure récente">
          {capteurs.map((c) => (
            <li key={c.uuid_capteur} className="repere-capteur" style={ecran(c)}>
              <b>{pm25(c.pm25_moyen)}</b>
              <span>capteur {numeroCapteur(c.uuid_capteur)}</span>
            </li>
          ))}
        </ul>
      )}
      {vue && !detail &&
        estimations.map((e) => e.pm25_estime != null && (
          <p key={e.arrondissement} className="repere-estime" style={ecran(projeter(e.longitude, e.latitude))}>
            <span>
              <b>{e.arrondissement.replace("Sousse ", "")}</b> ≈ {decimal(e.pm25_estime)}
              <small>estimé, sans mesure</small>
            </span>
          </p>
        ))}
      {vue && flotte &&
        vehicules.map((v) => (
          <button
            key={v.plaque}
            className="vehicule"
            style={ecran(projeter(v.longitude, v.latitude))}
            aria-expanded={plaque === v.plaque}
            aria-label={`${v.type} ${v.plaque}, position reçue ${ilYA(v.instant, maintenant)}`}
            onClick={() => setPlaque(plaque === v.plaque ? null : v.plaque)}
            onKeyDown={(e) => e.key === "Escape" && setPlaque(null)}
            onBlur={() => setPlaque(null)}
          >
            <i />
            <span>
              <b>{v.type}</b>
              {v.plaque}, {v.energie}
              <small>{ilYA(v.instant, maintenant)}</small>
            </span>
          </button>
        ))}
      <div className="outils-carte">
        <button onClick={() => zoomer(1.7)} aria-label="Rapprocher la carte">+</button>
        <button onClick={() => zoomer(1 / 1.7)} aria-label="Éloigner la carte">−</button>
        <div className="bascule" role="group" aria-label="Représentation de la pollution">
          <button aria-pressed={!thermique} onClick={() => setThermique(false)}>Grains</button>
          <button aria-pressed={thermique} onClick={() => setThermique(true)}>Thermique</button>
        </div>
        {vehicules.length > 0 && (
          <button className="flotte" aria-label="Véhicules" aria-pressed={flotte} onClick={() => setFlotte(!flotte)}>
            <i /><span>Véhicules</span>
          </button>
        )}
        {(choix || detail) && (
          <button className="ville" onClick={() => (choix ? choisir(null) : cible && volerVers(cible))}>
            Toute la ville
          </button>
        )}
      </div>
      <p className="legende-carte">
        {visibles.length > 0 && (
          <span>
            {pluriel(visibles.length, "capteur")} avec mesure récente
            {choix && ` dans « ${choix} »`}.{" "}
            {thermique
              ? "La couleur donne la moyenne des capteurs proches ; loin d’eux, rien n’est colorié."
              : "Un grain vaut 0,1 µg/m³, son étalement est illustratif."}
          </span>
        )}
        <small>
          {fond === "absent" ? (
            "Fond de carte indisponible."
          ) : (
            <>
              ©{" "}
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                les contributeurs d’OpenStreetMap
              </a>{" "}
              (ODbL), via Overture Maps
            </>
          )}
        </small>
      </p>
    </div>
  );
}
