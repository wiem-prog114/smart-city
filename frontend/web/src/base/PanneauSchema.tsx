import { DESCRIPTIONS } from "../sources";
import type { CleSource } from "../types";
import { type Modele, tablesLues } from "./modele";
import type { Selection } from "./Schema";
import { ASSOCIATIONS, CONTRAINTES, REQUETES, TABLES } from "./textes";

interface Props {
  modele: Modele;
  selection: Selection;
  choisir: (s: Selection) => void;
  relationnel: boolean;
}

/** Texte SQL d'une requête expliquée : une vue de 04_views.sql ou une analyse de 07. */
export function sqlDe(modele: Modele, cle: CleSource): string {
  const { objet } = REQUETES[cle];
  return typeof objet === "number" ? modele.analyses[objet]! : modele.vues.find((v) => v.nom === objet)!.sql;
}

export function PanneauSchema({ modele, selection, choisir, relationnel }: Props) {
  if (selection?.genre === "table") return <DetailTable {...{ modele, choisir }} nom={selection.nom} />;
  if (selection?.genre === "lien") return <DetailLien {...{ choisir }} nom={selection.nom} />;
  const cles = modele.tables.reduce((n, t) => n + t.colonnes.filter((c) => c.reference).length, 0);
  return (
    <>
      <h1>{relationnel ? `${modele.tables.length} relations, ${cles} clés étrangères` : "Douze entités, dix associations"}</h1>
      <p className="constat">
        {relationnel
          ? "Chaque flèche part d’une clé étrangère et mène à la clé primaire qu’elle désigne. Toutes les relations sont en FNBC."
          : "La cardinalité se lit du côté de l’entité : 0:n près de Capteur signifie qu’il peut produire zéro, une ou plusieurs mesures."}
      </p>
      <p className="note">
        {relationnel
          ? "Touchez une table pour voir ses colonnes, ses dépendances et ses règles. Touchez une flèche pour savoir d’où elle vient."
          : "Passez au schéma relationnel pour voir les associations 1:1 devenir des clés étrangères, et les associations n:n devenir des tables."}
      </p>
      <h2>Suivre une requête</h2>
      <ul className="liste-requetes">
        {(Object.keys(REQUETES) as CleSource[]).map((cle) => (
          <li key={cle}>
            <button onClick={() => choisir({ genre: "requete", nom: cle })}>{REQUETES[cle].question}</button>
          </li>
        ))}
      </ul>
    </>
  );
}

function Retour({ choisir }: { choisir: Props["choisir"] }) {
  return <button className="lien" onClick={() => choisir(null)}>Tout le schéma</button>;
}

function DetailTable({ modele, nom, choisir }: Pick<Props, "modele" | "choisir"> & { nom: string }) {
  const t = modele.tables.find((x) => x.nom === nom)!;
  const texte = TABLES[nom]!;
  const cle = t.colonnes.filter((c) => c.cle);
  const autres = t.colonnes.filter((c) => !c.cle);
  const regles = modele.contraintes.filter((c) => c.table === nom);
  const lectures = (Object.keys(REQUETES) as CleSource[]).filter((r) => tablesLues(sqlDe(modele, r), modele.tables).includes(nom));
  return (
    <>
      <Retour choisir={choisir} />
      <h1 className="nom-relation">{nom}</h1>
      <p className="constat">{texte.role}</p>

      <h2>Colonnes</h2>
      <table className="colonnes">
        <tbody>
          {t.colonnes.map((c) => (
            <tr key={c.nom}>
              <th scope="row" className={c.cle ? "cle-primaire" : undefined}>
                {c.reference ? "#" : ""}{c.nom}
              </th>
              <td>
                {c.reference ? (
                  <button className="lien" onClick={() => choisir({ genre: "table", nom: c.reference! })}>
                    vers {c.reference}
                  </button>
                ) : (
                  c.type
                )}
              </td>
              <td>{!c.obligatoire && "facultatif"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">Souligné : clé primaire. # : clé étrangère.</p>

      <h2>Dépendances fonctionnelles</h2>
      <p className="df">
        <b>{cle.map((c) => c.nom).join(", ")}</b>
        {autres.length ? <> → {autres.map((c) => c.nom).join(", ")}</> : " : la clé est toute la relation"}
      </p>
      <p>{texte.forme}</p>

      {regles.length > 0 && (
        <>
          <h2>Règles vérifiées à chaque écriture</h2>
          <dl className="regles-table">
            {regles.map((r) => (
              <div key={r.nom}>
                <dt>{CONTRAINTES[r.nom]}</dt>
                <dd><code>{r.condition}</code></dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {lectures.length > 0 && (
        <>
          <h2>Lue par</h2>
          <ul className="liste-requetes">
            {lectures.map((r) => (
              <li key={r}>
                <button onClick={() => choisir({ genre: "requete", nom: r })}>{DESCRIPTIONS[r].titre}</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function DetailLien({ nom, choisir }: Pick<Props, "choisir"> & { nom: string }) {
  const a = ASSOCIATIONS[nom]!;
  return (
    <>
      <Retour choisir={choisir} />
      <h1>{a.nom}</h1>
      <dl className="roles">
        {[a.a, a.b].map(([table, cardinalite, pourquoi]) => (
          <div key={table}>
            <dt>
              <button className="lien" onClick={() => choisir({ genre: "table", nom: table })}>{TABLES[table]!.entite}</button>
              <b>{cardinalite}</b>
            </dt>
            <dd>{pourquoi}</dd>
          </div>
        ))}
      </dl>
      <h2>Dans le schéma relationnel</h2>
      <p>{a.devient}</p>
    </>
  );
}
