import { mois, pluriel, solde, tnd } from "../format";
import type { Cout } from "../types";

/** Deux barres par mois sur une même échelle : ce qu'on dépense, ce qu'on estime économiser. */
export function Couts({ lignes }: { lignes: Cout[] }) {
  const max = Math.max(...lignes.flatMap((m) => [m.cout_predictif_tnd, m.economie_estimee_tnd]), 1);
  return (
    <>
      <div className="tete-couts">
        <ul className="legende">
          <li><i className="cle-cout" />Coût des interventions prédictives</li>
          <li><i className="cle-economie" />Économie estimée</li>
        </ul>
        <span className="note" aria-hidden="true">Solde estimé</span>
      </div>
      <ul className="couts">
        {lignes.map((m) => (
          <li key={m.mois}>
            <span className="nom">
              {mois(m.mois)}
              <span className="note">{pluriel(m.nb_predictives, "prédictive")}</span>
            </span>
            <span className="paires">
              <span className="paire">
                <i className="cout" style={{ width: `${(76 * m.cout_predictif_tnd) / max}%` }} />
                {tnd(m.cout_predictif_tnd)}
              </span>
              <span className="paire">
                <i className="economie" style={{ width: `${(76 * m.economie_estimee_tnd) / max}%` }} />
                {tnd(m.economie_estimee_tnd)}
              </span>
            </span>
            <span className="solde valeur">
              <span className="masque">Solde estimé </span>
              {solde(m.solde_tnd)}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
