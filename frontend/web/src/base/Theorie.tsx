import { useState } from "react";
import type { Modele } from "./modele";
import type { Selection } from "./Schema";
import { ANOMALIES, FORMES, INDEX, PERFORMANCE, VARIANTES } from "./textes";

export function Normalisation({ choisir }: { choisir: (s: Selection) => void }) {
  const [rang, setRang] = useState(2);
  const a = ANOMALIES[rang]!;
  return (
    <>
      <div className="anomalies">
        <div role="group" aria-label="Si l’on conservait">
          <p className="note">Si l’on conservait…</p>
          {ANOMALIES.map((x, i) => (
            <button key={x.si} aria-pressed={i === rang} onClick={() => setRang(i)}>{x.si}</button>
          ))}
        </div>
        <div aria-live="polite" className="consequence">
          <p className="anomalie">{a.alors}</p>
          <p><strong>Choix retenu.</strong> {a.choix}</p>
          <p className="tables-citees">
            {a.tables.map((t) => (
              <button key={t} onClick={() => choisir({ genre: "table", nom: t })}>{t}</button>
            ))}
          </p>
        </div>
      </div>
      <ol className="formes">
        {FORMES.map((f) => (
          <li key={f.nom}>
            <h3>{f.nom}</h3>
            <p><strong>{f.regle}</strong></p>
            <p className="note">{f.preuve}</p>
          </li>
        ))}
      </ol>
      <h3>Deux dépendances écartées, et pourquoi</h3>
      <dl className="variantes">
        {VARIANTES.map((v) => (
          <div key={v.df}>
            <dt><code>{v.df}</code></dt>
            <dd>{v.pourquoi}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

const Blocs = ({ n, total }: { n: number; total: number }) => (
  <span className="blocs" role="img" aria-label={`${n} blocs lus`}>
    {Array.from({ length: total }, (_, i) => <i key={i} className={i < n ? "lu-bloc" : undefined} />)}
  </span>
);

export function Performance({ modele }: { modele: Modele }) {
  const [apres, setApres] = useState(true);
  return (
    <>
      <div className="bascule" role="group" aria-label="Mesure">
        <button aria-pressed={!apres} onClick={() => setApres(false)}>Sans index</button>
        <button aria-pressed={apres} onClick={() => setApres(true)}>Avec index</button>
      </div>
      <ul className="performance">
        {PERFORMANCE.map((q) => {
          const m = apres ? q.apres : q.avant;
          return (
            <li key={q.nom}>
              <span className="nom">{q.nom}</span>
              <Blocs n={m.blocs} total={q.avant.blocs} />
              <span className="valeur">{m.blocs} blocs</span>
              <span className="note">{m.ms.toLocaleString("fr-FR")} ms</span>
            </li>
          );
        })}
      </ul>
      <p className="note">
        Un carré est un bloc de 8 Ko lu en mémoire. Mesures de Wiem sur PostgreSQL 18.2 : plans archivés dans
        docs/performance, temps médians de cinq passages. À cette échelle, le temps dépend surtout du poste ; le nombre
        de blocs, lui, montre le travail évité.
      </p>
      <dl className="index">
        {modele.index.map((i) => (
          <div key={i.nom}>
            <dt><code>{i.nom}</code></dt>
            <dd>
              <p>{INDEX[i.nom]!.pourquoi}</p>
              <p className="note">{INDEX[i.nom]!.bilan}</p>
              <pre className="courte" tabIndex={0} aria-label={`Création de ${i.nom}`}><code>{i.sql}</code></pre>
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}
