import { dateHeure, numeroCapteur, silence, taux } from "../format";
import type { Disponibilite, Muet } from "../types";

/** Un point par capteur : plein s'il est actif, vide sinon. */
export function Parc({ lignes }: { lignes: Disponibilite[] }) {
  return (
    <ul className="parc">
      {lignes.map((a) => (
        <li key={a.arrondissement}>
          <span className="nom">{a.arrondissement}</span>
          <span className="points" role="img" aria-label={`${a.actifs} actifs sur ${a.total}`}>
            {Array.from({ length: a.total }, (_, i) => (
              <i key={i} className={i < a.actifs ? "actif" : undefined} />
            ))}
          </span>
          <span className="valeur">{taux(a.taux_pct)}</span>
          <span className="note">{a.total ? `${a.actifs} sur ${a.total}` : "aucun capteur"}</span>
        </li>
      ))}
    </ul>
  );
}

export function Muets({ lignes, fuseau }: { lignes: Muet[]; fuseau: string }) {
  return (
    <ul className="muets">
      {lignes.map((c) => (
        <li key={c.uuid_capteur}>
          <span className="nom">Capteur {numeroCapteur(c.uuid_capteur)}</span>
          <span className="note">{c.type}</span>
          <span className="note">{c.arrondissement}</span>
          <span className="valeur">
            {silence(c.silence)}
            {c.dernier_releve && <span className="note">depuis le {dateHeure(c.dernier_releve, fuseau)}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
