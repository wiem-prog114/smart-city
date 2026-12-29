import { entier, pluriel, pm25, taux, tnd } from "../format";
import { Nombre } from "../mouvement";
import type { Tableau } from "../types";

/** Les quatre indicateurs de la ville entière ; le filtre par arrondissement ne les change pas. */
export function Indicateurs({ d }: { d: Tableau }) {
  const predictif = d.sources.predictif.lignes[0];
  const pire = d.sources.zones.lignes[0];
  const dispo = d.sources.dispo.lignes;
  const actifs = dispo.reduce((s, a) => s + a.actifs, 0);
  const total = dispo.reduce((s, a) => s + a.total, 0);
  const valeurs: [string, number | null | undefined, typeof entier, string][] = [
    ["Interventions prédictives du mois", predictif?.nb_interventions, entier, "Depuis le début du mois"],
    ["Économie estimée du mois", predictif?.economie_tnd, tnd, "Estimation, pas une économie constatée"],
    ["Disponibilité globale", d.taux_global, taux, total ? `${entier(actifs)} actifs sur ${pluriel(total, "capteur")}` : "Aucun capteur"],
    ["Zone la plus polluée (24 h)", pire?.pm25_moyen, pm25, pire?.arrondissement ?? "Aucune mesure récente"],
  ];
  return (
    <dl className="indicateurs" aria-label="Indicateurs de toute la ville">
      {valeurs.map(([titre, valeur, format, detail]) => (
        <div key={titre}>
          <dt>{titre}</dt>
          <dd className="valeur"><Nombre {...{ valeur, format }} /></dd>
          <dd className="note">{detail}</dd>
        </div>
      ))}
    </dl>
  );
}
