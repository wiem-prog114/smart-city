import { useEffect, useMemo, useRef, useState } from "react";
import { type Point, projeter } from "../carte/projection";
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
  /** Présent quand la carte montre un seul arrondissement. */
  reculer?: () => void;
  vehicules: Vehicule[];
  flux: Flux | null;
  moi: Lieu | null;
}

/** Une carte sans réglage ni zoom : tout est visible d'un coup, et chaque repère est un gros bouton. */
export function CarteSimple({ titre, couche, quartiers, choix, choisir, reculer, vehicules, flux, moi }: Props) {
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
  // Les bus circulent dans la ville de Sousse : inutile de cadrer jusqu'à Chott Meriem.
  const points: Point[] = situes.filter(({ q }) => !enBus || /^Sousse/.test(q.nom)).map((s) => s.p);
  const cle = points.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(" ");
  // Le cadrage ne suit pas les bus en direct : la carte resterait sinon toujours en mouvement.
  const vue = useMemo(
    () => {
      if (!taille.l || !points.length) return null;
      // Place réservée en haut au bouton de retour, en bas aux noms sous les repères.
      const [haut, bas] = [reculer ? 98 : 40, 88];
      const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const k = Math.min(0.16, Math.max(40, taille.l - 140) / Math.max(1, x1 - x0), Math.max(40, taille.h - haut - bas) / Math.max(1, y1 - y0));
      return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 + (bas - haut) / 2 / k, k };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [taille, cle, !reculer],
  );
  const theme = document.documentElement.dataset.theme;
  useEffect(() => {
    if (!vue || !fond) return;
    dessinerFond(toiles[0].current!, taille.l, taille.h, vue, fond);
    dessinerRues(toiles[1].current!, taille.l, taille.h, vue, fond);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vue, fond, taille, theme]);

  const placer = (p: Point) => ({ left: taille.l / 2 + (p.x - vue!.x) * vue!.k, top: taille.h / 2 + (p.y - vue!.y) * vue!.k });
  // Un autre repère juste dessous : le nom passe sur le côté, si la place y est libre.
  const serre = (ou: { left: number; top: number }, q: Quartier) => {
    const autres = situes.filter((s) => s.q !== q).map((s) => placer(s.p)).map((b) => ({ x: b.left - ou.left, y: b.top - ou.top }));
    return ou.left < taille.l - 150 && autres.some((b) => b.y > 0 && b.y < 92 && Math.abs(b.x) < 74)
      && !autres.some((b) => b.x > 0 && b.x < 180 && Math.abs(b.y) < 46);
  };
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
        const ou = placer(p);
        const c = COUCHES[couche];
        const v = c.valeur(q);
        const mot = v == null ? "pas mesuré" : couche === "air" ? `air ${MOT_AIR[niveau(v)]}` : `${c.court(v)}, ${c.mots[rang(couche, v)]}`;
        return (
          <button key={q.nom} className={`point${couche === "air" && q.estime ? " estime" : ""}${serre(ou, q) ? " cote" : ""}`} style={ou} aria-pressed={choix === q.nom} onClick={() => choisir(q.nom)}>
            {couche === "air" ? <Visage niveau={v == null ? null : niveau(v)} />
              : <b className={`valeur ${couche} r${v == null ? "x" : rang(couche, v)}`} aria-hidden="true">{v == null ? "?" : c.court(v)}</b>}
            <span>{q.nom.replace(/^Sousse /, "").replace(/, l[ae] (centre|Corniche|gare)$|, vieille ville$/, "")}<span className="masque">, {mot}</span></span>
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
      {reculer && !enBus && <button className="reculer" onClick={reculer}>Tout le Grand Sousse</button>}
      <a className="credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
    </div>
  );
}
