import { decimal, kgCo2 } from "../format";
import type { Citoyen, Trajet } from "../types";

export function Citoyens({ lignes }: { lignes: Citoyen[] }) {
  const max = Math.max(...lignes.map((c) => c.score_engagement), 1);
  // Même score, même rang : l'ordre de la vue reste celui de l'identifiant.
  const rang = (c: Citoyen) => lignes.findIndex((l) => l.score_engagement === c.score_engagement) + 1;
  return (
    <ol className="citoyens">
      {lignes.map((c) => (
        <li key={c.id_citoyen}>
          <span className="rang">{rang(c)}</span>
          <span className="nom">{c.nom}</span>
          <span className="valeur">{decimal(c.score_engagement)}</span>
          <span className="piste"><i style={{ width: `${(100 * c.score_engagement) / max}%` }} /></span>
        </li>
      ))}
    </ol>
  );
}

/** Chaque ligne est un trajet : sa longueur est proportionnelle au CO₂ économisé. */
export function Trajets({ lignes }: { lignes: Trajet[] }) {
  const max = Math.max(...lignes.map((t) => t.economie_co2_kg), 1);
  return (
    <ol className="trajets">
      {lignes.map((t) => (
        <li key={t.id_trajet}>
          <span className="nom">
            {t.origine} <span aria-hidden="true">→</span>
            <span className="masque"> vers </span> {t.destination}
          </span>
          <span className="valeur">{kgCo2(t.economie_co2_kg)}</span>
          <span className="piste"><i style={{ width: `${(100 * t.economie_co2_kg) / max}%` }} /></span>
          <span className="note">Véhicule {t.plaque}, trajet n° {t.id_trajet}</span>
        </li>
      ))}
    </ol>
  );
}
