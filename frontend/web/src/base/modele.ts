/**
 * Le schéma, lu dans les fichiers de sql/ : tables, colonnes, clés, contraintes,
 * déclencheurs, vues, index et tests. Rien n'est recopié à la main ici ;
 * textes.ts ne fait qu'expliquer ce que cette lecture trouve.
 */
export type FichiersSql = Record<
  "01_schema" | "02_constraints" | "04_views" | "06_indexes" | "07_analyses" | "tests",
  string
> &
  Partial<Record<"09_regles_avancees" | "10_analyses_avancees" | "11_vie_quotidienne", string>>;

export interface Colonne {
  nom: string;
  type: string;
  cle: boolean;
  obligatoire: boolean;
  reference: string | null;
}
export interface Table {
  nom: string;
  colonnes: Colonne[];
  sql: string;
}
export interface Contrainte {
  nom: string;
  table: string;
  condition: string;
}
export interface Objet {
  nom: string;
  sql: string;
}
export interface EcritureRefusee {
  cas: string;
  commande: string;
  etat: string;
  contrainte: string;
}
export interface Modele {
  tables: Table[];
  contraintes: Contrainte[];
  fonctions: Objet[];
  declencheurs: Objet[];
  vues: Objet[];
  index: Objet[];
  analyses: string[];
  refus: EcritureRefusee[];
  /** sql/09 et 10, sans commentaires ; null si le dépôt ne les contient pas. */
  extension: string | null;
}

const sansCommentaires = (sql: string) => sql.replace(/--.*$/gm, "").replace(/\n\s*\n/g, "\n");
const compacter = (texte: string) => texte.replace(/\s+/g, " ").trim();

/** Contenu de la parenthèse ouverte à `debut`, parenthèses imbriquées comprises. */
function entreParentheses(texte: string, debut: number): string {
  let niveau = 0;
  for (let i = debut; i < texte.length; i++) {
    if (texte[i] === "(") niveau++;
    else if (texte[i] === ")" && --niveau === 0) return texte.slice(debut + 1, i);
  }
  throw new Error("Parenthèse non fermée");
}

function decouper(corps: string): string[] {
  const morceaux: string[] = [];
  let niveau = 0;
  let courant = "";
  for (const c of corps) {
    if (c === "(") niveau++;
    if (c === ")") niveau--;
    if (c === "," && niveau === 0) {
      morceaux.push(compacter(courant));
      courant = "";
    } else courant += c;
  }
  return [...morceaux, compacter(courant)];
}

function lireTable(nom: string, corps: string, sql: string): Table {
  const elements = decouper(corps);
  const composee = elements.find((e) => e.startsWith("PRIMARY KEY"));
  const cle = composee ? entreParentheses(composee, composee.indexOf("(")).split(",").map((c) => c.trim()) : [];
  const colonnes = elements
    .filter((e) => e !== composee)
    .map((e) => {
      const m = /^(\w+) (.+?)(?= NOT NULL| PRIMARY KEY| REFERENCES|$)(.*)$/.exec(e)!;
      const [, colonne, type, reste] = m as unknown as [string, string, string, string];
      const estCle = cle.includes(colonne) || reste.includes("PRIMARY KEY");
      return {
        nom: colonne,
        type,
        cle: estCle,
        obligatoire: estCle || reste.includes("NOT NULL"),
        reference: /REFERENCES (\w+)/.exec(reste)?.[1] ?? null,
      };
    });
  return { nom, colonnes, sql };
}

export function lireModele(f: FichiersSql): Modele {
  const schema = sansCommentaires(f["01_schema"]);
  const regles = sansCommentaires(f["02_constraints"]);
  const vues = sansCommentaires(f["04_views"]);
  const index = sansCommentaires(f["06_indexes"]);

  const tables = [...schema.matchAll(/CREATE TABLE (\w+) \(([\s\S]*?)\n\);/g)].map((m) => lireTable(m[1]!, m[2]!, m[0]));

  const contraintes = [...regles.matchAll(/ALTER TABLE (\w+)([\s\S]*?);/g)].flatMap((m) =>
    [...m[2]!.matchAll(/ADD CONSTRAINT (\w+)\s+CHECK\s*\(/g)].map((c) => ({
      nom: c[1]!,
      table: m[1]!,
      condition: compacter(entreParentheses(m[2]!, c.index + c[0].length - 1)),
    })),
  );
  const objets = (texte: string, motif: RegExp): Objet[] =>
    [...texte.matchAll(motif)].map((m) => ({ nom: m[1]!, sql: m[0].trim() }));

  const extension = f["09_regles_avancees"] && f["10_analyses_avancees"];
  return {
    extension: extension ? sansCommentaires(`${f["09_regles_avancees"]}\n${extension}\n${f["11_vie_quotidienne"] ?? ""}`) : null,
    tables,
    contraintes,
    fonctions: objets(regles, /CREATE FUNCTION (\w+)[\s\S]*?\n\$\$;/g),
    declencheurs: objets(regles, /CREATE (?:CONSTRAINT )?TRIGGER (\w+)[\s\S]*?;/g),
    vues: objets(vues, /CREATE VIEW (\w+)[\s\S]*?;/g),
    index: objets(index, /CREATE INDEX (\w+)[\s\S]*?;/g),
    analyses: sansCommentaires(f["07_analyses"]).split(";").map((r) => r.trim()).filter(Boolean),
    refus: [
      ...f.tests.matchAll(
        /PERFORM pg_temp\.attendre_rejet\('([^']+)',\s*(?:\$q\$([\s\S]*?)\$q\$|'([^']*)'),\s*'(\w+)','(\w+)'\)/g,
      ),
    ].map((m) => ({ cas: m[1]!, commande: compacter(m[2] ?? m[3]!), etat: m[4]!, contrainte: m[5]! })),
  };
}

/** Définition d'un objet de l'extension : table, vue, déclencheur, fonction, index ou contrainte. */
export function definition(sql: string, nom: string): string | null {
  const debut = (motif: string) => sql.search(new RegExp(motif));
  const fonction = debut(`CREATE FUNCTION (?:(?:pilotage|vie|demo)\\.)?${nom}\\(`);
  if (fonction >= 0) return /^[\s\S]*?\$\$[\s\S]*?\$\$[^;]*;/.exec(sql.slice(fonction))![0];
  const objet = debut(`CREATE (?:TABLE|VIEW|INDEX|(?:CONSTRAINT )?TRIGGER) (?:(?:pilotage|vie|demo)\\.)?${nom}\\b`);
  const i = objet >= 0 ? objet : debut(`ALTER TABLE \\w+ ADD CONSTRAINT ${nom}\\b`);
  return i < 0 ? null : sql.slice(i, sql.indexOf(";", i) + 1);
}

/** Tables du modèle lues par une requête, dans l'ordre où elle les nomme. */
export const tablesLues = (sql: string, tables: Table[]) =>
  [...new Set([...sql.matchAll(/\b(?:FROM|JOIN)\s+(\w+)/g)].map((m) => m[1]!))].filter((n) =>
    tables.some((t) => t.nom === n),
  );
