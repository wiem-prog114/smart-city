import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Accueil } from "../accueil/Accueil";
import { conseiller, GROUPES, type Groupe } from "../accueil/conseils";
import { type Couche, COUCHES, expliquer } from "../accueil/couches";
import { niveau, quartiers, quartierProche, zones } from "../accueil/regles";
import { comprendre, QUESTIONS, repondre } from "../accueil/reponses";
import type { Infos } from "../types";
import citoyen from "./citoyen.json";

// Réponse de /api/citoyen enregistrée sur la base de démonstration, extension 11 comprise.
const D = citoyen as unknown as Infos;
const TOUS = quartiers(D);
const dire = (texte: string, d = D) => {
  const demande = comprendre(texte, quartiers(d));
  return demande && repondre(demande, { d, tous: quartiers(d), groupe: "tous", bus: ["Bus, près de la gare."] }).phrases.join(" ");
};

beforeEach(() => {
  class Observateur { observe() {} disconnect() {} }
  vi.stubGlobal("ResizeObserver", Observateur);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("scrollTo", () => {});
  localStorage.clear();
  history.replaceState(null, "", "/");
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const servir = (corps: unknown, status = 200) =>
  vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.startsWith("/api/") ? new Response(JSON.stringify(corps), { status }) : new Response("", { status: 404 }))));

test("les bornes de l'air : la limite conseillée est encore « bon »", () => {
  expect([15.04, 15.1, 25, 25.1, 50, 50.1].map(niveau)).toEqual([0, 1, 1, 2, 2, 3]);
});

test.each([
  ["Quel est le quartier le plus pollué ?", "pollue"], ["ou est ce que l'air est propre", "pollue"], ["Où fait-il le plus chaud ?", "chaud"],
  ["c est ou la temperatur la plus haute", "chaud"], ["y a trop d'embouteillages où ?", "voitures"], ["Quel quartier a beaucoup de monde ?", "monde"],
  ["Où sortir avec un enfant asthmatique ?", "fragile"], ["ma femme est enceinte", "fragile"], ["mon bébé peut respirer où ?", "fragile"],
  ["quand sortir avec ma grand-mère ?", "quand"], ["ou est le bus", "bus"], ["horaires des bus", "bus"], ["combien de temps de la gare à Jawhara", "duree"],
  ["les poubeles sont pleines", "poubelles"], ["les lampadaires marchent ?", "lumiere"], ["y a une panne près de chez moi", "pannes"], ["comment donner mon avis à la mairie", "avis"],
  ["les bus sont-ils polluants", "climat"], ["qui consomme le plus d’électricité", "electricite"], ["comment le savez-vous", "savoir"],
  ["il y a du pollen ?", "absent"], ["où est-ce que les gens fument", "absent"], ["je peux me baigner à la plage ?", "absent"], ["il va pleuvoir demain", "absent"],
  ["mon père s'étouffe", "urgence"], ["bonjour", null], ["???", null],
])("« %s » → %s", (question, sujet) => {
  expect(comprendre(question, TOUS)?.sujet ?? null).toBe(sujet);
});

test("la question vise le bon quartier et la bonne personne", () => {
  expect(comprendre("L'air est bon à Riadh pour une personne âgée ?", TOUS)).toMatchObject({ sujet: "pollue", quartier: "Cité Riadh", groupe: "age" });
  expect(comprendre("il fait chaud à boujaafar ?", TOUS)).toMatchObject({ sujet: "chaud", quartier: "Boujaafar, la Corniche" });
  expect(comprendre("mon fils asmatique", TOUS)).toMatchObject({ groupe: "asthme" });
});

test.each([
  ["sahloul", "Sahloul"], ["khzema", "Khezama"], ["khezema ouest", "Khezama Ouest"], ["hammam sousse", "Hammam Sousse, le centre"], ["kantaoui", "El Kantaoui"],
  ["port el kantaoui", "El Kantaoui"], ["chott mariem", "Chott Meriem"], ["chatt meriem", "Chott Meriem"], ["kalaa sghira", "Kalâa Sghira"], ["bouhsina", "Bouhsina"],
  ["sidi abdelhamid", "Sidi Abdelhamid"], ["la médina", "Médina, vieille ville"], ["bab bhar", "Centre-ville, la gare"], ["akouda", "Akouda, le centre"],
])("« %s » est un quartier connu", (mot, nom) => {
  expect(comprendre(`l'air est bon à ${mot} ?`, TOUS)).toMatchObject({ sujet: "pollue", quartier: nom });
});

test("24 quartiers dans 8 zones ; vue de loin, une zone reprend le chiffre du tableau de bord", () => {
  expect(TOUS).toHaveLength(24);
  const loin = zones(D, TOUS);
  expect(loin).toHaveLength(8);
  expect(loin.find((z) => z.nom === "Sousse Médina")!.pm25).toBe(D.sources.zones.lignes.find((z) => z.arrondissement === "Sousse Médina")!.pm25_moyen);
});

test("le conseil reste près de chez soi", () => {
  const d = comprendre("où sortir avec un bébé", TOUS)!;
  const conseil = (nom?: string) => repondre(d, { d: D, tous: TOUS, groupe: "tous", mien: TOUS.find((q) => q.nom === nom), bus: [] }).phrases[0];
  expect(conseil()).toContain("Chott Meriem");
  expect(conseil("Sidi Abdelhamid")).not.toContain("Chott Meriem");
});

test("« je peux sortir ? » parle du quartier déjà choisi", () => {
  expect(comprendre("je peux sortir ?", TOUS, "Cité Riadh")).toMatchObject({ sujet: "pollue", quartier: "Cité Riadh" });
  expect(comprendre("où sortir ?", TOUS, "Cité Riadh")).toMatchObject({ sujet: "fragile" });
  expect(dire("je peux sortir ?")).toContain("Pour tout le monde");
  expect(dire("combien de temps de Riadh à la médina")).toMatch(/^De « Riadh » à « Médina »/);
});

test("une zone sans appareil n'est ni classée ni conseillée", () => {
  expect(dire("où fait-il le plus chaud")).toContain("Khezama et Khezama Ouest : pas mesuré");
  expect(dire("où sortir avec un bébé")).toMatch(/préférez Chott Meriem.*Khezama et Khezama Ouest : pas mesuré, nous ne pouvons pas conseiller/);
  const nord = TOUS.find((q) => q.nom === "Khezama")!;
  expect(expliquer("chaleur", nord, TOUS)[0]).toContain("Nous ne savons pas");
  expect(expliquer("air", nord, TOUS)[0]).toContain("estimation");
});

test("sans mesure récente, on ne sait pas", () => {
  const vide = { ...D, pilotage: null, vie: null, sources: { ...D.sources, carte: { lignes: [] }, zones: { lignes: [] }, profil: { lignes: [] } } } as Infos;
  for (const q of ["le plus pollué", "le plus chaud", "où sortir avec un enfant"]) expect(dire(q, vide)).toMatch(/Nous ne savons pas/);
  expect(dire("quand sortir", vide)).toMatch(/pas assez de mesures/);
});

test("le conseil de chaleur n'apparaît qu'à partir de 30 degrés", () => {
  expect(conseiller("tous", 0, 29.9)).toHaveLength(1);
  expect(conseiller("tous", 0, 30)[1]).toContain("Il fait chaud");
});

test("trop loin de Sousse, aucun quartier n'est proposé", () => {
  expect(quartierProche({ longitude: 10.18, latitude: 36.8 }, TOUS)).toBeNull();
});

test("ni sigle, ni unité, ni terme technique, dans aucune réponse", () => {
  const textes = [
    ...(Object.keys(GROUPES) as Groupe[]).flatMap((groupe) => QUESTIONS.flatMap(([sujet, , q]) => [q, ...repondre({ sujet }, { d: D, tous: TOUS, groupe, bus: [] }).phrases])),
    ...(Object.keys(COUCHES) as Exclude<Couche, "bus">[]).flatMap((c) => [COUCHES[c].phrase, ...TOUS.flatMap((q) => expliquer(c, q, TOUS))]),
  ].join("\n");
  expect(textes).not.toMatch(/PM2|µg|CO₂|\bOMS\b|capteur|sonde|donnée|\blux\b|undefined|NaN|null/i);
});

test("choisir son quartier, puis pour qui, puis toucher la carte", async () => {
  servir(D);
  render(<Accueil ouvrir={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: "Cité Riadh" }));
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("L’air est moyen");
  expect(location.search).toBe("?zone=Cit%C3%A9+Riadh");
  fireEvent.click(screen.getByRole("button", { name: "Asthme, allergie" }));
  screen.getByText(/Gardez votre traitement sur vous/);
  expect(localStorage.getItem("pour-qui")).toBe("asthme");
  expect(location.search).not.toContain("asthme");
  fireEvent.change(screen.getByLabelText("Votre question"), { target: { value: "ou est le bus" } });
  fireEvent.submit(screen.getByRole("search"));
  screen.getByText("« ou est le bus »");
  // La page ne l'annonce plus en tête : la réponse à « Comment le savez-vous ? » le dit toujours.
  expect(dire("comment le savez-vous")).toContain("pas de vraies mesures");
});

test("une panne se dit simplement", async () => {
  servir({ detail: "x" }, 503);
  render(<Accueil ouvrir={() => {}} />);
  expect((await screen.findByRole("alert")).textContent).toMatch(/Nous n’arrivons pas à lire les mesures.*Réessayer/);
});
