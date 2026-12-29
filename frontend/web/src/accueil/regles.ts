import { projeter } from "../carte/projection";
import type { Heure, Infos, Vehicule } from "../types";

/**
 * Quatre mots pour la moyenne de PM2.5 sur 24 h. Bornes : valeur guide de l'OMS (15 µg/m³) puis
 * deux de ses cibles intermédiaires journalières (25 et 50), lignes directrices de 2021.
 */
export type Niveau = 0 | 1 | 2 | 3;
export const niveau = (pm25: number): Niveau => {
  const v = Math.round(pm25 * 10) / 10; // le chiffre affiché au tableau de bord : les deux pages disent la même chose
  return v <= 15 ? 0 : v <= 25 ? 1 : v <= 50 ? 2 : 3;
};

export interface Quartier {
  nom: string;
  pm25: number | null;
  /** Calculé d'après les voisins : aucun appareil ne l'a mesuré. */
  estime: boolean;
  /** Arrondissement d'un quartier ; null si c'en est un. */
  zone: string | null;
  longitude: number | null;
  latitude: number | null;
  /** Absents (null) quand aucun appareil récent ne les mesure : « pas mesuré », jamais zéro. */
  chaleur: { maintenant: number; maximum: number } | null;
  voitures: { parHeure: number; pointe: number } | null;
  pietons: { parHeure: number; pointe: number } | null;
  poubelles: number | null;
}

export const MOT_AIR = ["bon", "moyen", "mauvais", "très mauvais"] as const;

const centre = (l: Lieu[]) => ({
  longitude: l.reduce((s, c) => s + c.longitude, 0) / l.length,
  latitude: l.reduce((s, c) => s + c.latitude, 0) / l.length,
});

const RIEN = { chaleur: null, voitures: null, pietons: null, poubelles: null };

/** Les quartiers que l'habitant connaît. Sans sql/11, il ne reste que les arrondissements et l'air. */
export function quartiers(d: Infos): Quartier[] {
  const v = d.vie;
  if (!v) return zones(d, []);
  return v.secteurs.lignes.map(({ secteur: nom, arrondissement: zone, latitude, longitude }) => {
    const du = <L extends { secteur: string }>(lignes: L[]) => lignes.find((x) => x.secteur === nom);
    const passages = (code: string) => {
      const p = v.passages.lignes.find((x) => x.secteur === nom && x.code_grandeur === code);
      return p ? { parHeure: p.par_heure, pointe: p.heure_pointe } : null;
    };
    const [air, ch] = [du(v.air.lignes), du(v.chaleur.lignes)];
    return {
      nom, zone, latitude, longitude,
      pm25: air?.pm25 ?? null,
      estime: air?.estime ?? false,
      chaleur: ch ? { maintenant: ch.temperature, maximum: ch.maximum_24h } : null,
      voitures: passages("DEBIT"),
      pietons: passages("PIETONS"),
      poubelles: du(v.dechets.lignes)?.remplissage_pct ?? null,
    };
  });
}

/** Les arrondissements, vus de loin : la moyenne de leurs quartiers mesurés. */
export function zones(d: Infos, secteurs: Quartier[]): Quartier[] {
  return d.sources.dispo.lignes.map(({ arrondissement: nom }) => {
    const siens = secteurs.filter((s) => s.zone === nom);
    const sondes = d.sources.carte.lignes.filter((c) => c.arrondissement === nom);
    const mesure = d.sources.zones.lignes.find((z) => z.arrondissement === nom);
    const e = d.pilotage?.estimation.lignes.find((x) => x.arrondissement === nom);
    const place = siens.length ? centre(siens as Lieu[]) : sondes.length ? centre(sondes) : e;
    const moyenne = <T,>(lire: (s: Quartier) => T | null, faire: (l: T[]) => T) => {
      const l = siens.flatMap((s) => lire(s) ?? []) as T[];
      return l.length ? faire(l) : null;
    };
    const moy = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;
    const passages = (l: { parHeure: number; pointe: number }[]) => ({
      parHeure: moy(l.map((x) => x.parHeure)), pointe: [...l].sort((a, b) => b.parHeure - a.parHeure)[0]!.pointe,
    });
    return {
      ...RIEN, nom, zone: null,
      pm25: mesure?.pm25_moyen ?? e?.pm25_estime ?? null,
      estime: !mesure,
      longitude: place?.longitude ?? null,
      latitude: place?.latitude ?? null,
      chaleur: moyenne((s) => s.chaleur, (l) => ({ maintenant: moy(l.map((x) => x.maintenant)), maximum: Math.max(...l.map((x) => x.maximum)) })),
      voitures: moyenne((s) => s.voitures, passages),
      pietons: moyenne((s) => s.pietons, passages),
      poubelles: moyenne((s) => s.poubelles, moy),
    };
  });
}

export type Lieu = { longitude: number; latitude: number };
export function metres(a: Lieu, b: Lieu) {
  const [p, q] = [projeter(a.longitude, a.latitude), projeter(b.longitude, b.latitude)];
  return Math.hypot(p.x - q.x, p.y - q.y);
}

/** Au-delà, on ne dit pas à quelqu'un que ce quartier est le sien. */
export const PORTEE_M = 5000;
export function quartierProche(ici: Lieu, tous: Quartier[]): Quartier | null {
  const situes = tous.flatMap((q) => (q.longitude == null || q.latitude == null ? [] : [{ q, m: metres(ici, { longitude: q.longitude, latitude: q.latitude }) }]));
  const plusProche = situes.sort((a, b) => a.m - b.m)[0];
  return plusProche && plusProche.m <= PORTEE_M ? plusProche.q : null;
}

/** Trois heures de suite, entre 7 h et 20 h, où l'air est en moyenne le plus léger, et le plus chargé. */
export function meilleuresHeures(profil: Heure[]) {
  const par = new Map(profil.map((h) => [h.heure, h.pm25_moyen]));
  const creneaux = [];
  for (let h = 7; h <= 17; h++) {
    const v = [par.get(h), par.get(h + 1), par.get(h + 2)];
    if (v.every((x) => x != null)) creneaux.push({ debut: h, fin: h + 3, moyenne: (v as number[]).reduce((a, b) => a + b, 0) / 3 });
  }
  if (!creneaux.length) return null;
  const tri = [...creneaux].sort((a, b) => a.moyenne - b.moyenne);
  return { bon: tri[0]!, mauvais: tri.at(-1)! };
}

/** Repères réels de Sousse, aux mêmes noms et coordonnées que sql/03_data.sql. */
export const REPERES = [
  { nom: "Gare de Sousse", de: "de la gare", cherche: /\bgare\b/, latitude: 35.829, longitude: 10.6365 },
  { nom: "Port de Sousse", de: "du port", cherche: /\bport\b/, latitude: 35.823, longitude: 10.643 },
  { nom: "Bab Bhar", de: "de Bab Bhar", cherche: /bab ?bhar/, latitude: 35.8275, longitude: 10.6395 },
  { nom: "Boujaafar", de: "de Boujaafar", cherche: /bou ?ja+far|corniche/, latitude: 35.835, longitude: 10.6385 },
  { nom: "Jawhara", de: "de Jawhara", cherche: /ja?whara/, latitude: 35.827, longitude: 10.607 },
  { nom: "Hôpital Sahloul", de: "de l’hôpital Sahloul", cherche: /hopital/, latitude: 35.837, longitude: 10.59 },
  { nom: "Riadh", de: "de Riadh", cherche: /riadh?\b/, latitude: 35.7958, longitude: 10.596 },
  { nom: "Zone industrielle", de: "de la zone industrielle", cherche: /zone industriel/, latitude: 35.79, longitude: 10.655 },
  { nom: "Médina", de: "de la médina", cherche: /medina/, latitude: 35.8251, longitude: 10.6372 },
  { nom: "Sahloul", de: "de Sahloul", cherche: /sahloul/, latitude: 35.836, longitude: 10.595 },
];
export const repereProche = (v: Lieu) => REPERES.map((r) => ({ de: r.de, m: metres(v, r) })).sort((a, b) => a.m - b.m)[0]!;

/** Les utilitaires transportent du matériel : on ne les propose pas aux passagers. */
export const pourPassagers = (v: Vehicule) => !/utilitaire/i.test(v.type);
