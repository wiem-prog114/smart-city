import { useEffect, useRef, useState } from "react";
import type { Modele } from "./modele";
import { ASSOCIATIONS, type Domaine, TABLES } from "./textes";

export type Selection =
  | { genre: "table"; nom: string }
  | { genre: "lien"; nom: string }
  | { genre: "requete"; nom: string }
  | null;

/** Largeur d'une boîte : étroite pour laisser place aux associations, large pour lire les clés. */
const L_ENTITE = 146;
const L_TABLE = 190;
const H = 56;
const LARGEUR = 1048;
const HAUTEUR = 776;
const DUREE = 900;

/** Quartiers du schéma : contours réguliers, sans signification géographique. */
const QUARTIERS: [Domaine, number, number, number, number][] = [
  ["Capteurs et mesures", -24, 8, 1048, 304],
  ["Maintenance", -24, 324, 1048, 204],
  ["Citoyens", -24, 540, 1048, 108],
  ["Flotte municipale", -24, 660, 1048, 108],
];

const melanger = (a: number, b: number, t: number) => a + (b - a) * t;

/** Avancement 0 (entité-association) → 1 (relationnel), animé. */
function useProgres(cible: number) {
  const [p, setP] = useState(cible);
  const courant = useRef(cible);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      courant.current = cible;
      setP(cible);
      return;
    }
    const depart = courant.current;
    const t0 = performance.now();
    let image = requestAnimationFrame(function avancer(t) {
      const x = Math.min(1, Math.max(0, t - t0) / DUREE);
      const e = x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
      courant.current = melanger(depart, cible, e);
      setP(courant.current);
      if (x < 1) image = requestAnimationFrame(avancer);
    });
    return () => cancelAnimationFrame(image);
  }, [cible]);
  return p;
}

/** Point où la droite venant de (x, y) entre dans le cadre d'une table. */
function bord(table: { x: number; y: number }, L: number, x: number, y: number, marge = 0) {
  const dx = x - table.x;
  const dy = y - table.y;
  const t = Math.min((L / 2 + marge) / Math.abs(dx || 1e-6), (H / 2 + marge) / Math.abs(dy || 1e-6), 1);
  return { x: table.x + dx * t, y: table.y + dy * t };
}

/** Les noms longs passent à la ligne ; « Est localisé par », entre deux boîtes proches, sur trois. */
const FORMES: Record<string, { lignes: string[]; rx: number; ry: number }> = {
  installe: { lignes: ["Est installé", "dans"], rx: 43, ry: 25 },
  localise: { lignes: ["Est", "localisé", "par"], rx: 35, ry: 30 },
};

interface Props {
  modele: Modele;
  relationnel: boolean;
  selection: Selection;
  choisir: (s: Selection) => void;
  /** Tables et associations d'une requête suivie pas à pas. */
  allumees: { tables: string[]; liens: string[] } | null;
}

export function Schema({ modele, relationnel, selection, choisir, allumees }: Props) {
  const p = useProgres(relationnel ? 1 : 0);
  const L = melanger(L_ENTITE, L_TABLE, p);
  const [survol, setSurvol] = useState<string | null>(null);

  const liensDe = (table: string) =>
    Object.entries(ASSOCIATIONS).filter(([, a]) => a.a[0] === table || a.b[0] === table || a.porteur === table).map(([n]) => n);
  // Ce qui reste net : la requête suivie, sinon la table survolée ou choisie et ses voisines.
  const foyer = survol ?? (selection?.genre === "table" ? selection.nom : null);
  let nettes: Set<string> | null = null;
  let liensNets: Set<string> | null = null;
  if (allumees) {
    nettes = new Set(allumees.tables);
    liensNets = new Set(allumees.liens);
  } else if (foyer || selection?.genre === "lien") {
    liensNets = new Set(foyer ? liensDe(foyer) : [selection!.nom]);
    nettes = new Set([...liensNets].flatMap((n) => [ASSOCIATIONS[n]!.a[0], ASSOCIATIONS[n]!.b[0], ASSOCIATIONS[n]!.porteur]));
    if (foyer) nettes.add(foyer);
    if (foyer === "citoyen") nettes.add("preference_mobilite");
    if (foyer === "preference_mobilite") nettes.add("citoyen");
  }
  const nettete = (net: boolean | undefined) => (net === false ? 0.16 : 1);

  /** Segments à tracer pour une association, selon l'avancement. */
  const segments = (nom: string) => {
    const a = ASSOCIATIONS[nom]!;
    const [A, B] = [TABLES[a.a[0]]!, TABLES[a.b[0]]!];
    const table = TABLES[nom === "participe" ? "participe_a" : nom];
    if (table && a.porteur !== a.b[0]) return { noeud: table, A, B };
    // Côté 1:1 : l'association glisse vers la table qui la porte, puis s'y efface.
    const porteur = TABLES[a.porteur]!;
    const cible = nom === "valide" ? bord(porteur, L, TABLES.technicien!.x, porteur.y) : bord(porteur, L, a.x, a.y);
    return { noeud: { x: melanger(a.x, cible.x, p), y: melanger(a.y, cible.y, p) }, A, B };
  };

  const activer = (e: React.KeyboardEvent, s: Selection) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    choisir(s);
  };

  return (
    <div className="schema">
      <svg viewBox={`-24 0 ${LARGEUR} ${HAUTEUR}`} role="group" aria-label={relationnel ? "Schéma relationnel" : "Diagramme entité-association"}>
        <defs>
          <marker id="fleche" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0 10 5 0 10z" className="fleche" />
          </marker>
        </defs>
        {QUARTIERS.map(([nom, x, y, l, h]) => (
          <g key={nom} className="quartier">
            <rect x={x} y={y} width={l} height={h} rx={10} />
            <text x={x + 15} y={y + 23}>{nom}</text>
          </g>
        ))}

        {/* L'attribut multivalué « préférences » se détache de Citoyen. */}
        <g className="lien" style={{ opacity: Math.max(0, p * 2 - 1) * nettete(nettes?.has("preference_mobilite")) }}>
          <line
            x1={TABLES.preference_mobilite!.x + L / 2}
            y1={TABLES.preference_mobilite!.y}
            x2={TABLES.citoyen!.x - L / 2 - 1}
            y2={TABLES.citoyen!.y}
            markerEnd="url(#fleche)"
          />
        </g>

        {Object.entries(ASSOCIATIONS).map(([nom, a]) => {
          const { noeud, A, B } = segments(nom);
          const table = a.porteur === "effectue" || a.porteur === "participe_a";
          const choisi = selection?.genre === "lien" && selection.nom === nom;
          const net = liensNets?.has(nom);
          const finA = bord(A, L, noeud.x, noeud.y, 1);
          const finB = bord(B, L, noeud.x, noeud.y, 1);
          // La table née de l'association a son propre cadre : les flèches en partent.
          const depart = (vers: { x: number; y: number }) => (table && p > 0.5 ? bord(noeud, L, vers.x, vers.y) : noeud);
          const trajet = (de: { x: number; y: number }, vers: { x: number; y: number }) => `M${de.x} ${de.y}L${vers.x} ${vers.y}`;
          const fermee = p > 0.5;
          return (
            <g key={nom} className={`lien ${choisi || (allumees && net) ? "choisi" : ""}`} style={{ opacity: nettete(net) }}>
              <path d={trajet(depart(A), finA)} markerEnd={fermee ? "url(#fleche)" : undefined} />
              {(table || p < 0.98) && <path d={trajet(depart(B), finB)} markerEnd={fermee && table ? "url(#fleche)" : undefined} />}
              {allumees && net && (
                <g className="flux" aria-hidden="true">
                  {Array.from({ length: 4 }, (_, i) => (
                    <rect key={i} x={-4.5} y={-4.5} width={9} height={9} rx={1.5}>
                      <animateMotion
                        dur="2.1s"
                        begin={`${-i * 0.525}s`}
                        repeatCount="indefinite"
                        path={trajet(finB, finA)}
                      />
                    </rect>
                  ))}
                </g>
              )}
              <g style={{ opacity: Math.max(0, 1 - p * 2.2) }} aria-hidden={relationnel} className="cardinalites">
                {[[a.a[1], finA, A], [a.b[1], finB, B]].map(([texte, fin, t], i) => {
                  const f = fin as { x: number; y: number };
                  const { x, y } = t as { x: number; y: number };
                  const vertical = Math.abs(f.x - x) < L / 2 - 1;
                  const aDroite = noeud.x > x;
                  // Le texte se place du côté que le trait laisse libre.
                  const double = nom === "effectue" ? -15 : nom === "valide" ? 26 : null;
                  const dy = vertical ? (noeud.y > y ? 19 : -9) : (double ?? (noeud.y < y ? 20 : -8));
                  return (
                    <text key={i} x={f.x + (vertical ? 8 : aDroite ? 4 : -4)} y={f.y + dy} textAnchor={vertical || aDroite ? "start" : "end"}>
                      {texte as string}
                    </text>
                  );
                })}
              </g>
              <g
                className="association"
                transform={`translate(${noeud.x} ${noeud.y}) scale(${table ? 1 : Math.max(0.01, 1 - p)})`}
                style={{ opacity: Math.max(0, 1 - p * 1.6), pointerEvents: relationnel ? "none" : undefined }}
                role="button"
                tabIndex={relationnel ? -1 : 0}
                aria-hidden={relationnel}
                aria-pressed={choisi}
                aria-label={`Association ${a.nom}`}
                onClick={() => choisir({ genre: "lien", nom })}
                onKeyDown={(e) => activer(e, { genre: "lien", nom })}
              >
                <ellipse rx={FORMES[nom]?.rx ?? 38} ry={FORMES[nom]?.ry ?? 20} />
                {(FORMES[nom]?.lignes ?? [a.nom]).map((l, i, t) => (
                  <text key={l} y={5 + (i - (t.length - 1) / 2) * 15} textAnchor="middle">{l}</text>
                ))}
              </g>
              {/* En relationnel, la flèche elle-même se choisit : zone de clic élargie. */}
              {relationnel && !table && (
                <path className="prise-lien" d={trajet(noeud, finA)} onClick={() => choisir({ genre: "lien", nom })}>
                  <title>{`${a.porteur} → ${a.a[0]}`}</title>
                </path>
              )}
            </g>
          );
        })}

        {modele.tables.map((t) => {
          const n = TABLES[t.nom];
          if (!n) return null;
          const nee = n.entite === null;
          const visible = nee ? Math.max(0, p * 1.8 - 0.8) : 1;
          // L'attribut multivalué sort de Citoyen.
          const x = t.nom === "preference_mobilite" ? melanger(TABLES.citoyen!.x, n.x, p) : n.x;
          const choisie = selection?.genre === "table" && selection.nom === t.nom;
          const cle = t.colonnes.filter((c) => c.cle).map((c) => (c.reference ? `#${c.nom}` : c.nom));
          const cles = cle.join(", ").length > 26 ? [`${cle[0]},`, cle.slice(1).join(", ")] : [cle.join(", ")];
          const inactif = nee && !relationnel;
          return (
            <g
              key={t.nom}
              className={`table ${choisie ? "choisie" : ""} ${allumees?.tables.includes(t.nom) ? "allumee" : ""}`}
              transform={`translate(${x} ${n.y})`}
              style={{ opacity: visible * nettete(nettes?.has(t.nom)), pointerEvents: inactif ? "none" : undefined }}
              role="button"
              tabIndex={inactif ? -1 : 0}
              aria-hidden={inactif}
              aria-pressed={choisie}
              aria-label={relationnel || nee ? `Table ${t.nom}` : `Entité ${n.entite}`}
              onClick={() => choisir({ genre: "table", nom: t.nom })}
              onKeyDown={(e) => activer(e, { genre: "table", nom: t.nom })}
              onPointerEnter={() => setSurvol(t.nom)}
              onPointerLeave={() => setSurvol(null)}
            >
              <rect x={-L / 2} y={-H / 2} width={L} height={H} rx={4} />
              {!nee && <text className="nom-entite" y={6} textAnchor="middle" style={{ opacity: Math.max(0, 1 - p * 2) }}>{n.entite}</text>}
              <g style={{ opacity: Math.max(0, p * 2 - 1) }}>
                <text className="nom-table" y={cles.length > 1 ? -10 : -3} textAnchor="middle">{t.nom}</text>
                {cles.map((c, i) => (
                  <text key={c} className="cle" y={(cles.length > 1 ? 6 : 15) + i * 15} textAnchor="middle">{c}</text>
                ))}
              </g>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
