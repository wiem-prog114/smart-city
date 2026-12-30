import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "../App";
import { type Ecriture, Flux, raconter } from "../direct/flux";
import type { Tableau } from "../types";
import tableau from "./tableau.json";

const T0 = Date.parse("2026-12-29T10:00:00Z");
const iso = (s: number) => new Date(T0 + s * 1000).toISOString();
const net = (e: Element | null) => (e?.textContent ?? "").replace(/[\u00a0\u202f]/g, " ");
const CAPTEUR = "00000000-0000-4000-8000-000000000014";

const mesure = (valeur: number, s: number, grandeur = "PM2.5", unite = "µg/m³"): Ecriture => ({
  table: "mesure", operation: "insert", nombre: 1,
  lignes: [{ capteur: CAPTEUR, zone: "Sousse Riadh", grandeur, unite, valeur, instant: iso(s), latitude: 35.8, longitude: 10.6 }],
});
const position = (longitude: number, s: number): Ecriture => ({
  table: "position", operation: "insert", nombre: 1, lignes: [{ plaque: "P", instant: iso(s), latitude: 35.825, longitude }],
});
const rejet = (par: string, raison: string): Ecriture => ({
  table: "rejet", operation: "rejet", nombre: 1, lignes: [{ par, raison, capteur: CAPTEUR, zone: "Sousse Riadh", instant: iso(0) }],
});

test("un véhicule glisse entre deux positions, sans jamais dépasser la dernière reçue", () => {
  const f = new Flux();
  for (let i = 0; i < 4; i++) f.recevoir(position(10.637 + i * 0.001, i * 2), T0 + i * 2000);
  const x = (s: number) => f.trace("P", T0 + s * 1000).at(-1)!.x;
  const pas = x(20) / 3;
  expect(x(5.3)).toBeCloseTo(pas * 1.5, 0); // à 5,3 s on montre l'instant 3 s
  expect(x(6)).toBeGreaterThan(x(5.3));
  expect(x(60)).toBe(x(20));
  expect(f.vitesse("P")).toBeCloseTo((pas / 2) * 3.6, 0);
  expect(f.position("inconnu")).toBeUndefined();
});

test("les comptes séparent relevés admis, refus et autres écritures", () => {
  const f = new Flux();
  f.recevoir(mesure(17.24, 1), T0 + 1040);
  f.recevoir(mesure(120, 2, "DEBIT", "véhicules/h"), T0 + 2020);
  f.recevoir(position(10.6, 2), T0 + 2030);
  f.recevoir(rejet("ETL", "valeur négative : -3.2"), T0 + 3000);
  expect(f.compte).toMatchObject({ releves: 2, ecritures: 3, refusEtl: 1, refusBase: 0 });
  expect(f.releves).toHaveLength(1); // seul le PM2.5 est tracé
  expect(f.delai).toBe(20);
  f.recevoir(mesure(18, 600), T0 + 600_000); // les relevés sortis de la fenêtre sont oubliés
  expect(f.releves.map((r) => r.valeur)).toEqual([18]);
});

test("chaque événement est dit en une phrase, et une estimation reste une estimation", () => {
  const dire = (e: Ecriture) => raconter(e, e.lignes[0]!)?.texte.replace(/[\u00a0\u202f]/g, " ");
  const ecriture = (table: Ecriture["table"], operation: string, l: object): Ecriture => ({ table, operation, nombre: 1, lignes: [{ capteur: CAPTEUR, zone: "Sousse Riadh", ...l }] });
  expect(dire(rejet("ETL", "valeur négative : -3.2"))).toBe("L’ETL refuse un relevé du capteur 0014, Sousse Riadh : valeur négative : -3.2.");
  expect(dire(ecriture("trajet", "insert", { plaque: "P", origine: "Riadh", destination: "Port", duree_min: 12, economie_co2_kg: 0.5 }))).toBe("P a relié Riadh à Port en 12 min : 0,50 kg de CO₂ évités.");
  expect(dire(ecriture("intervention", "insert", { nature: "prédictive", economie: 100 }))).toContain("100 TND d’économie estimée");
  expect(dire(ecriture("intervention", "update", { statut_ia: "en attente" }))).toBeUndefined();
  expect(dire(mesure(1, 0))).toBeUndefined();
});

// --- Dans la page ------------------------------------------------------------

class FluxFactice extends EventTarget {
  static ouverts: FluxFactice[] = [];
  ferme = false;
  onerror: (() => void) | null = null;
  constructor() {
    super();
    FluxFactice.ouverts.push(this);
  }
  close() { this.ferme = true; }
  dire(nom: string, d: unknown) { act(() => void this.dispatchEvent(new MessageEvent(nom, { data: JSON.stringify(d) }))); }
}

beforeEach(() => {
  class Observateur { observe() {} disconnect() {} }
  vi.stubGlobal("ResizeObserver", Observateur);
  vi.stubGlobal("IntersectionObserver", Observateur);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("EventSource", FluxFactice);
  FluxFactice.ouverts = [];
  history.replaceState(null, "", "/");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const servir = (d: Tableau) => {
  const f = vi.fn(async (url: string) => (url.startsWith("/api/tableau") ? new Response(JSON.stringify(d)) : new Response("", { status: 404 })));
  vi.stubGlobal("fetch", f);
  return () => f.mock.calls.filter(([u]) => u.startsWith("/api/tableau")).length;
};
const DEMO = tableau as unknown as Tableau;

test("sans mode direct, aucun flux n'est ouvert et rien ne parle de direct", async () => {
  servir(DEMO);
  render(<App />);
  await screen.findByRole("button", { name: "Actualiser" });
  expect(FluxFactice.ouverts).toHaveLength(0);
  expect(document.querySelector("#direct")).toBeNull();
});

test("en direct : simulation annoncée, relevé affiché, vues relues, pause et coupure", async () => {
  const lectures = servir({ ...DEMO, direct: { libelle: "Capteurs et véhicules simulés", demarre_le: iso(0) } });
  render(<App />);
  await screen.findByRole("heading", { name: "De la rue à l’écran, en direct" });
  const source = FluxFactice.ouverts[0]!;
  source.dire("reprise", { releves: [], traces: [] });
  expect(net(document.querySelector(".etat-direct"))).toBe("Direct, simulé");
  expect(net(document.querySelector("#direct"))).toContain("Flux simulé.");
  expect(net(document.querySelector(".pied"))).toContain("Capteurs et véhicules simulés depuis");

  vi.useFakeTimers();
  const avant = lectures();
  source.dire("ecriture", mesure(17.24, 1));
  source.dire("ecriture", mesure(17.3, 2));
  expect(net(document.querySelector(".dernier-releve"))).toBe("Dernier relevé : 17,3 µg/m³, capteur 0014, Sousse Riadh.");
  await act(() => vi.advanceTimersByTimeAsync(4100));
  expect(lectures()).toBe(avant + 1); // deux écritures proches, une seule relecture
  source.dire("ecriture", position(10.6, 3));
  await act(() => vi.advanceTimersByTimeAsync(4100));
  expect(lectures()).toBe(avant + 1); // une position ne relit pas les vues

  act(() => source.onerror!());
  expect(net(document.querySelector(".etat-direct"))).toBe("Flux interrompu");
  source.dire("reprise", { releves: [], traces: [] });
  expect(net(document.querySelector(".etat-direct"))).toBe("Direct, simulé");

  fireEvent.click(screen.getByRole("button", { name: "Suspendre le direct" }));
  expect(source.ferme).toBe(true);
  const pendant = lectures();
  await act(() => vi.advanceTimersByTimeAsync(130_000));
  expect(lectures()).toBe(pendant); // en pause, la page ne bouge plus
  fireEvent.click(screen.getByRole("button", { name: "Reprendre le direct" }));
  expect(FluxFactice.ouverts).toHaveLength(2);
});

test("toutes les 3 s, chaque valeur du moment change à l'écran sans relire la base", async () => {
  const lectures = servir({ ...DEMO, direct: { libelle: "Capteurs et véhicules simulés", demarre_le: iso(0) } });
  render(<App />);
  await screen.findByRole("heading", { name: "Les capteurs, en ce moment" });
  const source = FluxFactice.ouverts[0]!;
  const battre = (a: number, b: number) => source.dire("ecriture", {
    table: "instantane", operation: "lecture", nombre: 2, lignes: [], zones: { RYD: "Sousse Riadh" }, valeurs: [["0011", "RYD", "PM2.5", a], ["0012", "RYD", "PM2.5", b]],
  });
  const ligne = () => net(screen.getByRole("row", { name: /Sousse Riadh/ }));
  battre(20, 22);
  expect(ligne()).toBe("Sousse Riadh21,0");
  const avant = lectures();
  vi.useFakeTimers();
  battre(21, 23);
  expect(ligne()).toBe("Sousse Riadh22,0▲");
  battre(20, 21);
  expect(ligne()).toBe("Sousse Riadh20,5▼");
  expect(document.querySelectorAll(".instants .vif > i")).toHaveLength(1);
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(lectures()).toBe(avant); // rien n'est écrit dans la base : aucune relecture
});
