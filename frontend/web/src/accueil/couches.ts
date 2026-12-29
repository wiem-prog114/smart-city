import { niveau, MOT_AIR, type Quartier } from "./regles";

export type Couche = "air" | "chaleur" | "voitures" | "monde" | "poubelles" | "bus";
const entier = (v: number) => Math.round(v).toLocaleString("fr-FR");
const majuscule = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** 15 est la limite journalière conseillée par l'Organisation mondiale de la santé. */
const fois = (r: number) => (r < 1.2 ? "un peu plus" : r < 1.8 ? "nettement plus" : r < 2.3 ? "environ deux fois plus" : r < 2.8 ? "plus de deux fois plus" : `environ ${entier(r)} fois plus`);

interface Definition {
  nom: string;
  dessin: "arbre" | "chaleur" | "voiture" | "tous" | "poubelle";
  phrase: string;
  /** Du plus clair au plus chargé ; bornes hautes exclues, choisies par nous sauf pour l'air (OMS). */
  mots: readonly string[];
  bornes: readonly number[];
  valeur: (q: Quartier) => number | null;
  court: (v: number) => string;
}
export const COUCHES: Record<Exclude<Couche, "bus">, Definition> = {
  air: {
    nom: "Air", dessin: "arbre", phrase: "La couleur montre si l’air est bon ou mauvais à respirer, depuis hier.",
    mots: MOT_AIR, bornes: [15, 25, 50], valeur: (q) => q.pm25, court: entier,
  },
  chaleur: {
    nom: "Chaleur", dessin: "chaleur", phrase: "Le chiffre est la température de l’air en ce moment.",
    mots: ["frais", "doux", "chaud", "très chaud"], bornes: [15, 25, 30], valeur: (q) => q.chaleur?.maintenant ?? null, court: (v) => `${entier(v)}°`,
  },
  voitures: {
    nom: "Voitures", dessin: "voiture", phrase: "Le chiffre est le nombre de voitures qui passent en une heure, en moyenne depuis hier.",
    mots: ["peu", "assez", "beaucoup"], bornes: [100, 170], valeur: (q) => q.voitures?.parHeure ?? null, court: entier,
  },
  monde: {
    nom: "Monde", dessin: "tous", phrase: "Le chiffre est le nombre de personnes qui passent à pied en une heure, en moyenne depuis hier.",
    mots: ["peu", "assez", "beaucoup"], bornes: [100, 200], valeur: (q) => q.pietons?.parHeure ?? null, court: entier,
  },
  poubelles: {
    nom: "Poubelles", dessin: "poubelle", phrase: "Le chiffre dit si les poubelles sont pleines : 100 % veut dire pleine.",
    mots: ["de la place", "bien remplies", "presque pleines"], bornes: [50, 80], valeur: (q) => q.poubelles, court: (v) => `${entier(v)} %`,
  },
};
export const rang = (couche: Exclude<Couche, "bus">, v: number) =>
  couche === "air" ? niveau(v) : COUCHES[couche].bornes.filter((b) => v >= b).length;

/** Moins de deux degrés entre les quartiers : on le dit, pour ne pas laisser croire à un îlot de chaleur. */
export function peuDEcart(tous: Quartier[]) {
  const v = tous.flatMap((q) => q.chaleur?.maintenant ?? []);
  return Math.max(...v) - Math.min(...v) < 2;
}

/** Pourquoi ce quartier a cette couleur, en une ou deux phrases. */
export function expliquer(couche: Exclude<Couche, "bus">, q: Quartier, tous: Quartier[]): string[] {
  const c = COUCHES[couche];
  const v = c.valeur(q);
  if (v == null) return [`${q.nom} est en gris : aucun appareil n’y a donné ce chiffre récemment. Nous ne savons pas.`];
  const autres = tous.flatMap((x) => (couche === "air" && x.estime ? [] : c.valeur(x) ?? []));
  const place = !(couche === "air" && q.estime) && autres.length > 1
    ? v === Math.max(...autres) ? "le plus" : v === Math.min(...autres) ? "le moins" : "" : "";
  const parmi = " des quartiers mesurés";
  if (couche === "air") return [
    `${q.nom} : l’air est ${MOT_AIR[niveau(v)]}. ${q.estime ? "Aucun appareil n’y a mesuré l’air : c’est une estimation, d’après les quartiers voisins." : v <= 15
      ? "Il y a peu de poussières, moins que la limite conseillée pour la santé."
      : `Il y a ${fois(v / 15)} de poussières que la limite conseillée pour la santé.`}`,
    ...(place ? [`C’est l’air ${place} pollué${parmi}.`] : []),
  ];
  if (couche === "chaleur") return [
    `${q.nom} : il fait ${entier(v)} degrés, c’est ${c.mots[rang(couche, v)]}. Depuis hier, la température est montée à ${entier(q.chaleur!.maximum)} degrés.`,
    ...(place ? [`C’est ${place} chaud${parmi}${peuDEcart(tous) ? ", mais de peu" : ""}.`] : []),
  ];
  if (couche === "voitures") return [
    `${q.nom} : environ ${entier(v)} voitures passent en une heure devant nos compteurs. Il y en a le plus vers ${q.voitures!.pointe} h.`,
    ...(place ? [`${majuscule(place)} de voitures${parmi}. Près des grandes routes, l’air est souvent moins bon.`] : []),
  ];
  if (couche === "monde") return [
    `${q.nom} : environ ${entier(v)} personnes passent à pied en une heure devant nos compteurs. Il y a le plus de monde vers ${q.pietons!.pointe} h.`,
    ...(place ? [`${majuscule(place)} de monde${parmi}.`] : []),
  ];
  return [`${q.nom} : les poubelles suivies sont remplies à ${entier(v)} %. ${v >= 80 ? "Elles sont presque pleines." : "Il reste de la place."}`];
}
