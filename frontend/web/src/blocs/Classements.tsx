import { kgCo2, score } from "../format";
import { useGlissement } from "../mouvement";
import type { Citoyen, Trajet } from "../types";

/** Même valeur, même rang : l'ordre affiché reste celui de la vue. */
const rang = <L,>(lignes: L[], cle: keyof L, ligne: L) => lignes.findIndex((l) => l[cle] === ligne[cle]) + 1;

export function Citoyens({ lignes }: { lignes: Citoyen[] }) {
  const max = Math.max(...lignes.map((c) => c.score_engagement), 1);
  return (
    <ol className="classement citoyens">
      {lignes.map((c) => (
        <li key={c.id_citoyen}>
          <span className="rang">{rang(lignes, "score_engagement", c)}</span>
          <span className="nom">{c.nom}</span>
          <span className="valeur">{score(c.score_engagement)}</span>
          <span className="piste"><i style={{ width: `${(100 * c.score_engagement) / max}%` }} /></span>
        </li>
      ))}
    </ol>
  );
}

/** Chaque ligne est un trajet : sa longueur est proportionnelle au CO₂ économisé. */
export function Trajets({ lignes }: { lignes: Trajet[] }) {
  const max = Math.max(...lignes.map((t) => t.economie_co2_kg), 1);
  const liste = useGlissement<HTMLOListElement>();
  return (
    <ol ref={liste} className="classement trajets">
      {lignes.map((t) => (
        <li key={t.id_trajet} data-cle={t.id_trajet}>
          <span className="rang">{rang(lignes, "economie_co2_kg", t)}</span>
          <span className="nom">
            {t.origine} <span aria-hidden="true">→</span>
            <span className="masque"> vers </span> {t.destination}{" "}
            <span className="note">{t.plaque}</span>
          </span>
          <span className="valeur">{kgCo2(t.economie_co2_kg)}</span>
          <span className="piste"><i style={{ width: `${(100 * t.economie_co2_kg) / max}%` }} /></span>
        </li>
      ))}
    </ol>
  );
}
