import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "../App";
import { DESCRIPTIONS } from "../sources";
import type { CleSource, Tableau } from "../types";
import tableau from "./tableau.json";

// Réponse de /api/tableau enregistrée sur la base de démonstration, avant l'ETL.
const DEMO = tableau as unknown as Tableau;

const net = (e: Element | null) => (e?.textContent ?? "").replace(/[\u00a0\u202f]/g, " ");
const servir = (corps: unknown, status = 200) => {
  const f = vi.fn(async (url: string) =>
    url.startsWith("/api/") ? new Response(JSON.stringify(corps), { status }) : new Response("", { status: 404 }),
  );
  vi.stubGlobal("fetch", f);
  return f;
};
const bloc = (titre: RegExp) => screen.getByRole("heading", { name: titre }).closest("section")!;

beforeEach(() => {
  // jsdom n'a ni mise en page ni <dialog> modal : seul le contenu est testé ici.
  class Observateur {
    observe() {}
    disconnect() {}
  }
  vi.stubGlobal("ResizeObserver", Observateur);
  vi.stubGlobal("IntersectionObserver", Observateur);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  history.replaceState(null, "", "/");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("les quatre indicateurs et tous les blocs", async () => {
  servir(DEMO);
  render(<App />);
  await screen.findByText("Interventions prédictives du mois");
  const kpi = [...document.querySelectorAll(".indicateurs > div")].map((k) => [
    net(k.querySelector("dt")),
    net(k.querySelector(".valeur")),
  ]);
  expect(kpi).toEqual([
    ["Interventions prédictives du mois", "2"],
    ["Économie estimée du mois", "400 TND"],
    ["Disponibilité globale", "72,5 %"],
    ["Zone la plus polluée (24 h)", "33,5 µg/m³"],
  ]);
  for (const titre of [/^Zones les plus polluées/, /^Profil horaire/, /^Disponibilité par arrondissement/,
    /^Capteurs actifs sans relevé/, /^Coût contre économie estimée/, /^Top 10 citoyens/, /^Top 10 trajets/])
    expect(screen.getByRole("heading", { name: titre })).toBeTruthy();
  expect(document.querySelector(".vide")).toBeNull();
  expect(net(document.querySelector(".indicateurs"))).toContain("Estimation, pas une économie constatée");
  expect(net(document.querySelector(".pied"))).toMatch(/dernier chargement : \d\d\/\d\d\/\d{4} \d\d:\d\d:\d\d \(Africa\/Tunis\)/);
});

test("un arrondissement sans mesure est absent du classement, pas à 0", async () => {
  servir(DEMO);
  render(<App />);
  await screen.findByText("Zones les plus polluées (24 h)");
  expect(within(document.querySelector(".zones")!).queryByText("Sousse Nord")).toBeNull();
  expect(net(document.querySelector(".large"))).toContain("Sans mesure sur 24 h, donc absents : Sousse Nord.");
});

test("le filtre s'applique à la carte, au parc et aux capteurs muets, pas aux indicateurs", async () => {
  servir(DEMO);
  render(<App />);
  const filtre = await screen.findByRole("combobox", { name: "Arrondissement" });

  fireEvent.change(filtre, { target: { value: "Sousse Nord" } });
  expect(net(screen.getByRole("heading", { level: 1 }))).toBe("Sousse Nord n’a pas de mesure récente");
  expect(document.querySelectorAll(".parc li")).toHaveLength(1);
  const muets = [...document.querySelectorAll(".muets li")].map(net);
  expect(muets.length).toBeGreaterThan(0);
  expect(muets.every((m) => m.includes("Sousse Nord"))).toBe(true);
  expect(location.search).toBe("?zone=Sousse+Nord");

  fireEvent.change(filtre, { target: { value: "Sousse Médina" } });
  expect(net(document.querySelector(".legende-carte"))).toContain("4 capteurs avec mesure récente dans « Sousse Médina »");
  expect(net(bloc(/^Capteurs actifs sans relevé/))).toContain("Aucun capteur actif muet dans « Sousse Médina »");
  expect(net(document.querySelector(".indicateurs"))).toContain("72,5 %");
});

test("états vides : un message par bloc, « — » plutôt que 0", async () => {
  const sources = Object.fromEntries(
    Object.entries(DEMO.sources).map(([cle, s]) => [cle, { ...s, lignes: [] as unknown[] }]),
  );
  sources.predictif!.lignes = [{ nb_interventions: 0, economie_tnd: 0 }];
  servir({ ...DEMO, taux_global: null, sources });
  render(<App />);
  await screen.findByText("Interventions prédictives du mois");
  expect([...document.querySelectorAll(".indicateurs .valeur")].map(net)).toEqual(["0", "0 TND", "—", "—"]);
  const vides = [...document.querySelectorAll(".vide")].map(net);
  expect(vides).toHaveLength(7);
  for (const debut of ["Aucune mesure PM2.5 dans les dernières 24 h", "Aucune mesure PM2.5 sur les 7 derniers jours",
    "Aucun arrondissement", "Aucun capteur actif muet", "Aucune intervention", "Aucun citoyen", "Aucun trajet"])
    expect(vides.some((v) => v.startsWith(debut)), debut).toBe(true);
});

test("un taux NULL s'affiche « — » dans le parc", async () => {
  const dispo = { ...DEMO.sources.dispo, lignes: [{ arrondissement: "Neuf", actifs: 0, total: 0, taux_pct: null }] };
  servir({ ...DEMO, sources: { ...DEMO.sources, dispo } });
  render(<App />);
  await screen.findByText("aucun capteur");
  expect(net(document.querySelector(".parc .valeur"))).toBe("—");
});

test("base injoignable : le message remplace la page, « Réessayer » relit", async () => {
  servir({ erreur: "Base « x » injoignable sur localhost:1" }, 503);
  render(<App />);
  expect(net(await screen.findByRole("alert"))).toContain("injoignable sur localhost:1");
  expect(document.querySelector(".indicateurs")).toBeNull();
  servir(DEMO);
  fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
  await screen.findByText("Interventions prédictives du mois");
  expect(screen.queryByRole("alert")).toBeNull();
});

test("« Actualiser » demande une lecture neuve", async () => {
  const f = servir(DEMO);
  render(<App />);
  await screen.findByText("Interventions prédictives du mois");
  fireEvent.click(screen.getByRole("button", { name: "Actualiser" }));
  await vi.waitFor(() => expect(f).toHaveBeenCalledWith("/api/tableau?actualiser=true"));
});

test("« Données et SQL » montre la vue, la requête exécutée et les lignes", async () => {
  servir(DEMO);
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: /Données et SQL : Top 10 citoyens/ }));
  const volet = screen.getByRole("dialog", { name: "Données et SQL" });
  expect(net(volet)).toContain("v_citoyens_engages");
  expect(net(volet)).toContain("FROM v_citoyens_engages ORDER BY score_engagement DESC, id_citoyen");
  expect(within(volet).getAllByRole("row")).toHaveLength(11);
});

test("chaque table du volet affiche toutes les colonnes de sa source", () => {
  for (const [cle, s] of Object.entries(DEMO.sources))
    expect(DESCRIPTIONS[cle as CleSource].colonnes.map((c) => c.cle).sort()).toEqual(Object.keys(s.lignes[0]!).sort());
});

/** L'extension « pilotage », telle que l'envoie /api/tableau quand sql/10 est chargé. */
const source = <L,>(...lignes: L[]) => ({ lignes, sql: "SELECT 1", duree_ms: 1 });
const PILOTAGE: NonNullable<Tableau["pilotage"]> = {
  vehicules: source({ plaque: "242 TU 1520", type: "Bus municipal", energie: "hybride", latitude: 35.81, longitude: 10.61,
    instant: new Date(Date.parse(DEMO.charge_le) - 180_000).toISOString() }),
  episodes: source({ arrondissement: "Sousse Médina", debut: "2026-12-25T05:00:00+00:00", fin: "2026-12-25T11:00:00+00:00",
    duree_h: 6, pm25_moyen: 28.4, pm25_pic: 31.8 }),
  priorite: source(
    { uuid_capteur: "0039", arrondissement: "Sousse Nord", type: "trafic", statut: "hors service", score: 62, points_etat: 40, points_visite: 12, points_pannes: 10, points_ecarts: 0,
      motifs: "hors service ; 171 j sans visite ; 1 panne(s) en 180 j" },
    { uuid_capteur: "0025", arrondissement: "Sousse Jawhara", type: "trafic", statut: "actif", score: 58, points_etat: 40, points_visite: 8, points_pannes: 10, points_ecarts: 0,
      motifs: "déclaré actif, n'a jamais émis ; 2 panne(s) en 180 j" }),
  estimation: source({ arrondissement: "Sousse Nord", latitude: 35.86, longitude: 10.6, pm25_estime: 27.4 }),
  validation: source({ arrondissement: "Sousse Médina", pm25_mesure: 33.4, pm25_estime: 24.6, erreur: 8.8 },
    { arrondissement: "Sousse Jawhara", pm25_mesure: 26.1, pm25_estime: 28.5, erreur: 2.4 }),
};

test("extension absente : aucun de ses blocs, aucune estimation", async () => {
  servir({ ...DEMO, pilotage: null });
  render(<App />);
  await screen.findByText("Interventions prédictives du mois");
  expect(screen.queryByRole("heading", { name: /^Épisodes|^Quel capteur/ })).toBeNull();
  expect(document.querySelector(".estimation")).toBeNull();
});

test("extension présente : épisodes, ordre de visite, et estimation annoncée comme telle", async () => {
  servir({ ...DEMO, pilotage: PILOTAGE });
  render(<App />);
  await screen.findByText("Interventions prédictives du mois");
  expect(net(bloc(/^Épisodes/))).toContain("Sousse Médina a dépassé 25 µg/m³ pendant 6 h d’affilée.");
  const visites = [...document.querySelectorAll(".visites .motifs")].map(net);
  expect(visites[0]).toBe("hors service ; 171 j sans visite ; 1 panne en 180 j");
  expect(visites[1]).toBe("déclaré actif, n’a jamais émis ; 2 pannes en 180 j");
  expect([...document.querySelector(".visites .piste")!.children].map((e) => e.className)).toEqual(["points_etat", "points_visite", "points_pannes"]);
  const estimation = net(document.querySelector(".estimation"));
  expect(estimation).toContain("Rien n’est mesuré à Sousse Nord. Estimation d’après les zones voisines : 27,4 µg/m³");
  expect(estimation).toContain("une erreur de 2,4 à 8,8");
  // L'estimation n'entre jamais dans le classement des mesures.
  expect(within(document.querySelector(".zones")!).queryByText("Sousse Nord")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Données et SQL : Quel capteur/ }));
  expect(net(screen.getByRole("dialog"))).toContain("pilotage.v_priorite_maintenance");
});
