import type { Flux } from "../direct/flux";
import { useVersion } from "../direct/useDirect";
import { Vivant } from "../direct/Vivant";
import { decimal, entier } from "../format";

const GRANDEURS: { code: string; nom: string; unite: string; format: typeof entier }[] = [
  { code: "PM2.5", nom: "Air, PM2.5", unite: "µg/m³", format: decimal },
  { code: "TEMP", nom: "Température", unite: "°C", format: decimal },
  { code: "DEBIT", nom: "Voitures", unite: "par heure", format: entier },
  { code: "PIETONS", nom: "Piétons", unite: "par heure", format: entier },
  { code: "PUISS", nom: "Électricité", unite: "kW", format: decimal },
  { code: "REMPL", nom: "Poubelles", unite: "% plein", format: decimal },
  { code: "ECL", nom: "Éclairage", unite: "lx", format: entier },
];

/** Toutes les 3 secondes, la valeur du moment : par zone, ou capteur par capteur dans la zone choisie. */
export function Instants({ flux, choix, zones }: { flux: Flux; choix: string | null; zones: string[] }) {
  useVersion(flux);
  const siens = choix ? flux.instants.filter((i) => i.zone === choix) : flux.instants;
  const colonnes = GRANDEURS.filter((g) => siens.some((i) => i.grandeur === g.code));
  const lignes = choix ? [...new Set(siens.map((i) => i.capteur))].sort() : zones.filter((z) => siens.some((i) => i.zone === z));
  return (
    <section className="instants" aria-labelledby="instants">
      <header>
        <h2 id="instants">{choix ? `Chaque capteur de « ${choix} », en ce moment` : "Les capteurs, en ce moment"}</h2>
        <p className="note">
          <strong>Valeurs simulées, renouvelées toutes les 3 secondes.</strong>{" "}
          {choix ? "Une ligne par capteur." : "Moyenne des capteurs de chaque zone ; choisissez une zone pour les voir un par un."} La base garde un relevé par minute.
        </p>
      </header>
      {lignes.length ? (
        <div className="defile" tabIndex={0} role="group" aria-label="Valeurs du moment">
          <table>
            <thead>
              <tr>
                <th scope="col">{choix ? "Capteur" : "Zone"}</th>
                {colonnes.map((g) => <th key={g.code} scope="col">{g.nom}<small>{g.unite}</small></th>)}
              </tr>
            </thead>
            <tbody>
              {lignes.map((l) => (
                <tr key={l}>
                  <th scope="row">{l}</th>
                  {colonnes.map((g) => {
                    const i = choix ? siens.find((x) => x.capteur === l && x.grandeur === g.code) : flux.instant(l, g.code);
                    return <td key={g.code}>{i ? <Vivant instant={i} tour={flux.tour} format={g.format} /> : <span className="absent">{choix ? "" : "—"}</span>}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="note">Les premières valeurs arrivent dans quelques secondes.</p>}
    </section>
  );
}
