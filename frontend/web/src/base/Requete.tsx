import { useEffect, useRef } from "react";
import { DESCRIPTIONS } from "../sources";
import type { CleSource } from "../types";
import type { Etape } from "./textes";
import { REQUETES } from "./textes";

/** Découpe la requête autour des extraits expliqués ; les étapes gardent leur rang logique. */
export function segmenter(sql: string, etapes: Etape[]) {
  const reperes = etapes
    .map((e, i) => ({ i, debut: sql.indexOf(e.extrait), fin: sql.indexOf(e.extrait) + e.extrait.length }))
    .filter((r) => r.debut >= 0)
    .sort((a, b) => a.debut - b.debut);
  const segments: { texte: string; etape: number | null }[] = [];
  let ici = 0;
  for (const r of reperes) {
    if (r.debut < ici) continue;
    if (r.debut > ici) segments.push({ texte: sql.slice(ici, r.debut), etape: null });
    segments.push({ texte: sql.slice(r.debut, r.fin), etape: r.i });
    ici = r.fin;
  }
  if (ici < sql.length) segments.push({ texte: sql.slice(ici), etape: null });
  return segments;
}

interface Props {
  cle: CleSource;
  sql: string;
  etape: number;
  allerA: (etape: number) => void;
  fermer: () => void;
}

export function PanneauRequete({ cle, sql, etape, allerA, fermer }: Props) {
  const { question, etapes } = REQUETES[cle];
  const e = etapes[etape]!;
  const actif = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Dans le seul cadre de la requête : la page, elle, ne bouge pas.
    const cadre = actif.current?.closest("pre");
    if (cadre && actif.current) cadre.scrollTop = actif.current.offsetTop - cadre.clientHeight / 2;
  }, [etape, cle]);
  return (
    <>
      <button className="lien" onClick={fermer}>Tout le schéma</button>
      <h1 className="question">{question}</h1>
      <p className="origine"><code>{DESCRIPTIONS[cle].origine}</code></p>
      <pre className="pas-a-pas" tabIndex={0} aria-label="Requête expliquée">
        <code>
          {segmenter(sql, etapes).map((s, i) =>
            s.etape == null ? (
              s.texte
            ) : (
              <button
                key={i}
                ref={s.etape === etape ? actif : undefined}
                aria-pressed={s.etape === etape}
                aria-label={`Étape ${s.etape + 1} : ${etapes[s.etape]!.titre}`}
                onClick={() => allerA(s.etape!)}
              >
                {s.texte}
              </button>
            ),
          )}
        </code>
      </pre>
      <div className="etape" aria-live="polite">
        <h2><span>{etape + 1}/{etapes.length}</span> {e.titre}</h2>
        <p>{e.texte}</p>
      </div>
      <div className="avancer">
        <button onClick={() => allerA(etape - 1)} disabled={etape === 0}>Précédent</button>
        <button className="principal" onClick={() => (etape + 1 < etapes.length ? allerA(etape + 1) : allerA(0))}>
          {etape + 1 < etapes.length ? "Étape suivante" : "Recommencer"}
        </button>
      </div>
    </>
  );
}
