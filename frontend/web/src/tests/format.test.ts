import { expect, test } from "vitest";
import * as f from "../format";

const net = (t: string) => t.replace(/[\u00a0\u202f]/g, " ");

test("un taux NULL s'affiche « — », un vrai 0 reste 0 %", () => {
  expect(f.taux(null)).toBe("—");
  expect(f.taux(NaN)).toBe("—");
  expect(net(f.taux(0))).toBe("0 %");
  expect(net(f.taux(66.67))).toBe("66,67 %");
});
test("montants en TND, au millime", () => {
  expect(net(f.tnd(1234.5))).toBe("1 234,5 TND");
  expect(net(f.tnd(0.125))).toBe("0,125 TND");
  expect(net(f.tnd(0))).toBe("0 TND");
  expect(f.tnd(null)).toBe("—");
});
test("PM2.5 à une décimale, unité visible", () => {
  expect(net(f.pm25(31.26))).toBe("31,3 µg/m³");
  expect(f.pm25(undefined)).toBe("—");
});
test("silence en heures et minutes", () => {
  expect(f.silence(null)).toBe("jamais relevé");
  expect(f.silence(2 * 24 * 60 + 5)).toBe("48 h 05 min");
});
test("les instants sont affichés à l'heure de Tunis", () => {
  expect(f.dateHeure("2026-12-26T23:00:00+00:00", "Africa/Tunis")).toBe("27/12/2026 00:00");
  expect(f.dateHeure(null, "Africa/Tunis")).toBe("—");
});
test("mois civil sans décalage de fuseau", () => {
  expect(f.mois("2026-12", "long")).toBe("décembre 2026");
});
test("un solde porte toujours son signe, avec un vrai moins", () => {
  expect(net(f.solde(100))).toBe("+100 TND");
  expect(net(f.solde(-20))).toBe("−20 TND");
  expect(net(f.solde(0))).toBe("0 TND");
  expect(f.solde(null)).toBe("—");
});
