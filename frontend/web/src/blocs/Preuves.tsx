import { useEffect, useRef, useState } from "react";
import { entier, pluriel, VIDE } from "../format";
import { type Colonne, DESCRIPTIONS } from "../sources";
import type { Cle, CleSource, Source, Tableau } from "../types";

const source = (d: Tableau, cle: Cle) =>
  (cle in d.sources ? d.sources[cle as CleSource] : d.pilotage![cle as keyof NonNullable<Tableau["pilotage"]>]) as Source<unknown>;

const MOTS =
  /\b(SELECT|FROM|WHERE|WITH|AS|AND|OR|JOIN|LEFT|CROSS|LATERAL|ON|USING|GROUP BY|ORDER BY|WITHIN GROUP|FILTER|INTERVAL|AT TIME ZONE|IS NULL|NULLS FIRST|DESC|CASE|WHEN|THEN|ELSE|END)\b/gi;

export function Sql({ texte }: { texte: string }) {
  const [copie, setCopie] = useState(false);
  const copier = async () => {
    await navigator.clipboard.writeText(texte);
    setCopie(true);
    setTimeout(() => setCopie(false), 2000);
  };
  // Avec un groupe capturant, split place les mots-clés aux rangs impairs.
  return (
    <div className="sql">
      <button onClick={copier}>{copie ? "Copié" : "Copier"}</button>
      <pre tabIndex={0} aria-label="Requête SQL" className={texte.includes("\n") ? undefined : "courte"}>
        <code>{texte.split(MOTS).map((m, i) => (i % 2 ? <b key={i}>{m}</b> : m))}</code>
      </pre>
    </div>
  );
}

function Table({ cle, d }: { cle: Cle; d: Tableau }) {
  const { colonnes, titre } = DESCRIPTIONS[cle];
  const lignes = source(d, cle).lignes as Record<string, unknown>[];
  if (!lignes.length) return <p className="vide">Aucune ligne.</p>;
  const cellule = (c: Colonne<never>, v: unknown) =>
    c.texte ? c.texte(v as never, d.fuseau) : typeof v === "number" ? v.toLocaleString("fr-FR", { maximumFractionDigits: 6 }) : String(v ?? VIDE);
  return (
    <div className="defile" tabIndex={0} role="region" aria-label={`Table : ${titre}`}>
      <table>
        <thead>
          <tr>
            {(colonnes as Colonne<never>[]).map((c) => (
              <th key={c.cle} className={c.nombre ? "nombre" : undefined} scope="col">
                {c.titre}
                <code>{c.cle}</code>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lignes.map((l, i) => (
            <tr key={i}>
              {(colonnes as Colonne<never>[]).map((c) => (
                <td key={c.cle} className={c.nombre ? "nombre" : undefined}>
                  {cellule(c, l[c.cle])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Volet « Données et SQL » : d'où vient chaque chiffre, requête et lignes à l'appui. */
interface Props {
  cles: Cle[];
  d: Tableau;
  fermer: () => void;
  /** Ouvre l'explication pas à pas dans la page « Base de données ». */
  expliquer: (cle: Cle) => void;
}

export function Preuves({ cles, d, fermer, expliquer }: Props) {
  const boite = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const b = boite.current!;
    b.showModal();
    return () => b.close();
  }, []);
  return (
    <dialog
      ref={boite}
      className="preuves"
      aria-label="Données et SQL"
      onCancel={(e) => {
        e.preventDefault();
        fermer();
      }}
      onClick={(e) => e.target === boite.current && fermer()}
    >
      <div className="preuves-corps">
        <div className="preuves-tete">
          <span>Données et SQL</span>
          <button onClick={fermer}>Fermer</button>
        </div>
        {cles.map((cle) => {
          const s = source(d, cle);
          const { titre, origine, regle } = DESCRIPTIONS[cle];
          return (
            <section key={cle}>
              <h2>{titre}</h2>
              <p className="origine">
                <code>{origine}</code>
                <span>
                  {pluriel(s.lignes.length, "ligne")} en {entier(Math.max(1, s.duree_ms))} ms
                </span>
              </p>
              <p>{regle}</p>
              <button className="principal" onClick={() => expliquer(cle)}>{cle in d.sources ? "Suivre cette requête pas à pas" : "Voir comment elle est écrite"}</button>
              <Table cle={cle} d={d} />
              <Sql texte={s.sql} />
            </section>
          );
        })}
      </div>
    </dialog>
  );
}
