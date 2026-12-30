import { Nombre } from "../mouvement";
import type { Instant } from "./flux";

/** Un chiffre du moment : il glisse vers sa nouvelle valeur, s'éclaire et dit s'il monte ou descend. */
export function Vivant({ instant, tour, format }: { instant: Instant; tour: number; format: (v: number | null | undefined) => string }) {
  const [a, b] = [format(instant.avant), format(instant.valeur)];
  const sens = a === b ? "" : instant.valeur > instant.avant ? "monte" : "descend";
  return (
    <span className={`vif ${sens}`}>
      {sens && <i key={tour} aria-hidden="true" />}
      <span className="nombre"><Nombre valeur={instant.valeur} format={format} /></span>
      <span className="fleche" aria-hidden="true">{sens === "monte" ? "▲" : sens === "descend" ? "▼" : ""}</span>
    </span>
  );
}
