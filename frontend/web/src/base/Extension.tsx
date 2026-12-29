import { useEffect, useRef, useState } from "react";
import { Sql } from "../blocs/Preuves";
import { ANALYSES, type Ajout, REGLES, VIE, VOLUME } from "./extension";
import { definition } from "./modele";

const TOUS = [...REGLES, ...ANALYSES, ...VIE];

/** « ?analyse=priorite » ouvre directement l'analyse correspondante du tableau de bord. */
const demandee = () => {
  const cle = new URLSearchParams(location.search).get("analyse");
  return cle ? TOUS.findIndex((a) => a.source === cle) : -1;
};

export function Extension({ sql }: { sql: string }) {
  const [rang, setRang] = useState(() => Math.max(0, demandee()));
  const racine = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (demandee() >= 0) racine.current!.closest("section")!.scrollIntoView();
  }, []);
  const vie = definition(sql, "v_chaleur") != null;
  const a = TOUS[rang]!;
  const liste = (titre: string, ajouts: Ajout[], debut: number) => (
    <div>
      <h3>{titre}</h3>
      <ul>
        {ajouts.map((x, i) => (
          <li key={x.titre}>
            <button aria-pressed={debut + i === rang} onClick={() => setRang(debut + i)}>{x.titre}</button>
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <div className="refus extension" ref={racine}>
      <div className="listes">
        {liste("Règles ajoutées", REGLES, 0)}
        {liste("Analyses ajoutées", ANALYSES, REGLES.length)}
        {vie && liste("Questions des habitants", VIE, REGLES.length + ANALYSES.length)}
      </div>
      <div className="console" key={rang}>
        <p className="technique">{a.technique}</p>
        <p className="explication">{a.texte}</p>
        <Sql texte={a.objets.map((o) => definition(sql, o)).filter(Boolean).join("\n\n")} />
      </div>
    </div>
  );
}

/** Le même besoin sur une base de la taille d'une vraie ville. */
export function Volume() {
  const max = VOLUME[0]!.ms;
  return (
    <div className="volume">
      <h3>Et avec 5,26 millions de relevés ?</h3>
      <p>
        150 sondes simulées pendant un an. La moyenne par zone sur 24 h passe de 292 à 2,1 ms. L’index BRIN, presque aussi
        rapide, est 8 000 fois plus petit : ce serait le choix si l’espace devenait critique.
      </p>
      <ul>
        {VOLUME.map((v) => (
          <li key={v.acces}>
            <span className="nom">{v.acces}<span className="note">{v.taille}</span></span>
            <span className="piste"><span className="barre" style={{ width: `${(100 * v.ms) / max}%` }} /></span>
            <span className="valeur">{v.ms.toLocaleString("fr-FR", { minimumFractionDigits: 1 })} ms</span>
          </li>
        ))}
      </ul>
      <p className="note">Médianes de 7 passages, cache chaud, PostgreSQL 18.7 : docs/performance/volume.txt.</p>
    </div>
  );
}
