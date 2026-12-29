import { useState } from "react";
import type { Modele } from "./modele";
import { CONTRAINTES, DECLENCHEURS } from "./textes";

const ERREURS: Record<string, string> = {
  "23514": "check_violation",
  "23505": "unique_violation",
  "23503": "foreign_key_violation",
};

/** Une espace après chaque virgule, hors des chaînes, pour que la commande se replie bien. */
const aerer = (sql: string) => sql.replace(/'[^']*'|,(?=\S)/g, (m) => (m === "," ? ", " : m));

/** Les écritures invalides de sql/tests.sql, avec la réponse que le test exige. */
export function Refus({ modele }: { modele: Modele }) {
  const [rang, setRang] = useState(0);
  const essai = modele.refus[rang]!;
  return (
    <div className="refus">
      <ul>
        {modele.refus.map((r, i) => (
          <li key={r.cas}>
            <button aria-pressed={i === rang} onClick={() => setRang(i)}>
              {r.cas.charAt(0).toUpperCase() + r.cas.slice(1).replaceAll("'", "’")}
            </button>
          </li>
        ))}
      </ul>
      <div className="console" aria-live="polite" key={rang}>
        <p className="note">Écriture tentée</p>
        <pre className="courte"><code>{aerer(essai.commande)};</code></pre>
        <p className="note">Réponse de PostgreSQL</p>
        <p className="rejet">
          <strong>Écriture refusée</strong>
          <code>{essai.etat} {ERREURS[essai.etat]}</code>
          <code>{essai.contrainte}</code>
        </p>
        <p className="explication">{CONTRAINTES[essai.contrainte]}</p>
      </div>
    </div>
  );
}

const TECHNICIENS = ["T01", "T02", "T03"];

/** Même décision que verifier_equipe() dans sql/02_constraints.sql, dans le même ordre. */
export function verdict(validateur: string, intervenants: string[]): string | null {
  if (!intervenants.length) return "intervention_equipe_non_vide";
  if (intervenants.includes(validateur)) return "intervention_roles_distincts";
  return null;
}

export function Equipe({ modele }: { modele: Modele }) {
  const [validateur, setValidateur] = useState("T03");
  const [intervenants, setIntervenants] = useState<string[]>(["T01"]);
  const erreur = verdict(validateur, intervenants);
  const basculer = (t: string) =>
    setIntervenants((l) => (l.includes(t) ? l.filter((x) => x !== t) : [...l, t].sort()));
  return (
    <div className="equipe">
      <div className="choix-equipe">
        <fieldset>
          <legend>Validateur (exactement un)</legend>
          {TECHNICIENS.map((t) => (
            <label key={t}>
              <input type="radio" name="validateur" checked={validateur === t} onChange={() => setValidateur(t)} />{t}
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend>Intervenants (au moins un)</legend>
          {TECHNICIENS.map((t) => (
            <label key={t}>
              <input type="checkbox" checked={intervenants.includes(t)} onChange={() => basculer(t)} />{t}
            </label>
          ))}
        </fieldset>
      </div>
      <ol className={`transaction ${erreur ? "annulee" : "validee"}`}>
        <li><code>BEGIN</code></li>
        <li>
          <code>INSERT INTO intervention</code>
          <span className="note">validateur {validateur}. Le contrôle est programmé, pas encore exécuté.</span>
        </li>
        {intervenants.map((t) => (
          <li key={t}>
            <code>INSERT INTO effectue</code>
            <span className="note">intervenant {t}. changement_equipe réécrit la fiche.</span>
          </li>
        ))}
        <li className="verdict" aria-live="polite">
          <code>COMMIT</code>
          <span className="note">equipe_valide s’exécute maintenant.</span>
          <strong>{erreur ? "Transaction annulée" : "Intervention enregistrée"}</strong>
          {erreur ? <><code>{erreur}</code><p>{CONTRAINTES[erreur]}</p></> : <p>Un validateur, et une équipe dont il ne fait pas partie.</p>}
        </li>
      </ol>
      <dl className="declencheurs">
        {modele.declencheurs.map((d) => (
          <div key={d.nom}>
            <dt><code>{d.nom}</code></dt>
            <dd>{DECLENCHEURS[d.nom]}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
