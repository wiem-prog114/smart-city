import type { Infos } from "../types";
import { conseiller, type Groupe, GROUPES, SEUIL_CHAUD } from "./conseils";
import { type Couche, COUCHES, expliquer, peuDEcart } from "./couches";
import { type Lieu, meilleuresHeures, metres, MOT_AIR, niveau, type Quartier, REPERES } from "./regles";

export type Sujet =
  | "fragile" | "pollue" | "chaud" | "voitures" | "monde" | "quand" | "bus" | "duree" | "poubelles" | "lumiere"
  | "electricite" | "pannes" | "avis" | "climat" | "savoir" | "absent" | "urgence";
/** Boutons de la page, par besoin. */
export const THEMES: [string, [Sujet, string, string][]][] = [
  ["Ma santé", [
    ["fragile", "enfant", "Où sortir avec un enfant ou une personne fragile ?"],
    ["pollue", "arbre", "Quel quartier est le plus pollué ?"],
    ["chaud", "chaleur", "Où fait-il le plus chaud ?"],
    ["quand", "heure", "Quand vaut-il mieux sortir ?"],
    ["urgence", "urgence", "Qui appeler en cas d’urgence ?"],
  ]],
  ["Me déplacer", [
    ["bus", "bus", "Où est le bus, et quand part-il ?"],
    ["duree", "trajet", "Combien de temps dure le trajet ?"],
    ["voitures", "voiture", "Où y a-t-il le plus de voitures ?"],
    ["monde", "tous", "Où y a-t-il le plus de monde ?"],
  ]],
  ["Mon quartier et ma ville", [
    ["poubelles", "poubelle", "Où les poubelles sont-elles pleines ?"],
    ["lumiere", "lampe", "Les lampadaires éclairent-ils la nuit ?"],
    ["electricite", "eclair", "Quel quartier utilise le plus d’électricité ?"],
    ["pannes", "outil", "La ville répare-t-elle les pannes ?"],
    ["avis", "avis", "La ville écoute-t-elle les habitants ?"],
    ["climat", "feuille", "Les bus de la ville polluent-ils moins ?"],
  ]],
  ["À propos", [
    ["savoir", "savoir", "Comment le savez-vous ?"],
    ["absent", "inconnu", "Que ne savez-vous pas ?"],
  ]],
];
export const QUESTIONS = THEMES.flatMap(([, q]) => q);

export interface Reponse {
  /** La première phrase répond ; les autres expliquent. Elles sont aussi lues à voix haute. */
  phrases: string[];
  carte?: Couche;
  aussi?: Sujet;
  heures?: boolean;
}
export interface Demande {
  sujet: Sujet;
  groupe?: Groupe;
  quartier?: string;
  /** « Le moins » ou « le meilleur » plutôt que « le plus ». */
  inverse?: boolean;
  /** Arrêts et repères cités, pour les trajets. */
  lieux?: string[];
  absence?: Absence;
  /** Question sur l'heure : les départs de bus passent avant leur position. */
  heure?: boolean;
  /** Écrite librement : sans personne citée, on ne suppose pas un enfant. */
  libre?: boolean;
}

// --- Ce que la base ne mesure pas -------------------------------------------

const ABSENCES = {
  pollen: [/pollen|rhume des foins/, "Nous ne mesurons pas le pollen.", "fragile"],
  fumee: [/cigarette|tabac|fumee|chicha|\bfume/, "Nous ne mesurons pas la fumée de cigarette : nous ne savons pas où l’on fume.", "pollue"],
  bruit: [/bruit|bruyant|silence/, "Nous ne mesurons pas le bruit, mais nous comptons les voitures.", "voitures"],
  prevision: [/demain|prevision|semaine prochaine/, "Nous ne prévoyons pas l’avenir : nous montrons ce qui a été mesuré.", "quand"],
  meteo: [/pluie|pleu|\bvent\b|meteo|orage|humidite|\buv\b/, "Nous ne mesurons ni la pluie ni le vent, seulement la température.", "chaud"],
  mer: [/\bmer\b|baign|meduse|nager/, "Nous ne mesurons pas la mer : ni la propreté de l’eau, ni les vagues.", "chaud"],
  parking: [/parking|\bgarer\b|stationne/, "Nous ne savons pas où il reste des places de parking.", "voitures"],
  eau: [/\beau\b|robinet|coupure/, "Nous ne suivons ni l’eau du robinet ni les coupures.", undefined],
  ailleurs: [/monastir|msaken|enfidha|hergla|\btunis\b|sfax/, "Nous suivons seulement le Grand Sousse, de Chott Meriem à Sidi Abdelhamid.", "pollue"],
  prix: [/billet|ticket|tarif|\bprix\b/, "Nous n’avons pas le prix des bus.", "bus"],
  securite: [/securite|agress|voleur|dangereu|\bdanger/, "Nous ne mesurons pas la sécurité des quartiers.", undefined],
  soins: [/pharmac|medecin|docteur|clinique/, "Nous n’avons pas la liste des médecins ni des pharmacies.", "urgence"],
} as const satisfies Record<string, readonly [RegExp, string, Sujet | undefined]>;
export type Absence = keyof typeof ABSENCES;

// --- Comprendre une question écrite librement --------------------------------

const GROUPE: [Groupe, RegExp][] = [
  ["bebe", /bebe|nourrisson|poussette|nouveau ne/],
  ["enceinte", /enceinte|grossesse/],
  ["asthme", /asth?m|asmat|allerg|poumon|\bcoeur\b|cardia|bronch|malade|touss|\btoux\b/],
  ["age", /\bagee?s?\b|vieux|vieille|grand ?-?(mere|pere)|mamie|retraite/],
  ["enfant", /enfant|\bfils\b|\bfille\b|ecole|petits?\b/],
  ["nonfumeur", /non fumeu|fume pas/],
  ["dehors", /travaill\w* dehors|chantier|\bsport|courir|velo|jogging/],
];
/** Façons de nommer un quartier ; le plus précis d'abord. À gauche, le nom dans la base (sql/11). */
const NOMS: [string, RegExp][] = [
  ["Khezama Ouest", /k[he]*z[ae]*ma ouest/], ["Khezama", /k[he]*z[ae]*ma|sousse nord/],
  ["Plage de Hammam Sousse", /plage (de |a )?hammam/], ["Hammam Sousse, le centre", /hammam/],
  ["Chott Meriem", /ch[aou]t+e? (el )?m[ae]r/], ["El Kantaoui", /kantaoui|kantawi/], ["Tantana", /tantana/], ["Akouda, le centre", /akouda/],
  ["Kalâa Sghira", /kalaa/], ["Taïeb Mhiri", /mhiri|gare routiere/], ["Ksibet Echatt", /ksibet|zone industriel/],
  ["Sidi Abdelhamid", /abdelhamid|abdlhamid/], ["Ibn Khaldoun", /khaldoun/], ["Ali Belhaouane", /belhaou/],
  ["Boujaafar, la Corniche", /bou ?ja+far|corniche/], ["Centre-ville, la gare", /centre ville|\bgare\b|bab ?bhar|le port\b|port de sousse|trocadero/],
  ["Médina, vieille ville", /medina|vieille ville/], ["Sahloul", /sahloul/], ["Bouhsina", /bou?h?sina|stade olympique/], ["Hédi Chaker", /chaker/],
  ["Jawhara", /ja?o?u?w?hara/], ["Ezzouhour", /zouhour/], ["El Ahd El Jadid", /\bahd\b|eniso/], ["Cité Riadh", /riadh?\b/],
];
const SUJETS: [Sujet, RegExp][] = [
  ["climat", /climat|diesel|rechauffement|(bus|navettes?) .*pollu/],
  ["duree", /combien de temps|duree|trajet|combien de minutes/],
  ["bus", /\bbus\b|navette|transport|horaire|depart/],
  ["avis", /consultation|mairie|municip|budget|participer|mon avis|ecoute/],
  ["pannes", /panne|repar|entretien|technicien|travaux/],
  ["electricite", /electri|courant|energie/],
  ["poubelles", /poubelle|dechet|ordure|benne|\bsales?\b/],
  ["lumiere", /lampadaire|lumiere|eclair|\blampes?\b|sombre/],
  ["voitures", /voiture|circulation|trafic|embouteill|bouchon|encombr|camion/],
  ["monde", /foule|\bmonde\b|\bgens\b|affluence|bondee?s?\b|calme|pietons?\b/],
  ["chaud", /chaud|chaleur|temperature|froid|canicule|frais|fraiche|degre/],
  ["quand", /quand|quelle heure|quel moment|\bmatin\b|\bsoir\b/],
  ["savoir", /savez|capteur|appareil|mesure|fiable|poussiere|vrais? chiffre|donnees/],
  ["pollue", /pollu|\bair\b|respir|fenetre|propre|\bsain|meilleur quartier/],
];
const MOTS = "pollution pollue pollen poubelle poubelles dechets voiture voitures circulation trafic embouteillage chaleur chaud temperature canicule asthme allergie allergique enceinte enfant enfants cigarette lampadaire lampadaires eclairage lumiere trajet navette respirer medina jawhara riadh sahloul boujaafar plage parking kantaoui khezama akouda hammam bouhsina meriem capteur quand quartier bruit foule".split(" ");

function proche(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [ra, rb] = [a.slice(i), b.slice(i)];
  return ra.slice(1) === rb || ra === rb.slice(1) || ra.slice(1) === rb.slice(1);
}
/** Minuscules sans accents, puis une faute de frappe corrigée par mot de cinq lettres ou plus. */
export const simplifier = (texte: string) =>
  texte.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/œ/gi, "oe").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
    .split(" ").map((m) => (m.length < 5 || MOTS.includes(m) ? m : MOTS.find((x) => x.length > 4 && x[0] === m[0] && proche(m, x)) ?? m)).join(" ");

/** `mien` : quartier déjà choisi, pour « chez moi » ou « je peux sortir ? ». */
export function comprendre(texte: string, tous: Quartier[], mien: string | null = null): Demande | null {
  const s = simplifier(texte);
  const trouve = <C extends string>(liste: [C, RegExp][]) => liste.find(([, r]) => r.test(s))?.[0];
  if (/urgence|\bsamu\b|secours|ambulance|pompier|etouff|mal a respirer|respire mal|\bpolice\b|incendie|accident/.test(s)) return { sujet: "urgence" };
  const groupe = trouve(GROUPE);
  const cites = REPERES.map((r) => ({ r, i: s.search(r.cherche) })).filter((x) => x.i >= 0 && !(x.r.nom === "Sahloul" && /hopital/.test(s)))
    .sort((a, b) => a.i - b.i).map((x) => x.r);
  const quartier = NOMS.flatMap(([nom, r]) => (r.test(s) ? tous.find((q) => q.nom === nom) ?? [] : []))[0];
  const chezMoi = !quartier && !/\bou\b/.test(s) && /fenetre|chez (moi|nous)|mon quartier|\bici\b|aujourd|sortir/.test(s) ? mien ?? undefined : undefined;
  const base: Omit<Demande, "sujet"> = {
    groupe, quartier: quartier?.nom ?? chezMoi, libre: true, heure: /quand|heure|horaire|prochain|depart/.test(s), lieux: cites.map((r) => r.nom),
    inverse: /\bmoins\b|calme|meilleur|propre|\bpur\b|frais|fraiche|froid|\bbon(ne)?\b|\bsain/.test(s) && !/\bpas (bon|propre|sain)|moins (bon|propre|sain)/.test(s),
  };
  const absence = (Object.keys(ABSENCES) as Absence[]).find((c) => ABSENCES[c][0].test(s) && !(c === "fumee" && groupe === "nonfumeur") && !(groupe && c === "securite"));
  if (absence) return { sujet: "absent", absence, ...base };
  const sujet = trouve(SUJETS);
  if (groupe && (!sujet || sujet === "pollue" || sujet === "monde") && !base.quartier) return { sujet: "fragile", ...base };
  if (sujet) return { sujet, ...base };
  if (base.quartier) return { sujet: "pollue", ...base };
  if (groupe || /sortir|promen|balade|jouer|\bparc\b|marcher/.test(s)) return { sujet: "fragile", ...base };
  return null;
}

// --- Répondre ----------------------------------------------------------------

const entier = (v: number) => Math.round(v).toLocaleString("fr-FR");
const liste = (noms: string[]) => (noms.length < 2 ? noms.join("") : `${noms.slice(0, -1).join(", ")} et ${noms.at(-1)}`);
/** Au plus quatre noms : au-delà, une énumération ne se lit plus. */
const nonMesures = (noms: string[], suite = "") => (!noms.length ? [] : noms.length > 4 ? [`${noms.length} autres quartiers ne sont pas mesurés${suite}.`] : [`${liste(noms)} : pas mesuré${suite}.`]);
/** « Sahloul (Sousse Jawhara) » : le quartier, puis où il est. */
const situer = (x: Quartier) => (x.zone && !x.nom.includes(x.zone.replace("Sousse ", "")) ? `${x.nom} (${x.zone})` : x.nom);
const RIEN = "Aucun appareil n’a donné ce chiffre récemment. Nous ne savons pas.";
const DIT = {
  pollue: { couche: "air", plus: "Le plus pollué", moins: "Le moins pollué" },
  chaud: { couche: "chaleur", plus: "Le plus chaud", moins: "Le moins chaud" },
  voitures: { couche: "voitures", plus: "Le plus de voitures", moins: "Le moins de voitures" },
  monde: { couche: "monde", plus: "Le plus de monde", moins: "Le moins de monde" },
  poubelles: { couche: "poubelles", plus: "Les poubelles les plus pleines", moins: "Les poubelles les moins pleines" },
} as const;

const PROCHE_M = 4000;
export interface Contexte {
  d: Infos;
  tous: Quartier[];
  groupe: Groupe;
  /** Quartier choisi par la personne. */
  mien?: Quartier | null;
  /** Une phrase par bus, déjà triée du plus proche au plus lointain. */
  bus: string[];
}

export function repondre(q: Demande, { d, tous, groupe: choisi, mien, bus }: Contexte): Reponse {
  const groupe = q.groupe ?? choisi;
  const zone = tous.find((x) => x.nom === q.quartier);
  switch (q.sujet) {
    case "pollue": case "chaud": case "voitures": case "monde": case "poubelles": {
      const { couche, plus, moins } = DIT[q.sujet];
      const c = COUCHES[couche];
      if (zone) return {
        phrases: [
          ...expliquer(couche, zone, tous),
          ...(q.sujet === "pollue" && zone.pm25 != null ? conseiller(groupe, niveau(zone.pm25), zone.chaleur?.maximum) : []),
        ],
        carte: couche,
      };
      // Une estimation ne départage pas des quartiers mesurés.
      const mesures = tous.filter((x) => c.valeur(x) != null && !(couche === "air" && x.estime)).sort((a, b) => c.valeur(b)! - c.valeur(a)!);
      if (!mesures.length) return { phrases: [RIEN] };
      const dire = (x: Quartier) => {
        const v = c.valeur(x)!;
        return couche === "air" ? `${situer(x)}. L’air y est ${MOT_AIR[niveau(v)]}` : couche === "chaleur" ? `${situer(x)}, ${entier(v)} degrés en ce moment`
          : couche === "voitures" ? `${situer(x)}, environ ${entier(v)} par heure, surtout vers ${x.voitures!.pointe} h` : couche === "monde" ? `${situer(x)}, environ ${entier(v)} personnes par heure, surtout vers ${x.pietons!.pointe} h` : `${situer(x)}, remplies à ${entier(v)} %`;
      };
      const [haut, bas] = [`${plus} : ${dire(mesures[0]!)}.`, `${moins} : ${dire(mesures.at(-1)!)}.`];
      const sans = tous.filter((x) => !mesures.includes(x)).map((x) => x.nom);
      return {
        phrases: [
          ...(mesures.length === 1 ? [`Un seul quartier est mesuré : ${dire(mesures[0]!)}.`] : q.inverse ? [bas, haut] : [haut, bas]),
          ...(q.sujet === "chaud" && mesures[0]!.chaleur!.maximum >= SEUIL_CHAUD ? ["Buvez de l’eau et restez au frais aux heures les plus chaudes."] : []),
          ...(q.sujet === "chaud" && mesures.length > 1 && peuDEcart(mesures) ? ["L’écart est petit : il fait presque pareil partout."] : []),
          ...nonMesures(sans),
        ],
        carte: couche,
      };
    }
    case "fragile": {
      // Conseiller Chott Meriem à une famille de Sidi Abdelhamid n'aiderait pas : on cherche d'abord près de chez elle.
      const pres = zone ?? mien;
      const proches = pres ? tous.filter((x) => metres(x as Lieu, pres as Lieu) <= PROCHE_M) : tous;
      const autour = proches.some((x) => x.pm25 != null && !x.estime) ? proches : tous;
      const ici = pres && autour === proches ? `, près de ${zone ? zone.nom : "chez vous"}` : "";
      const mesures = autour.filter((x) => x.pm25 != null && !x.estime).sort((a, b) => a.pm25! - b.pm25!);
      if (!mesures.length) return { phrases: [RIEN] };
      const [mieux, pire] = [mesures[0]!, mesures.at(-1)!];
      const foule = autour.filter((x) => x.pietons).sort((a, b) => b.pietons!.parHeure - a.pietons!.parHeure)[0];
      const g = groupe === "tous" && !q.libre ? "enfant" : groupe;
      const n = niveau(mieux.pm25!);
      const sans = autour.filter((x) => !mesures.includes(x)).map((x) => x.nom);
      return {
        phrases: [
          `Pour ${GROUPES[g].pour}${ici}, préférez ${situer(mieux)} : c’est l’air le moins pollué que nous avons mesuré. Il est ${MOT_AIR[n]}.`,
          ...conseiller(g, n, mieux.chaleur?.maximum),
          ...(pire !== mieux ? [`Évitez plutôt ${pire.nom} : l’air y est ${MOT_AIR[niveau(pire.pm25!)]}${foule === pire ? ", et c’est là qu’il y a le plus de monde" : ""}.`] : []),
          ...nonMesures(sans, ", nous ne pouvons pas conseiller"),
        ],
        carte: "air",
        aussi: "quand",
      };
    }
    case "quand": {
      const h = meilleuresHeures(d.sources.profil.lignes);
      if (!h) return { phrases: ["Il n’y a pas assez de mesures cette semaine pour répondre."] };
      const chaud = tous.some((x) => (x.chaleur?.maximum ?? 0) >= SEUIL_CHAUD);
      return {
        phrases: [
          `Plutôt entre ${h.bon.debut} h et ${h.bon.fin} h. L’air est le moins bon entre ${h.mauvais.debut} h et ${h.mauvais.fin} h.`,
          ...(chaud ? ["Il fait chaud : évitez aussi les heures les plus chaudes de la journée."] : []),
          "C’est ce qu’on a vu en journée, dans toute la ville, ces 7 derniers jours. Demain peut être différent.",
        ],
        heures: true,
      };
    }
    case "bus": {
      const heure = (s: string) => new Date(s).toLocaleString("fr-FR", { timeZone: d.fuseau, weekday: "long", hour: "numeric", minute: "2-digit" });
      const departs = (d.vie?.departs.lignes ?? []).filter((x) => Date.parse(x.date_depart) > Date.now());
      const prevus = departs.map((x) => `Prochain départ de « ${x.origine} » vers « ${x.destination} » : ${heure(x.date_depart)}.`);
      return {
        phrases: [
          ...(q.heure ? [...prevus, ...(prevus.length ? [] : ["Nous n’avons pas de départ prévu."]), ...bus] : [...(bus.length ? bus : ["Nous n’avons pas la position des bus pour le moment."]), ...prevus]),
        ],
        carte: bus.length ? "bus" : undefined,
      };
    }
    case "duree": {
      const tousTrajets = d.vie?.durees.lignes ?? [];
      const l = q.lieux ?? [];
      const cites = tousTrajets.filter((t) => l.length && l.every((x) => x === t.origine || x === t.destination));
      cites.sort((a, b) => Number(b.origine === l[0]) - Number(a.origine === l[0]));
      const partiels = tousTrajets.filter((t) => l.some((x) => x === t.origine || x === t.destination));
      const retenus = cites.length ? cites : partiels.length ? partiels : tousTrajets;
      if (!retenus.length) return { phrases: ["Nous n’avons pas de trajet enregistré."] };
      return {
        phrases: [
          ...(l.length > 1 && !cites.length ? [`Nous n’avons pas de trajet entre ${l[0]} et ${l[1]}. En voici d’autres.`] : []),
          ...retenus.map((t) => `De « ${t.origine} » à « ${t.destination} » : environ ${entier(t.duree_min)} minutes.`),
          "Ce sont les durées moyennes des bus et navettes déjà passés, sans l’attente.",
        ],
      };
    }
    case "lumiere": {
      const l = d.vie?.eclairage.lignes ?? [];
      if (!l.length) return { phrases: [RIEN] };
      const [oui, non] = [l.filter((x) => x.lux_nuit >= 5), l.filter((x) => x.lux_nuit < 5)].map((g) => g.map((x) => x.secteur)) as [string[], string[]];
      const sans = tous.filter((x) => !l.some((e) => e.secteur === x.nom)).map((x) => x.nom);
      return { phrases: [
        ...(oui.length ? [`Oui, à ${liste(oui)} : les lampadaires suivis éclairaient la nuit dernière.`] : []),
        ...(non.length ? [`À ${liste(non)}, il faisait presque noir la nuit dernière.`] : []),
        ...nonMesures(sans),
        "Nous suivons quelques lampadaires, pas toutes les rues.",
      ] };
    }
    case "electricite": {
      const l = [...(d.vie?.electricite.lignes ?? [])].sort((a, b) => b.puissance - a.puissance);
      const [haut, bas] = [l[0], l.at(-1)];
      if (!haut || !bas) return { phrases: [RIEN] };
      const sans = tous.filter((x) => !l.some((e) => e.secteur === x.nom)).map((x) => x.nom);
      return { phrases: [
        l.length < 2 ? `Un seul quartier est mesuré : ${haut.secteur}.`
          : `${haut.secteur}. On y utilise ${entier(100 * (haut.puissance / bas.puissance - 1))} % d’électricité de plus qu’à ${bas.secteur}, le quartier qui en utilise le moins.`,
        "Nous suivons quelques compteurs de la ville, pas celui de votre maison.",
        ...nonMesures(sans),
      ] };
    }
    case "pannes": {
      const v = d.sources.predictif.lignes[0];
      const parc = d.sources.dispo.lignes.filter((x) => !zone || x.arrondissement === (zone.zone ?? zone.nom));
      const [total, actifs] = parc.reduce(([t, a], x) => [t + x.total, a + x.actifs], [0, 0]);
      return { phrases: [
        `${zone ? `${zone.zone ?? zone.nom} : ` : ""}${actifs} appareils de la ville sur ${total} fonctionnent. Les autres sont en panne ou en réparation.`,
        ...(zone ? [] : parc.map((x) => `${x.arrondissement} : ${x.actifs} sur ${x.total}.`)),
        v?.nb_interventions ? `Ce mois-ci, ${v.nb_interventions} ${v.nb_interventions > 1 ? "visites ont été faites" : "visite a été faite"} pour éviter une panne. La ville espère économiser ${entier(v.economie_tnd)} dinars.`
          : "Pas encore de visite pour éviter une panne ce mois-ci.",
        "Pour chaque réparation, un technicien intervient et un autre vérifie.",
      ] };
    }
    case "avis": {
      const l = d.vie?.consultations.lignes ?? [];
      if (!l.length) return { phrases: ["Aucune consultation des habitants n’est enregistrée."] };
      const jour = (s: string) => new Date(`${s}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
      return { phrases: [
        "Oui, elle leur demande leur avis. Voici les dernières consultations.",
        ...l.map((c) => `${c.intitule}, le ${jour(c.date_consultation)} : ${c.participants} ${c.participants > 1 ? "habitants ont participé" : "habitant a participé"}.`),
        "Nous ne connaissons pas la date de la prochaine.",
      ] };
    }
    case "climat": {
      const t = d.sources.trajets.lignes[0];
      if (!t) return { phrases: ["Nous n’avons pas de trajet enregistré."] };
      return { phrases: [
        "Oui, selon nos calculs, moins qu’un véhicule diesel ordinaire.",
        `Le meilleur trajet, de « ${t.origine} » à « ${t.destination} », a évité ${t.economie_co2_kg.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} kg de gaz qui réchauffent le climat.`,
      ] };
    }
    case "savoir": return { phrases: [
      "Des appareils placés dans les quartiers mesurent l’air, la température, les voitures, les passants, les poubelles, l’électricité et l’éclairage.",
      "Pour l’air, ils comptent les poussières très fines, celles qui entrent dans les poumons. L’Organisation mondiale de la santé donne une limite. « Bon » veut dire sous cette limite, « mauvais » bien au-dessus.",
      "Nos conseils viennent de guides de santé publics. Ils ne remplacent pas un médecin.",
      "Attention : c’est un projet d’étudiants. Les chiffres sont des exemples, pas de vraies mesures.",
      ...(d.direct ? ["En ce moment, un programme imite les appareils et les bus."] : []),
    ] };
    case "urgence": return { phrases: ["Difficulté à respirer, malaise : appelez le SAMU, 190.", "Feu, accident : protection civile, 198.", "Danger, agression : police, 197."] };
    case "absent": {
      if (!q.absence) return { phrases: [
        "Nous ne mesurons pas le pollen, la fumée de cigarette, le bruit, la pluie, le vent, la mer, ni les places de parking.",
        "Dans un quartier sans appareil, nous disons : pas mesuré.",
      ] };
      const [, phrase, aussi] = ABSENCES[q.absence];
      const suite = aussi && aussi !== "urgence" ? repondre({ ...q, sujet: aussi, absence: undefined }, { d, tous, groupe: choisi, mien, bus }) : null;
      // Une allergie citée avec la foule appelle aussi le conseil pour les personnes fragiles.
      return { ...suite, phrases: [phrase, ...(suite?.phrases ?? [])], aussi: q.groupe && aussi !== "fragile" ? "fragile" : aussi === "urgence" ? "urgence" : suite?.aussi };
    }
  }
}
