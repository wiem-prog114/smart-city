/** Blocs de l'extension « pilotage » : affichés seulement si elle est chargée. */
import { useState } from "react";
import { niveauPm } from "../carte/rendu";
import { dateHeure, motifs, numeroCapteur, pluriel, pm25 } from "../format";
import { useGlissement } from "../mouvement";
import type { Episode, Priorite } from "../types";

const JOUR = 86_400_000;

/** Frise des 7 derniers jours : une barre par épisode au-dessus du seuil. */
export function Episodes({ lignes, zones, maintenant, fuseau }: {
  lignes: Episode[];
  zones: string[];
  maintenant: string;
  fuseau: string;
}) {
  const [vise, setVise] = useState<Episode | null>(null);
  const fin = Date.parse(maintenant);
  const debut = fin - 7 * JOUR;
  const position = (t: number) => (100 * (Math.min(fin, Math.max(debut, t)) - debut)) / (7 * JOUR);
  // Minuits de Tunis : UTC+1 toute l'année.
  const premier = Math.ceil((debut + 3_600_000) / JOUR) * JOUR - 3_600_000;
  const minuits = Array.from({ length: 7 }, (_, i) => premier + i * JOUR);
  return (
    <div className="episodes">
      <ul onPointerLeave={() => setVise(null)}>
        {zones.map((z) => {
          const siens = lignes.filter((e) => e.arrondissement === z);
          const heures = siens.reduce((n, e) => n + e.duree_h, 0);
          return (
            <li key={z}>
              <span className="nom">{z}</span>
              <span className="frise">
                {minuits.map((m) => <i key={m} className="minuit" style={{ left: `${position(m)}%` }} />)}
                {siens.map((e) => (
                  <button
                    key={e.debut}
                    style={{
                      left: `${position(Date.parse(e.debut))}%`,
                      width: `${position(Date.parse(e.fin)) - position(Date.parse(e.debut))}%`,
                      background: `var(--pm-${niveauPm(e.pm25_moyen)})`,
                    }}
                    aria-label={`${z}, ${e.duree_h} h à partir du ${dateHeure(e.debut, fuseau)}, moyenne ${pm25(e.pm25_moyen)}, pic ${pm25(e.pm25_pic)}`}
                    onPointerEnter={() => setVise(e)}
                    onFocus={() => setVise(e)}
                    onBlur={() => setVise(null)}
                    onClick={() => setVise(e)}
                  />
                ))}
              </span>
              <span className="valeur">{pluriel(heures, "heure")}</span>
            </li>
          );
        })}
        <li className="jours" aria-hidden="true">
          <span className="frise">
            {minuits.map((m) => (
              <span key={m} style={{ left: `${position(m)}%` }} hidden={position(m) > 93}>
                {new Date(m).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", timeZone: fuseau })}
              </span>
            ))}
          </span>
        </li>
      </ul>
      <p className="lecture" role="status">
        {vise ? (
          <>
            <strong>{vise.arrondissement}, {vise.duree_h} h</strong> à partir du {dateHeure(vise.debut, fuseau)} : moyenne {pm25(vise.pm25_moyen)}, pic {pm25(vise.pm25_pic)}.
          </>
        ) : (
          <span className="note">Survolez ou touchez un épisode pour le lire.</span>
        )}
      </p>
    </div>
  );
}

const APERCU = 6;

/** Les quatre parts du score, dans l'ordre de la barre, avec leur maximum. */
const PARTS = [
  ["points_etat", "État du capteur", 40],
  ["points_visite", "Temps sans visite", 25],
  ["points_pannes", "Pannes récentes", 20],
  ["points_ecarts", "Relevés isolés", 15],
] as const;

export function Visites({ lignes }: { lignes: Priorite[] }) {
  const liste = useGlissement<HTMLOListElement>();
  const [tout, setTout] = useState(false);
  return (
    <>
      <ul className="legende parts">
        {PARTS.map(([cle, nom, max]) => <li key={cle}><i className={cle} />{nom}, sur {max}</li>)}
      </ul>
      <ol ref={liste} className="classement visites">
        {(tout ? lignes : lignes.slice(0, APERCU)).map((c, i) => (
          <li key={c.uuid_capteur} data-cle={c.uuid_capteur}>
            <span className="rang">{i + 1}</span>
            <span className="nom">Capteur {numeroCapteur(c.uuid_capteur)}<span className="note">{c.type}, {c.arrondissement}</span></span>
            <span className="valeur">{c.score}<span className="note"> / 100</span></span>
            <span className="piste" role="img" aria-label={PARTS.map(([cle, nom, max]) => `${nom} : ${c[cle]} sur ${max}`).join(", ")}>
              {PARTS.map(([cle, nom, max]) => c[cle] > 0 && (
                <i key={cle} className={cle} style={{ width: `${c[cle]}%` }} title={`${nom} : ${c[cle]} sur ${max}`} />
              ))}
            </span>
            <span className="note motifs">{motifs(c.motifs)}</span>
          </li>
        ))}
      </ol>
      {lignes.length > APERCU && (
        <button className="lien" onClick={() => setTout(!tout)}>{tout ? "Réduire la liste" : `Voir les ${lignes.length} capteurs`}</button>
      )}
    </>
  );
}
