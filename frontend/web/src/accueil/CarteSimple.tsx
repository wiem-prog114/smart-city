import { useEffect, useMemo, useRef, useState } from "react";
import { cadrer, type Point, projeter } from "../carte/projection";
import { dessinerFond, dessinerRues, type Fond, preparer, type Traces } from "../carte/rendu";
import type { Flux } from "../direct/flux";
import type { Vehicule } from "../types";
import { Icone, Visage } from "./Dessins";
import { type Couche, COUCHES, rang } from "./couches";
import { type Lieu, MOT_AIR, niveau, type Quartier } from "./regles";

let fondPartage: Promise<Traces> | null = null;
const chargerFond = () =>
  (fondPartage ??= fetch("/carte/sousse.json")
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error("fond absent"))))
    .then((f: Fond) => preparer(f))
    .catch((e) => {
      fondPartage = null;
      throw e;
    }));

interface Props {
  titre: string;
  couche: Couche;
  quartiers: Quartier[];
  choix?: string | null;
  choisir: (nom: string) => void;
  vehicules: Vehicule[];
  flux: Flux | null;
  moi: Lieu | null;
}

/** Une carte sans réglage ni zoom : tout est visible d'un coup, et chaque repère est un gros bouton. */
export function CarteSimple({ titre, couche, quartiers, choix, choisir, vehicules, flux, moi }: Props) {
  const cadre = useRef<HTMLDivElement>(null);
  const toiles = [useRef<HTMLCanvasElement>(null), useRef<HTMLCanvasElement>(null)] as const;
  const boutons = useRef(new Map<string, HTMLElement>());
  const [taille, setTaille] = useState({ l: 0, h: 0 });
  const [fond, setFond] = useState<Traces | null>(null);

  useEffect(() => {
    let actif = true;
    chargerFond().then((f) => actif && setFond(f)).catch(() => {});
    const o = new ResizeObserver(([e]) => setTaille({ l: e!.contentRect.width, h: e!.contentRect.height }));
    o.observe(cadre.current!);
    return () => {
      actif = false;
      o.disconnect();
    };
  }, []);

  const enBus = couche === "bus";
  const situes = quartiers.flatMap((q) => (q.longitude == null || q.latitude == null ? [] : [{ q, p: projeter(q.longitude, q.latitude) }]));
  const depart = useMemo(() => vehicules.map((v) => ({ v, p: projeter(v.longitude, v.latitude) })), [vehicules]);
  const points: Point[] = situes.map((s) => s.p);
  const cle = points.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(" ");
  // Le cadrage ne suit pas les bus en direct : la carte resterait sinon toujours en mouvement.
  const vue = useMemo(
    () => (taille.l && points.length ? cadrer(points, taille.l, taille.h, 62, 0.12) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [taille, cle],
  );
  const theme = document.documentElement.dataset.theme;
  useEffect(() => {
    if (!vue || !fond) return;
    dessinerFond(toiles[0].current!, taille.l, taille.h, vue, fond);
    dessinerRues(toiles[1].current!, taille.l, taille.h, vue, fond);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vue, fond, taille, theme]);

  const placer = (p: Point) => ({ left: taille.l / 2 + (p.x - vue!.x) * vue!.k, top: taille.h / 2 + (p.y - vue!.y) * vue!.k });
  useEffect(() => {
    if (!flux || !vue) return;
    let image = requestAnimationFrame(function bouger() {
      for (const [plaque, e] of boutons.current) {
        const p = flux.position(plaque);
        if (!p) continue;
        e.style.left = `${taille.l / 2 + (p.x - vue.x) * vue.k}px`;
        e.style.top = `${taille.h / 2 + (p.y - vue.y) * vue.k}px`;
      }
      image = requestAnimationFrame(bouger);
    });
    return () => cancelAnimationFrame(image);
  }, [flux, vue, taille]);
  const ici = moi && vue ? placer(projeter(moi.longitude, moi.latitude)) : null;

  return (
    <div className="carte-simple" ref={cadre} role="group" aria-label={titre}>
      <canvas ref={toiles[0]} aria-hidden="true" />
      <canvas ref={toiles[1]} aria-hidden="true" />
      {vue && !enBus && situes.map(({ q, p }) => {
        const c = COUCHES[couche];
        const v = c.valeur(q);
        const mot = v == null ? "pas mesuré" : couche === "air" ? `air ${MOT_AIR[niveau(v)]}` : `${c.court(v)}, ${c.mots[rang(couche, v)]}`;
        return (
          <button key={q.nom} className={couche === "air" && q.estime ? "point estime" : "point"} style={placer(p)} aria-pressed={choix === q.nom} onClick={() => choisir(q.nom)}>
            {couche === "air" ? <Visage niveau={v == null ? null : niveau(v)} />
              : <b className={`valeur ${couche} r${v == null ? "x" : rang(couche, v)}`} aria-hidden="true">{v == null ? "?" : c.court(v)}</b>}
            <span>{q.nom.replace(/^Sousse /, "")}<span className="masque">, {mot}</span></span>
          </button>
        );
      })}
      {vue && enBus && depart.map(({ v, p }) => (
        <span
          key={v.plaque}
          className="point bus"
          style={placer(flux?.position(v.plaque) ?? p)}
          ref={(e) => {
            if (e) boutons.current.set(v.plaque, e);
            else boutons.current.delete(v.plaque);
          }}
        >
          <Icone nom="bus" />
          <span>{/bus/i.test(v.type) ? "Bus" : "Navette"}</span>
        </span>
      ))}
      {ici && ici.left > 0 && ici.left < taille.l && ici.top > 0 && ici.top < taille.h && <i className="moi" style={ici} />}
      <a className="credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
    </div>
  );
}
