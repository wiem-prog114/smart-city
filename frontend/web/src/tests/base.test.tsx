import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "../App";
import { sqlDe } from "../base/PanneauSchema";
import { verdict } from "../base/Regles";
import { segmenter } from "../base/Requete";
import { ANALYSES, REGLES, VIE } from "../base/extension";
import { definition, type FichiersSql, lireModele, tablesLues } from "../base/modele";
import * as T from "../base/textes";
import type { CleSource } from "../types";

// Les vrais fichiers du dépôt : si sql/ change sans que l'explication suive, ces tests échouent.
const FICHIERS = Object.fromEntries(
  Object.entries(
    import.meta.glob("../../../../sql/*.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>,
  ).map(([chemin, texte]) => [chemin.split("/").pop()!.replace(".sql", ""), texte.replaceAll("\r\n", "\n")]),
) as FichiersSql;
const M = lireModele(FICHIERS);
const noms = (l: { nom: string }[]) => l.map((o) => o.nom).sort();
const net = (e: Element | null) => (e?.textContent ?? "").replace(/[\u00a0\u202f]/g, " ");

test("chaque table, contrainte, déclencheur et index de sql/ est expliqué, et rien de plus", () => {
  expect(noms(M.tables)).toEqual(Object.keys(T.TABLES).sort());
  expect(noms(M.declencheurs)).toEqual(Object.keys(T.DECLENCHEURS).sort());
  expect(noms(M.index)).toEqual(Object.keys(T.INDEX).sort());
  const reponses = M.refus.map((r) => r.contrainte);
  expect([...new Set([...noms(M.contraintes), ...reponses])].sort()).toEqual(Object.keys(T.CONTRAINTES).sort());
});

test("aucun objet de sql/ n'échappe à la lecture", () => {
  const compter = (f: keyof FichiersSql, motif: RegExp) =>
    FICHIERS[f]!.replace(/--.*$/gm, "").match(motif)?.length ?? 0;
  expect(M.tables).toHaveLength(compter("01_schema", /CREATE TABLE/g));
  expect(M.contraintes).toHaveLength(compter("02_constraints", /ADD CONSTRAINT/g));
  expect(M.declencheurs).toHaveLength(compter("02_constraints", /CREATE (CONSTRAINT )?TRIGGER/g));
  expect(M.vues).toHaveLength(compter("04_views", /CREATE VIEW/g));
  expect(M.index).toHaveLength(compter("06_indexes", /CREATE INDEX/g));
  expect(M.refus).toHaveLength(compter("tests", /PERFORM pg_temp\.attendre_rejet\(/g));
  expect(M.tables.flatMap((t) => t.colonnes).filter((c) => c.reference)).toHaveLength(compter("01_schema", /REFERENCES/g));
  expect(M.tables.every((t) => t.colonnes.some((c) => c.cle))).toBe(true);
});

test("chaque association est portée par une vraie clé étrangère", () => {
  for (const [nom, a] of Object.entries(T.ASSOCIATIONS)) {
    const refs = M.tables.find((t) => t.nom === a.porteur)!.colonnes.map((c) => c.reference);
    for (const [table] of [a.a, a.b]) if (table !== a.porteur) expect(refs, `${nom} : ${table}`).toContain(table);
  }
});

test.each(Object.keys(T.REQUETES) as CleSource[])("requête « %s » : chaque étape cite un extrait exact", (cle) => {
  const sql = sqlDe(M, cle);
  const { etapes, chemin } = T.REQUETES[cle];
  for (const e of etapes) expect(sql).toContain(e.extrait);
  const segments = segmenter(sql, etapes);
  expect(segments.map((s) => s.texte).join("")).toBe(sql);
  expect(segments.map((s) => s.etape).filter((e) => e != null).sort((a, b) => a! - b!)).toEqual(etapes.map((_, i) => i));
  const lues = tablesLues(sql, M.tables);
  expect(lues.length).toBeGreaterThan(0);
  for (const n of chemin) expect(lues).toEqual(expect.arrayContaining([T.ASSOCIATIONS[n]!.a[0], T.ASSOCIATIONS[n]!.b[0]]));
});

test("le simulateur d'équipe rend le verdict de verifier_equipe()", () => {
  expect(verdict("T03", ["T01"])).toBeNull();
  expect(verdict("T03", ["T01", "T02"])).toBeNull();
  expect(verdict("T03", [])).toBe("intervention_equipe_non_vide");
  expect(verdict("T03", ["T01", "T03"])).toBe("intervention_roles_distincts");
  const verifier = M.fonctions.find((f) => f.nom === "verifier_equipe")!.sql;
  for (const c of ["intervention_equipe_non_vide", "intervention_roles_distincts"]) expect(verifier).toContain(c);
});

// sql/09, 10 et 11 sont facultatifs : sans eux, la page n'en parle pas.
test.skipIf(!M.extension)("extension : tous ses objets sont expliqués, avec leur définition", () => {
  const cites = [...REGLES, ...ANALYSES, ...VIE].flatMap((a) => a.objets);
  for (const o of cites) expect(definition(M.extension!, o), o).toMatch(/^(CREATE|ALTER)[\s\S]+;$/);
  const crees = [...M.extension!.matchAll(/CREATE (?:TABLE|VIEW|FUNCTION|(?:CONSTRAINT )?TRIGGER|INDEX) (?:(?:pilotage|vie|demo)\.)?(\w+)|ALTER TABLE \w+ ADD CONSTRAINT (\w+)/g)];
  expect([...new Set(cites)].sort()).toEqual(crees.map((m) => m[1] ?? m[2]).sort());
});

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {}; // absent de jsdom
  class Observateur {
    observe() {}
    disconnect() {}
  }
  vi.stubGlobal("ResizeObserver", Observateur);
  vi.stubGlobal("IntersectionObserver", Observateur);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("fetch", vi.fn(async (url: string) =>
    url === "/api/sql" ? new Response(JSON.stringify(FICHIERS)) : new Response("{}", { status: 404 })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("la page s'ouvre sur l'entité-association, puis passe au relationnel", async () => {
  history.replaceState(null, "", "/?vue=base");
  render(<App />);
  await screen.findByRole("heading", { level: 1, name: "Douze entités, dix associations" });
  expect(screen.getAllByRole("button", { name: /^Entité / })).toHaveLength(12);
  expect(screen.getAllByRole("button", { name: /^Association / })).toHaveLength(10);
  fireEvent.click(screen.getByRole("button", { name: "Relationnel" }));
  expect(net(screen.getByRole("heading", { level: 1 }))).toBe("15 relations, 13 clés étrangères");
  expect(screen.getAllByRole("button", { name: /^Table / })).toHaveLength(15);
  fireEvent.click(screen.getByRole("button", { name: "Table mesure" }));
  expect(net(screen.getByRole("heading", { level: 1 }))).toBe("mesure");
  expect(location.search).toBe("?vue=base&table=mesure");
});

test("une requête se suit étape par étape et allume ses tables", async () => {
  history.replaceState(null, "", "/?vue=base&requete=zones");
  render(<App />);
  await screen.findByRole("heading", { level: 1, name: /^Quelles sont les zones les plus polluées/ });
  const allumees = () => [...document.querySelectorAll(".table.allumee")].map((t) => t.getAttribute("aria-label"));
  expect(allumees()).toEqual(["Table mesure"]);
  fireEvent.click(screen.getByRole("button", { name: "Étape suivante" }));
  fireEvent.click(screen.getByRole("button", { name: "Étape suivante" }));
  expect(allumees().sort()).toEqual(["Table arrondissement", "Table capteur", "Table mesure"]);
});

test("les écritures refusées et le simulateur affichent la contrainte en cause", async () => {
  history.replaceState(null, "", "/?vue=base");
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Mesure négative" }));
  expect(net(document.querySelector(".rejet"))).toContain("mesure_valeur_positive");
  fireEvent.click(screen.getByRole("checkbox", { name: "T01" }));
  const issue = document.querySelector<HTMLElement>(".verdict")!;
  expect(within(issue).getByText("Transaction annulée")).toBeTruthy();
  expect(net(issue)).toContain("intervention_equipe_non_vide");
});

test("sql/ illisible : la page le dit", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
  history.replaceState(null, "", "/?vue=base");
  render(<App />);
  expect(net(await screen.findByRole("alert"))).toContain("Le schéma n’est pas accessible");
});
