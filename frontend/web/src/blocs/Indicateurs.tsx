import { entier, pluriel, pm25, taux, tnd } from "../format";
import type { Tableau } from "../types";

/** Les quatre indicateurs de la ville entière ; le filtre par arrondissement ne les change pas. */
export function Indicateurs({ d }: { d: Tableau }) {
  const predictif = d.sources.predictif.lignes[0];
  const pire = d.sources.zones.lignes[0];
  const dispo = d.sources.dispo.lignes;
  const actifs = dispo.reduce((s, a) => s + a.actifs, 0);
  const total = dispo.reduce((s, a) => s + a.total, 0);
  const valeurs: [string, string, string][] = [
    ["Interventions prédictives du mois", entier(predictif?.nb_interventions), "Depuis le début du mois"],
    ["Économie estimée du mois", tnd(predictif?.economie_tnd), "Estimation, pas une économie constatée"],
    ["Disponibilité globale", taux(d.taux_global), total ? `${entier(actifs)} actifs sur ${pluriel(total, "capteur")}` : "Aucun capteur"],
    ["Zone la plus polluée (24 h)", pm25(pire?.pm25_moyen), pire?.arrondissement ?? "Aucune mesure récente"],
  ];
  return (
    <dl className="indicateurs" aria-label="Indicateurs de toute la ville">
      {valeurs.map(([titre, valeur, detail]) => (
        <div key={titre}>
          <dt>{titre}</dt>
          <dd className="valeur">{valeur}</dd>
          <dd className="note">{detail}</dd>
        </div>
      ))}
    </dl>
  );
}
