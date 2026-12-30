import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { decimal, entier, ilYA, numeroCapteur, pluriel, pm25 } from "../format";
import type { Flux } from "../direct/flux";
import { useVersion } from "../direct/useDirect";
import { mouvementReduit, Nombre } from "../mouvement";
import type { Estimation, Mesure, Vehicule, Zone } from "../types";
import { Vivant } from "../direct/Vivant";
import { dessinerDirect, type Onde, ondes as ondesDe } from "./direct";
import { cadrer, ECHELLE_CAPTEURS, interpoler, limiter, projeter, type Point, type Vue } from "./projection";
import { dessinerChaleur, dessinerFond, dessinerGrains, dessinerRues, type Fond, preparer, semer, type Traces } from "./rendu";

/** Coins de la vue d'ensemble : la mer rejoint le panneau sur grand écran, les zones remplissent un petit. */
const VILLE_LARGE: Point[] = [{ x: -9400, y: -13000 }, { x: 6600, y: 5000 }];
const VILLE_ETROITE: Point[] = [{ x: -8400, y: -17000 }, { x: 4800, y: 8400 }];
/** Bord ouest de public/carte/sousse.json (outils/fond_de_carte.py). */
const OUEST = projeter(10.5, 35.83).x;
const DUREE_VOL = 1100;
const DUREE_ARRIVEE = 1800;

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
  /** Mode direct : les positions et les relevés arrivent par le flux. */
  flux: Flux | null;
}

export function Carte({ mesures, zones, choix, choisir, vehicules, estimations, maintenant, theme, survol, survoler, flux }: Props) {
  const cadre = useRef<HTMLDivElement>(null);
  const toileFond = useRef<HTMLCanvasElement>(null);
  const toileRues = useRef<HTMLCanvasElement>(null);
  const toileGrains = useRef<HTMLCanvasElement>(null);
  const toileDirect = useRef<HTMLCanvasElement>(null);
  const boutons = useRef(new Map<string, HTMLButtonElement>());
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
    if (points.length) return cadrer(points, taille.l, taille.h, Math.min(taille.l, taille.h) * 0.3, 0.9);
    const v = cadrer(taille.l > 700 ? VILLE_LARGE : VILLE_ETROITE, taille.l, taille.h, 0, 1);
    // Rien n'est dessiné à l'ouest du fond de carte : son bord reste au bord de l'écran.
    return { ...v, x: Math.max(v.x, OUEST + taille.l / 2 / v.k) };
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

  // Mode direct : ondes des relevés, traînées, véhicules qui glissent, caméra qui suit.
  useVersion(flux);
  const suivi = useRef(plaque);
  suivi.current = flux ? plaque : null;
  const enVolRef = useRef(enVol);
  enVolRef.current = enVol;
  const plaques = vehicules.map((v) => v.plaque).join("|");
  useEffect(() => {
    if (!flux || !taille.l) return;
    const fixe = mouvementReduit();
    let actives: Onde[] = [];
    let image = 0;
    let dernier = 0;
    let aLEcran = true;
    const dessiner = (t: number) => {
      const v = vueCourante.current;
      if (!v) return;
      actives = actives.filter((o) => t - o.t < o.duree);
      const trajets = flotte ? plaques.split("|").map((p) => flux.trace(p)) : [];
      dessinerDirect(toileDirect.current!, taille.l, taille.h, v, trajets, actives, t);
      plaques.split("|").forEach((p, i) => {
        const ici = trajets[i]?.at(-1);
        const b = boutons.current.get(p);
        if (!ici || !b) return;
        const [dx, dy] = [(ici.x - v.x) * v.k, (ici.y - v.y) * v.k];
        b.style.left = `${taille.l / 2 + dx}px`;
        b.style.top = `${taille.h / 2 + dy}px`;
        if (suivi.current === p && !enVolRef.current && !prise.current && (Math.abs(dx) > taille.l * 0.22 || Math.abs(dy) > taille.h * 0.2))
          volerVers(limiter({ x: ici.x, y: ici.y, k: v.k }), 1200);
      });
    };
    const cesser = flux.observer((e) => {
      if (fixe) requestAnimationFrame(dessiner);
      else if (!document.hidden) actives.push(...ondesDe(e, performance.now()));
    });
    if (fixe) requestAnimationFrame(dessiner);
    else
      image = requestAnimationFrame(function boucle(t) {
        if (aLEcran && t - dernier > 30) {
          dernier = t;
          dessiner(t);
        }
        image = requestAnimationFrame(boucle);
      });
    const observateur = new IntersectionObserver(([e]) => (aLEcran = e!.isIntersecting));
    observateur.observe(cadre.current!);
    return () => {
      cesser();
      cancelAnimationFrame(image);
      observateur.disconnect();
    };
    // `vue` compte quand rien n'est animé : la carte doit être redessinée après un déplacement.
  }, [flux, taille, flotte, plaques, volerVers, flux && mouvementReduit() ? vue : null]);
  const choisirVehicule = (p: string) => {
    if (plaque === p) return setPlaque(null);
    setPlaque(p);
    const ici = flux?.position(p);
    if (ici && vueCourante.current) volerVers(limiter({ ...ici, k: Math.max(vueCourante.current.k, 0.22) }));
  };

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
    setPlaque(null); // prendre la carte en main arrête le suivi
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
      {flux && <canvas ref={toileDirect} aria-hidden="true" />}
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
          const instant = flux?.instant(z.arrondissement, "PM2.5");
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
              aria-label={`${z.arrondissement}, ${pm25(z.pm25_moyen)} en moyenne sur 24 h. Voir ses capteurs.`}
            >
              <span>
                <b>{z.arrondissement.replace("Sousse ", "")}</b>{" "}
                {instant && flux ? <Vivant instant={instant} tour={flux.tour} format={decimal} /> : <Nombre valeur={z.pm25_moyen} format={decimal} />}
              </span>
            </button>
          );
        })}
      {vue && detail && (
        <ul className="reperes" aria-label="Capteurs avec mesure récente">
          {capteurs.map((c) => (
            <li key={c.uuid_capteur} className="repere-capteur" style={ecran(c)}>
              <b><Nombre valeur={c.pm25_moyen} format={pm25} /></b>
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
            ref={(b) => {
              if (b) boutons.current.set(v.plaque, b);
              else boutons.current.delete(v.plaque);
            }}
            className="vehicule"
            style={ecran(flux?.position(v.plaque) ?? projeter(v.longitude, v.latitude))}
            aria-expanded={plaque === v.plaque}
            aria-label={`${v.type} ${v.plaque}, ${flux ? "suivre sur la carte" : `position reçue ${ilYA(v.instant, maintenant)}`}`}
            onClick={() => choisirVehicule(v.plaque)}
            onKeyDown={(e) => e.key === "Escape" && setPlaque(null)}
            onBlur={() => !flux && setPlaque(null)}
          >
            <i />
            <span>
              <b>{v.type}</b>
              {v.plaque}, {v.energie}
              <small>{flux ? `${entier(flux.vitesse(v.plaque))}\u00a0km/h${plaque === v.plaque ? ", suivi" : ", cliquez pour suivre"}` : ilYA(v.instant, maintenant)}</small>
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
        {(choix || detail || (flux && plaque)) && (
          <button
            className="ville"
            onClick={() => {
              setPlaque(null);
              if (choix) choisir(null);
              else if (cible) volerVers(cible);
            }}
          >
            Toute la ville
          </button>
        )}
      </div>
      <p className="legende-carte">
        {flux && flux.tour > 0 && !detail && <strong>Sur la carte, l’air en ce moment, toutes les 3 s (simulé). </strong>}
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
