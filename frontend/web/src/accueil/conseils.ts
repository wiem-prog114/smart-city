import type { Niveau } from "./regles";

type Quatre = readonly [string, string, string, string];
/**
 * Conseils adaptés du guide américain AirNow sur les particules (EPA, 2023) : les personnes sensibles
 * raccourcissent puis évitent les efforts dehors avant les autres. Ils restent généraux.
 */
const SENSIBLE: Quatre = [
  "Vous pouvez sortir comme d’habitude.",
  "Vous pouvez sortir. Faites plus court et reposez-vous souvent.",
  "Évitez les longues sorties et les efforts dehors.",
  "Restez plutôt à l’intérieur, sans effort.",
];
export const GROUPES = {
  tous: { nom: "Tout le monde", pour: "tout le monde", conseils: [
    "Sortez et ouvrez les fenêtres comme d’habitude.",
    "Vous pouvez sortir comme d’habitude.",
    "Vous pouvez sortir, mais faites des efforts moins longs dehors.",
    "Évitez les longs efforts dehors.",
  ] as Quatre, plus: "" },
  bebe: { nom: "Bébé", pour: "un bébé", conseils: [
    "Vous pouvez promener bébé.",
    "Vous pouvez promener bébé. Faites court et restez loin des grandes routes.",
    "Évitez les longues promenades avec bébé.",
    "Gardez plutôt bébé à l’intérieur.",
  ] as Quatre, plus: "" },
  enfant: { nom: "Enfant", pour: "un enfant", conseils: [
    "Les enfants peuvent jouer dehors.",
    "Les enfants peuvent jouer dehors, avec des pauses.",
    "Préférez les jeux calmes. Évitez que les enfants courent longtemps dehors.",
    "Faites plutôt jouer les enfants à l’intérieur.",
  ] as Quatre, plus: "" },
  enceinte: { nom: "Femme enceinte", pour: "une femme enceinte", conseils: SENSIBLE, plus: "" },
  age: { nom: "Personne âgée", pour: "une personne âgée", conseils: SENSIBLE, plus: "" },
  asthme: { nom: "Asthme, allergie", pour: "une personne asthmatique ou allergique", conseils: SENSIBLE,
    plus: "Gardez votre traitement sur vous et suivez les conseils de votre médecin. Le pollen n’est pas mesuré ici." },
  nonfumeur: { nom: "Non-fumeur", pour: "une personne qui ne fume pas", conseils: SENSIBLE,
    plus: "La fumée de cigarette n’est pas mesurée ici : nous ne savons pas où l’on fume." },
  dehors: { nom: "Sport, travail dehors", pour: "le sport ou le travail dehors", conseils: [
    "Bon moment pour bouger dehors.",
    "Vous pouvez bouger dehors. Faites des pauses.",
    "Faites plus court et moins intense.",
    "Évitez les efforts dehors.",
  ] as Quatre, plus: "" },
} as const;
export type Groupe = keyof typeof GROUPES;

/** L'OMS conseille de rester au frais aux heures chaudes ; elle ne fixe pas de seuil, 30 °C est notre choix. */
export const SEUIL_CHAUD = 30;
export function conseiller(groupe: Groupe, niveau: Niveau, maximum?: number): string[] {
  const g = GROUPES[groupe];
  return [
    g.conseils[niveau],
    ...(maximum != null && maximum >= SEUIL_CHAUD ? ["Il fait chaud : buvez de l’eau et restez au frais aux heures les plus chaudes."] : []),
    ...(g.plus ? [g.plus] : []),
  ];
}
