import { useState } from "react";
import { decimal, entier, pm25, REPERE_OMS } from "../format";
import type { Heure } from "../types";
import { useLargeur } from "./useLargeur";

const H = 340;
const M = { haut: 16, droite: 12, bas: 34, gauche: 40 };

export function Profil({ heures }: { heures: Heure[] }) {
  const [ref, largeur] = useLargeur<HTMLDivElement>();
  const [actif, setActif] = useState<number | null>(null);
  const max = Math.ceil(Math.max(...heures.map((h) => h.pm25_p95), REPERE_OMS) / 10) * 10;
  const x = (h: number) => M.gauche + (h / 23) * (largeur - M.gauche - M.droite);
  const y = (v: number) => H - M.bas - (v / max) * (H - M.haut - M.bas);

  // Une heure sans relevé n'a pas de ligne : le tracé s'interrompt au lieu de l'enjamber.
  const suites = heures.reduce<Heure[][]>((s, h) => {
    const derniere = s.at(-1);
    if (derniere && derniere.at(-1)!.heure === h.heure - 1) derniere.push(h);
    else s.push([h]);
    return s;
  }, []);
  const ligne = (s: Heure[], v: (h: Heure) => number) => s.map((h) => `${x(h.heure).toFixed(1)},${y(v(h)).toFixed(1)}`);
  const pic = heures.reduce((a, b) => (b.pm25_moyen > a.pm25_moyen ? b : a));
  const vise = heures.find((h) => h.heure === actif);

  const viser = (clientX: number, cadre: DOMRect) => {
    const h = Math.round(((clientX - cadre.left - M.gauche) / (largeur - M.gauche - M.droite)) * 23);
    const proche = heures.reduce((a, b) => (Math.abs(b.heure - h) < Math.abs(a.heure - h) ? b : a));
    setActif(proche.heure);
  };
  const auClavier = (e: React.KeyboardEvent) => {
    const pas = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!pas) return;
    e.preventDefault();
    const i = heures.findIndex((h) => h.heure === actif);
    const suivant = i < 0 ? heures.indexOf(pic) : Math.min(heures.length - 1, Math.max(0, i + pas));
    setActif(heures[suivant]!.heure);
  };

  return (
    <div
      ref={ref}
      className="profil"
      tabIndex={0}
      role="group"
      aria-label={`Profil horaire du PM2.5, maximum à ${pic.heure} h. Flèches gauche et droite pour lire chaque heure.`}
      onPointerMove={(e) => viser(e.clientX, e.currentTarget.getBoundingClientRect())}
      onPointerDown={(e) => viser(e.clientX, e.currentTarget.getBoundingClientRect())}
      onPointerLeave={() => setActif(null)}
      onKeyDown={auClavier}
      onBlur={() => setActif(null)}
    >
      {largeur > 0 && (
        <svg width={largeur} height={H} aria-hidden="true">
          {Array.from({ length: largeur < 520 ? 4 : 8 }, (_, i) => i * (largeur < 520 ? 6 : 3)).map((h) => (
            <text key={h} className="axe" x={x(h)} y={H - 10} textAnchor="middle">{h} h</text>
          ))}
          {suites.map((s, i) => (
            <polygon
              key={i}
              className="etendue"
              points={[...ligne(s, (h) => h.pm25_p95), ...ligne(s, (h) => h.pm25_min).reverse()].join(" ")}
            />
          ))}
          {Array.from({ length: max / 10 + 1 }, (_, i) => i * 10).map((v) => (
            <g key={v}>
              <line className="grille" x1={M.gauche} x2={largeur - M.droite} y1={y(v)} y2={y(v)} />
              <text className="axe" x={M.gauche - 10} y={y(v) + 4} textAnchor="end">{v}</text>
            </g>
          ))}
          <line className="oms" x1={M.gauche} x2={largeur - M.droite} y1={y(REPERE_OMS)} y2={y(REPERE_OMS)} />
          {suites.map((s, i) => (
            <polyline key={i} className="moyenne" points={ligne(s, (h) => h.pm25_moyen).join(" ")} />
          ))}
          {!vise && (
            <g>
              <circle className="point" cx={x(pic.heure)} cy={y(pic.pm25_moyen)} r={5} />
              <text className="etiquette" x={x(pic.heure)} y={y(pic.pm25_moyen) - 14} textAnchor={pic.heure < 2 ? "start" : pic.heure > 21 ? "end" : "middle"}>
                {decimal(pic.pm25_moyen)} à {pic.heure} h
              </text>
            </g>
          )}
          {vise && (
            <g>
              <line className="viseur" x1={x(vise.heure)} x2={x(vise.heure)} y1={M.haut} y2={H - M.bas} />
              <circle className="point" cx={x(vise.heure)} cy={y(vise.pm25_moyen)} r={5} />
            </g>
          )}
        </svg>
      )}
      {vise && (
        <div className="bulle" role="status" style={{ left: Math.min(largeur - 236, Math.max(0, x(vise.heure) + (vise.heure > 13 ? -248 : 12))) }}>
          <strong>{pm25(vise.pm25_moyen)}</strong> en moyenne à {vise.heure} h
          <span>de {decimal(vise.pm25_min)} à {decimal(vise.pm25_p95)} (95e centile)</span>
          <span>maximum {decimal(vise.pm25_max)}, {entier(vise.nb_releves)} relevés</span>
        </div>
      )}
      <ul className="legende">
        <li><i className="cle-moyenne" />Moyenne</li>
        <li><i className="cle-etendue" />Du minimum au 95e centile</li>
        <li><i className="cle-oms" />Repère OMS, défini sur 24 h</li>
      </ul>
    </div>
  );
}
