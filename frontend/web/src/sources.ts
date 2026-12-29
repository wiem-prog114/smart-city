import * as f from "./format";
import type { CleSource, Lignes } from "./types";

export interface Colonne<L> {
  cle: keyof L & string;
  titre: string;
  texte?: (valeur: never, fuseau: string) => string;
  nombre?: boolean;
}
interface Description<L> {
  /** Vue du contrat, ou requête de sql/07_analyses.sql. */
  origine: string;
  titre: string;
  /** Règle de calcul, d'après docs/contrat_vues.md et docs/hypotheses.md. */
  regle: string;
  colonnes: Colonne<L>[];
}

const analyse = (n: number) => `sql/07_analyses.sql, requête ${n}`;
const heure = (h: number) => `${h} h`;

export const DESCRIPTIONS: { [C in CleSource]: Description<Lignes[C]> } = {
  carte: {
    origine: "v_carte_pollution",
    titre: "Moyenne par capteur",
    regle:
      "Une ligne par capteur, avec sa moyenne de PM2.5 sur (maintenant − 24 h, maintenant]. Un capteur sans relevé dans cette fenêtre n’a pas de ligne : une absence de mesure n’est pas une pollution nulle.",
    colonnes: [
      { cle: "uuid_capteur", titre: "Capteur", texte: f.numeroCapteur },
      { cle: "arrondissement", titre: "Arrondissement" },
      { cle: "latitude", titre: "Latitude", nombre: true },
      { cle: "longitude", titre: "Longitude", nombre: true },
      { cle: "pm25_moyen", titre: "PM2.5 (µg/m³)", texte: f.decimal, nombre: true },
    ],
  },
  zones: {
    origine: "v_zones_polluees",
    titre: "Moyenne par arrondissement",
    regle:
      "Moyenne de toutes les mesures PM2.5 de l’arrondissement sur 24 h. Chaque mesure a le même poids : ce n’est pas une moyenne de moyennes.",
    colonnes: [
      { cle: "arrondissement", titre: "Arrondissement" },
      { cle: "pm25_moyen", titre: "PM2.5 (µg/m³)", texte: f.decimal, nombre: true },
    ],
  },
  dispo: {
    origine: "v_disponibilite",
    titre: "Disponibilité par arrondissement",
    regle:
      "100 × capteurs actifs / tous les capteurs, selon leur statut actuel. Un arrondissement sans capteur garde sa ligne avec un taux NULL, affiché « — » : 0/0 n’est pas 0 %.",
    colonnes: [
      { cle: "arrondissement", titre: "Arrondissement" },
      { cle: "actifs", titre: "Actifs", nombre: true },
      { cle: "total", titre: "Total", nombre: true },
      { cle: "taux_pct", titre: "Taux", texte: f.taux, nombre: true },
    ],
  },
  predictif: {
    origine: "v_predictif_mois",
    titre: "Maintenance prédictive du mois",
    regle:
      "Interventions prédictives du 1er du mois, 00:00 à Tunis, jusqu’à maintenant, quel que soit le statut IA. L’économie est la somme des estimations, pas une économie constatée. La vue renvoie toujours une ligne, (0, 0) au besoin.",
    colonnes: [
      { cle: "nb_interventions", titre: "Interventions", nombre: true },
      { cle: "economie_tnd", titre: "Économie estimée", texte: f.tnd, nombre: true },
    ],
  },
  citoyens: {
    origine: "v_citoyens_engages",
    titre: "Dix premiers citoyens",
    regle: "Au plus dix citoyens, par score d’engagement décroissant. Les ex æquo sont départagés par identifiant croissant.",
    colonnes: [
      { cle: "id_citoyen", titre: "N°", nombre: true },
      { cle: "nom", titre: "Nom" },
      { cle: "score_engagement", titre: "Score", texte: f.score, nombre: true },
    ],
  },
  trajets: {
    origine: "v_trajets_co2",
    titre: "Dix premiers trajets",
    regle: "Au plus dix trajets déjà partis, par économie de CO₂ décroissante. Un trajet planifié n’a encore rien économisé : il est exclu.",
    colonnes: [
      { cle: "id_trajet", titre: "N°", nombre: true },
      { cle: "plaque", titre: "Véhicule" },
      { cle: "origine", titre: "Origine" },
      { cle: "destination", titre: "Destination" },
      { cle: "economie_co2_kg", titre: "CO₂ économisé", texte: f.kgCo2, nombre: true },
    ],
  },
  profil: {
    origine: analyse(1),
    titre: "PM2.5 par heure de la journée",
    regle: "Relevés des 7 derniers jours, tous capteurs d’air confondus, regroupés par heure locale de Tunis. Chaque relevé pèse une fois.",
    colonnes: [
      { cle: "heure", titre: "Heure", texte: heure, nombre: true },
      { cle: "nb_releves", titre: "Relevés", texte: f.entier, nombre: true },
      { cle: "pm25_moyen", titre: "Moyenne", texte: f.decimal, nombre: true },
      { cle: "pm25_min", titre: "Min", texte: f.decimal, nombre: true },
      { cle: "pm25_p95", titre: "95e centile", texte: f.decimal, nombre: true },
      { cle: "pm25_max", titre: "Max", texte: f.decimal, nombre: true },
    ],
  },
  muets: {
    origine: analyse(2),
    titre: "Capteurs actifs sans relevé depuis 24 h",
    regle: "Capteurs déclarés actifs sans aucune mesure, toutes grandeurs confondues, sur les dernières 24 h.",
    colonnes: [
      { cle: "uuid_capteur", titre: "Capteur", texte: f.numeroCapteur },
      { cle: "arrondissement", titre: "Arrondissement" },
      { cle: "type", titre: "Type" },
      { cle: "dernier_releve", titre: "Dernier relevé (Tunis)", texte: f.dateHeure },
      { cle: "silence", titre: "Silence", texte: f.silence, nombre: true },
    ],
  },
  couts: {
    origine: analyse(3),
    titre: "Coût et économie estimée par mois",
    regle:
      "Par mois civil de Tunis, mois vides inclus. Le solde compare l’économie estimée au coût des seules interventions prédictives, qui sont les seules à porter une estimation.",
    colonnes: [
      { cle: "mois", titre: "Mois", texte: (code: string) => f.mois(code) },
      { cle: "nb_predictives", titre: "Prédictives", nombre: true },
      { cle: "cout_predictif_tnd", titre: "Coût prédictif", texte: f.tnd, nombre: true },
      { cle: "economie_estimee_tnd", titre: "Économie estimée", texte: f.tnd, nombre: true },
      { cle: "solde_tnd", titre: "Solde estimé", texte: f.solde, nombre: true },
      { cle: "cout_toutes_natures_tnd", titre: "Coût, toutes natures", texte: f.tnd, nombre: true },
    ],
  },
};
