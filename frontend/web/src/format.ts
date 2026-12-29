/** Formats d'affichage. Les données ne sont jamais arrondies ailleurs qu'ici. */

/** Valeur absente (NULL, aucun résultat), jamais confondue avec 0. */
export const VIDE = "—";

/** Repère journalier de l'OMS (2021) pour les PM2.5, en µg/m³. Pas un seuil réglementaire. */
export const REPERE_OMS = 15;

type Nombre = number | null | undefined;

const nombre = (valeur: Nombre, min: number, max: number) =>
  valeur == null || Number.isNaN(valeur)
    ? VIDE
    : valeur.toLocaleString("fr-FR", { minimumFractionDigits: min, maximumFractionDigits: max });

export const entier = (v: Nombre) => nombre(v, 0, 0);
export const decimal = (v: Nombre) => nombre(v, 1, 1);

const avecUnite = (texte: string, unite: string) => (texte === VIDE ? VIDE : `${texte}\u00a0${unite}`);

export const pm25 = (v: Nombre) => avecUnite(decimal(v), "µg/m³");
export const kgCo2 = (v: Nombre) => avecUnite(nombre(v, 2, 2), "kg");
export const score = (v: Nombre) => nombre(v, 0, 1);
/** Montant en TND, au millime près si nécessaire. */
export const tnd = (v: Nombre) => avecUnite(nombre(v, 0, 3), "TND");
/** Solde : le signe est toujours visible, avec un vrai signe moins. */
export const solde = (v: Nombre) => (v != null && v > 0 ? "+" : "") + tnd(v).replace("-", "−");
/** Taux NULL (zone sans capteur, 0/0) : « — », jamais 0 %. */
export const taux = (v: Nombre) => avecUnite(nombre(v, 0, 2), "%");

export function silence(minutes: number | null): string {
  if (minutes == null) return "jamais relevé";
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

/** « il y a 3 min », à partir de deux instants. */
export function ilYA(iso: string, maintenant: string): string {
  const min = Math.max(0, Math.floor((Date.parse(maintenant) - Date.parse(iso)) / 60000));
  if (min < 1) return "à l’instant";
  return min < 60 ? `il y a ${min}\u00a0min` : `il y a ${Math.floor(min / 60)}\u00a0h`;
}

/** Motifs écrits par v_priorite_maintenance : « 1 panne(s) » devient « 1 panne ». */
export const motifs = (texte: string) =>
  typographier(texte)
    .replace(/(\d+) (\p{L}+)\(s\)/gu, (_, n: string, mot: string) => pluriel(Number(n), mot))
    .replace(/ (?=[%;:])/g, "\u00a0");

export function dateHeure(iso: string | null, fuseau: string, secondes = false): string {
  if (!iso) return VIDE;
  return new Date(iso).toLocaleString("fr-FR", {
    timeZone: fuseau,
    dateStyle: "short",
    timeStyle: secondes ? "medium" : "short",
  });
}

export const heure = (iso: string, fuseau: string) =>
  new Date(iso).toLocaleTimeString("fr-FR", { timeZone: fuseau });

/** Les messages du serveur utilisent l'apostrophe droite. */
export const typographier = (texte: string) => texte.replaceAll("'", "’");

/** « 2026-12 » → « déc. 2026 ». */
export function mois(code: string, style: "short" | "long" = "short"): string {
  const [annee, numero] = code.split("-").map(Number);
  return new Date(Date.UTC(annee!, numero! - 1, 1)).toLocaleDateString("fr-FR", {
    month: style,
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Les quatre derniers caractères suffisent à distinguer les capteurs à l'écran. */
export const numeroCapteur = (uuid: string) => uuid.slice(-4);

export const pluriel = (n: number, singulier: string, pluriels = `${singulier}s`) =>
  `${entier(n)}\u00a0${n > 1 ? pluriels : singulier}`;
