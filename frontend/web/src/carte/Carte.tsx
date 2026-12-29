import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { decimal, numeroCapteur, pm25 } from "../format";
import type { Mesure, Zone } from "../types";
import { cadrer, ECHELLE_CAPTEURS, interpoler, limiter, projeter, type Point, type Vue } from "./projection";
import { dessinerFond, dessinerGrains, dessinerRues, type Fond, preparer, semer, type Traces } from "./rendu";

/** Coins de la vue d'ensemble : la mer rejoint le panneau sur grand écran, les zones remplissent un petit. */
const VILLE_LARGE: Point[] = [{ x: -6000, y: -5200 }, { x: 4400, y: 5500 }];
const VILLE_ETROITE: Point[] = [{ x: -5200, y: -5300 }, { x: 1800, y: 6000 }];
const DUREE_VOL = 1100;
const DUREE_ARRIVEE = 1800;
const mouvementReduit = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

interface Props {
  mesures: Mesure[];
  zones: Zone[];
  /** Arrondissement choisi, ou null pour toute la ville. */
  choix: string | null;
  choisir: (zone: string | null) => void;
  theme: string;
}

export function Carte({ mesures, zones, choix, choisir, theme }: Props) {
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
  const [fond, setFond] = useState<"attente" | "pret" | "absent">("attente");
  const [source, setSource] = useState("");

  const capteurs = useMemo(
    () => mesures.map((m) => ({ ...m, ...projeter(m.longitude, m.latitude) })),
    [mesures],
  );
  const nuages = useMemo(() => capteurs.map((c) => semer(c.uuid_capteur, c, c.pm25_moyen)), [capteurs]);
  const visibles = choix ? capteurs.filter((c) => c.arrondissement === choix) : capteurs;

  useEffect(() => {
    let actif = true;
    fetch("/carte/sousse.json")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((f: Fond) => {
        if (!actif) return;
        traces.current = preparer(f);
        setSource(f.source);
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
        poser(interpoler(depart, cible, p));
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
  const choixPrecedent = useRef(choix);
  useEffect(() => {
    if (!cible) return;
    if (choixPrecedent.current !== choix) volerVers(cible);
    else poser(cible);
    choixPrecedent.current = choix;
  }, [cible, choix, poser, volerVers]);

  useEffect(() => {
    if (vue && traces.current) dessinerFond(toileFond.current!, taille.l, taille.h, vue, traces.current);
  }, [vue, taille, fond, theme]);
  useEffect(() => {
    if (vue && !enVol && traces.current)
      dessinerRues(toileRues.current!, taille.l, taille.h, vue, traces.current);
  }, [vue, enVol, taille, fond, theme]);

  // Grains : une boucle à 30 images/s, arrêtée hors de l'écran.
  const debut = useRef<number | null>(null);
  useEffect(() => {
    if (!taille.l) return;
    const fixe = mouvementReduit();
    let image = 0;
    let dernier = 0;
    let aLEcran = true;
    const boucle = (t: number) => {
      if (aLEcran && t - dernier > 30 && vueCourante.current) {
        dernier = t;
        debut.current ??= t;
        const arrivee = fixe ? 1 : Math.min(1, (t - debut.current) / DUREE_ARRIVEE);
        dessinerGrains(toileGrains.current!, taille.l, taille.h, vueCourante.current, nuages, fixe ? 0 : t / 1000, arrivee);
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
  }, [nuages, taille, theme]);

  const zoomer = (facteur: number) => {
    const v = vueCourante.current;
    if (v) volerVers(limiter({ ...v, k: v.k * facteur }), 350);
  };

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
      <div className="outils-carte">
        <button onClick={() => zoomer(1.7)} aria-label="Rapprocher la carte">+</button>
        <button onClick={() => zoomer(1 / 1.7)} aria-label="Éloigner la carte">−</button>
        {(choix || detail) && (
          <button className="ville" onClick={() => (choix ? choisir(null) : cible && volerVers(cible))}>
            Toute la ville
          </button>
        )}
      </div>
      <p className="legende-carte">
        {visibles.length > 0 && (
          <span>
            {visibles.length} capteur(s) avec mesure récente
            {choix && ` dans « ${choix} »`}. Un grain vaut 0,1 µg/m³ ; son étalement autour du capteur est illustratif.
          </span>
        )}
        <small>{fond === "absent" ? "Fond de carte indisponible." : source}</small>
      </p>
    </div>
  );
}
