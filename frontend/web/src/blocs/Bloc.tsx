import type { ReactNode } from "react";
import type { CleSource } from "../types";

export type Prouver = (cles: CleSource[]) => void;

interface Props {
  id?: string;
  titre: string;
  /** Ce que la figure montre, en une phrase tirée des données. */
  constat?: ReactNode;
  note?: ReactNode;
  sources: CleSource[];
  prouver: Prouver;
  className?: string;
  children: ReactNode;
}

export function BoutonPreuves({ titre, sources, prouver }: Pick<Props, "titre" | "sources" | "prouver">) {
  return (
    <button className="lien" onClick={() => prouver(sources)} aria-label={`Données et SQL : ${titre}`}>
      Données et SQL
    </button>
  );
}

export function Bloc({ id, titre, constat, note, sources, prouver, className = "", children }: Props) {
  return (
    <section id={id} className={`bloc ${className}`}>
      <header>
        <h2>{titre}</h2>
        {constat && <p className="constat">{constat}</p>}
        {note && <p className="note">{note}</p>}
        <BoutonPreuves titre={titre} sources={sources} prouver={prouver} />
      </header>
      <div className="figure">{children}</div>
    </section>
  );
}

export const Vide = ({ children }: { children: ReactNode }) => <p className="vide">{children}</p>;
