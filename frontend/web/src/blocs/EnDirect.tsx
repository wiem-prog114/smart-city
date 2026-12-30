import { useEffect, useMemo, useRef, useState } from "react";
import { niveauPm } from "../carte/rendu";
import { type Ecriture, FENETRE_MS, type Flux } from "../direct/flux";
import { useVersion } from "../direct/useDirect";
import { entier, heure, numeroCapteur, pluriel, pm25 } from "../format";
import { mouvementReduit, useGlissement } from "../mouvement";
import { useLargeur } from "./useLargeur";

interface Props {
  flux: Flux;
  suspendu: boolean;
  suspendre: (s: boolean) => void;
  choix: string | null;
  fuseau: string;
}

export function EnDirect({ flux, suspendu, suspendre, choix, fuseau }: Props) {
  useVersion(flux);
  const journal = useGlissement<HTMLOListElement>();
  const r = flux.dernier;
  return (
    <section id="direct" className="bloc direct">
      <header>
        <h2>De la rue à l’écran, en direct</h2>
        <p className="constat dernier-releve">
          {r
            ? <>Dernier relevé : {r.affichage}, capteur {numeroCapteur(r.capteur)}, {r.zone}.</>
            : "En attente du premier relevé…"}
        </p>
        <p className="note">
          <strong>Flux simulé.</strong> Un programme joue les capteurs, les véhicules et les équipes, sans accélérer le temps.
          Le reste n’est pas joué : l’ETL contrôle chaque relevé, PostgreSQL applique ses règles, puis prévient cette page.
        </p>
        <button onClick={() => suspendre(!suspendu)}>{suspendu ? "Reprendre le direct" : "Suspendre le direct"}</button>
        <h3>Ce qui vient de se passer</h3>
        {flux.nouvelles.length ? (
          <ol className="journal" ref={journal}>
            {flux.nouvelles.slice(0, 6).map((n) => (
              <li key={n.id} data-cle={n.id} className={n.genre}>
                <time>{heure(new Date(n.t).toISOString(), fuseau)}</time>
                {n.texte}
              </li>
            ))}
          </ol>
        ) : (
          <p className="note">Trajets terminés, pannes, réparations et refus s’inscriront ici.</p>
        )}
      </header>
      <div className="figure">
        <Chemin flux={flux} />
        <Releves flux={flux} choix={choix} fuseau={fuseau} fige={suspendu} />
      </div>
    </section>
  );
}

// --- Le chemin d'une donnée ------------------------------------------------------

const HAUT = 62;
const RANG_2 = 104;
const HAUTEUR = RANG_2 + HAUT;

function Chemin({ flux }: { flux: Flux }) {
  const [cadre, l] = useLargeur<HTMLDivElement>();
  const paquets = useRef<SVGGElement>(null);
  const large = l > 620;
  const vide = large ? 56 : 14;
  const boite = (l - 3 * vide) / 4;
  const x = (colonne: number) => colonne * (boite + vide);
  const y1 = HAUT / 2;
  const y2 = RANG_2 + HAUT / 2;
  const milieu = HAUTEUR / 2;
  const c = flux.compte;

  useEffect(() => {
    if (!l || mouvementReduit()) return;
    const partir = (points: [number, number][], classe: string, duree: number, retard: number) => {
      const g = paquets.current;
      if (!g || g.childElementCount > 60) return;
      const p = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      p.setAttribute("r", classe === "deplacement" ? "3.5" : "5.5");
      p.setAttribute("class", `paquet ${classe}`);
      g.append(p);
      const images = points.map(([a, b]) => ({ transform: `translate(${a}px, ${b}px)` }));
      const a = p.animate(images, { duration: duree, delay: retard, easing: "linear", fill: "both" });
      a.onfinish = a.oncancel = () => p.remove();
    };
    const entree = (col: number): number => x(col) - 1;
    const sortie = (col: number): number => x(col) + boite;
    return flux.observer((e: Ecriture) => {
      if (document.hidden || e.table === "instantane") return;
      const vers = (y: number): [number, number][] => [[sortie(0), y], [entree(2), y], [entree(2) + boite / 2, milieu], [sortie(2), milieu], [entree(3), milieu]];
      if (e.table === "mesure") e.lignes.forEach((_, i) => partir(vers(y1), "releve", 1900, i * 130));
      else if (e.table === "rejet" && e.lignes[0]?.par === "ETL")
        partir([[sortie(0), y1], [entree(1) + boite / 2, y1], [entree(1) + boite / 2, HAUTEUR + 12]], "refuse", 1700, 0);
      else if (e.table === "rejet")
        partir([[sortie(0), y2], [entree(2), y2], [entree(2) - 12, HAUTEUR + 12]], "refuse", 1500, 0);
      else if (e.table === "position") partir(vers(y2), "deplacement", 1900, 0);
      else partir(vers(y2), "evenement", 1900, 0);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flux, l]);

  const refus = c.refusEtl + c.refusBase;
  const etapes: [string, string, number, number, number][] = [
    ["Capteurs", large ? `${pluriel(c.releves + c.refusEtl, "relevé")} reçus`.replace("relevé reçus", "relevé reçu") : entier(c.releves + c.refusEtl), x(0), 0, HAUT],
    [large ? "Véhicules, équipes" : "Véhicules", large ? `${pluriel(c.ecritures - c.releves, "écriture")}` : entier(c.ecritures - c.releves), x(0), RANG_2, HAUT],
    ["ETL", large ? `${entier(c.releves)} admis, ${entier(c.refusEtl)} refusés`.replace(/([01]) refusés$/, "$1 refusé") : `${entier(c.releves)} admis`, x(1), 0, HAUT],
    ["PostgreSQL", large ? `${pluriel(c.ecritures, "ligne")} validées`.replace("ligne validées", "ligne validée") : entier(c.ecritures), x(2), 0, HAUTEUR],
    [large ? "Cette page" : "Page", flux.delai == null ? "—" : large ? `${entier(flux.delai)}\u00a0ms après` : `${entier(flux.delai)}\u00a0ms`, x(3), 0, HAUTEUR],
  ];
  return (
    <div className="chemin" ref={cadre}>
      {l > 0 && (
        <svg width={l} height={HAUTEUR + 16} role="img" aria-label={`Depuis l’ouverture de la page : ${entier(c.releves)} relevés admis par l’ETL, ${entier(refus)} refus, ${entier(c.ecritures)} lignes validées par PostgreSQL.`}>
          <path className="voie" d={`M${x(0) + boite} ${y1}H${x(2)}M${x(0) + boite} ${y2}H${x(2)}M${x(2) + boite} ${milieu}H${x(3)}`} />
          <g ref={paquets} />
          {etapes.map(([nom, detail, a, b, h]) => (
            <g key={nom} className="station" transform={`translate(${a} ${b})`}>
              <rect width={boite} height={h} rx="6" />
              <text x={boite / 2} y={h / 2 - 4} className="nom-station">{nom}</text>
              <text x={boite / 2} y={h / 2 + 17}>{detail}</text>
            </g>
          ))}
        </svg>
      )}
      <p className="note">
        Compté depuis l’ouverture de cette page. Le délai affiché est mesuré, du relevé jusqu’ici ; les points sont ralentis pour être suivis des yeux.
      </p>
    </div>
  );
}

// --- Les cinq dernières minutes ------------------------------------------------------

const H = 270;
const M = { haut: 12, bas: 28, gauche: 34 };

function Releves({ flux, choix, fuseau, fige }: { flux: Flux; choix: string | null; fuseau: string; fige: boolean }) {
  const [cadre, l] = useLargeur<HTMLDivElement>();
  const defilant = useRef<SVGGElement>(null);
  const [vise, viser] = useState<(typeof flux.releves)[number] | null>(null);
  const origine = useRef(Date.now()).current;
  const marge = l > 620 ? 132 : 92;
  const droite = l - marge;
  const parMs = (droite - M.gauche) / FENETRE_MS;
  const releves = flux.releves;
  const max = Math.max(40, Math.ceil(Math.max(0, ...releves.map((r) => r.valeur)) / 10) * 10);
  const y = (v: number) => H - M.bas - (v / max) * (H - M.bas - M.haut);
  const x = (t: number) => (t - origine) * parMs;

  // Le temps défile en continu ; les points, eux, restent à leur heure.
  useEffect(() => {
    if (!l || fige) return;
    const placer = () => defilant.current?.setAttribute("transform", `translate(${droite - (Date.now() - origine) * parMs} 0)`);
    placer();
    if (mouvementReduit()) {
      const m = setInterval(placer, 5000);
      return () => clearInterval(m);
    }
    let image = requestAnimationFrame(function boucle() {
      placer();
      image = requestAnimationFrame(boucle);
    });
    return () => cancelAnimationFrame(image);
  }, [l, droite, parMs, fige, origine]);

  const parCapteur = useMemo(() => {
    const m = new Map<string, typeof releves>();
    for (const r of releves) m.set(r.capteur, [...(m.get(r.capteur) ?? []), r]);
    return [...m.values()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [releves.length, releves.at(-1)?.t]);

  // Une étiquette par zone, à hauteur du dernier relevé de ses capteurs, sans chevauchement.
  const etiquettes = [...new Set(releves.map((r) => r.zone))]
    .map((zone) => {
      const fins = parCapteur.filter((s) => s[0]!.zone === zone).map((s) => s.at(-1)!.valeur);
      const moyenne = fins.reduce((a, b) => a + b, 0) / fins.length;
      return { zone, moyenne, y: y(moyenne) };
    })
    .sort((a, b) => a.y - b.y);
  etiquettes.forEach((e, i) => i && (e.y = Math.max(e.y, etiquettes[i - 1]!.y + 19)));
  const debord = (etiquettes.at(-1)?.y ?? 0) - (H - M.bas);
  if (debord > 0) etiquettes.forEach((e) => (e.y -= debord));

  const minutes: number[] = [];
  for (let t = Math.ceil((Date.now() - FENETRE_MS) / 60_000) * 60_000; t < Date.now() + 60_000; t += 60_000) minutes.push(t);

  const pointer = (e: React.PointerEvent<SVGSVGElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    const glisse = defilant.current!.transform.baseVal.getItem(0).matrix.e;
    let proche: (typeof releves)[number] | null = null;
    let ecart = 40;
    for (const r of releves) {
      const d = Math.hypot(x(r.t) + glisse - (e.clientX - b.left), y(r.valeur) - (e.clientY - b.top));
      if (d < ecart) [ecart, proche] = [d, r];
    }
    viser(proche);
  };

  return (
    <div className="releves" ref={cadre}>
      <h3>PM2.5, relevé par relevé, 5 dernières minutes</h3>
      {l > 0 && (
        <svg width={l} height={H} role="img" aria-label="Relevés de PM2.5 des cinq dernières minutes, une ligne par sonde" onPointerMove={pointer} onPointerDown={pointer} onPointerLeave={() => viser(null)}>
          <defs><clipPath id="fenetre"><rect x={M.gauche} y={0} width={Math.max(0, droite - M.gauche + 8)} height={H} /></clipPath></defs>
          {[0, 1, 2, 3, 4].map((i) => (i * max) / 4).map((v) => (
            <g key={v}>
              <line className="grille" x1={M.gauche} x2={droite} y1={y(v)} y2={y(v)} />
              <text className="axe" x={M.gauche - 8} y={y(v) + 4} textAnchor="end">{entier(v)}</text>
            </g>
          ))}
          <g clipPath="url(#fenetre)">
            <g ref={defilant}>
              {minutes.filter((t) => l > 620 || (t / 60_000) % 2 === 0).map((t) => (
                <text key={t} className="axe" x={x(t)} y={H - 6} textAnchor="middle">{heure(new Date(t).toISOString(), fuseau).slice(0, 5)}</text>
              ))}
              {parCapteur.map((s) => {
                const zone = s[0]!.zone;
                return (
                  <g key={s[0]!.capteur} className={!choix ? "serie" : choix === zone ? "serie choisie" : "serie effacee"}>
                    <path d={s.map((r, i) => `${i ? "L" : "M"}${x(r.t).toFixed(1)} ${y(r.valeur).toFixed(1)}`).join("")} />
                    {s.map((r) => <circle key={r.t} cx={x(r.t)} cy={y(r.valeur)} r={r === vise ? 7 : 4} fill={`var(--pm-${niveauPm(r.valeur)})`} />)}
                  </g>
                );
              })}
            </g>
          </g>
          {etiquettes.map((e) => (
            <text key={e.zone} className={choix && choix !== e.zone ? "bout effacee" : "bout"} x={droite + 14} y={e.y + 5}>
              {l > 620 ? e.zone : e.zone.replace("Sousse ", "")}
            </text>
          ))}
        </svg>
      )}
      <p className="lecture">
        {vise
          ? <><strong>{pm25(vise.valeur)}</strong> à {heure(new Date(vise.t).toISOString(), fuseau)}, capteur {numeroCapteur(vise.capteur)}, {vise.zone}.</>
          : <span className="note">En µg/m³, une ligne par sonde, un relevé par minute. {releves.length ? "Survolez ou touchez un point pour le lire." : "Le premier relevé arrive dans quelques secondes."}</span>}
      </p>
    </div>
  );
}
