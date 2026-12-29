/** Lignes des neuf sources, aux noms de colonnes du contrat (docs/contrat_vues.md). */
export interface Mesure {
  uuid_capteur: string;
  latitude: number;
  longitude: number;
  arrondissement: string;
  pm25_moyen: number;
}
export interface Zone {
  arrondissement: string;
  pm25_moyen: number;
}
export interface Disponibilite {
  arrondissement: string;
  actifs: number;
  total: number;
  taux_pct: number | null;
}
export interface Predictif {
  nb_interventions: number;
  economie_tnd: number;
}
export interface Citoyen {
  id_citoyen: number;
  nom: string;
  score_engagement: number;
}
export interface Trajet {
  id_trajet: number;
  plaque: string;
  origine: string;
  destination: string;
  economie_co2_kg: number;
}
export interface Heure {
  heure: number;
  nb_releves: number;
  pm25_moyen: number;
  pm25_min: number;
  pm25_p95: number;
  pm25_max: number;
}
export interface Muet {
  uuid_capteur: string;
  arrondissement: string;
  type: string;
  dernier_releve: string | null;
  /** Minutes depuis le dernier relevé ; null si le capteur n'a jamais émis. */
  silence: number | null;
}
export interface Cout {
  mois: string;
  nb_predictives: number;
  cout_predictif_tnd: number;
  economie_estimee_tnd: number;
  solde_tnd: number;
  cout_toutes_natures_tnd: number;
}

export interface Lignes {
  carte: Mesure;
  zones: Zone;
  dispo: Disponibilite;
  predictif: Predictif;
  citoyens: Citoyen;
  trajets: Trajet;
  profil: Heure;
  muets: Muet;
  couts: Cout;
}
export type CleSource = keyof Lignes;

/** Extension facultative : schéma pilotage de sql/10_analyses_avancees.sql. */
export interface Vehicule {
  plaque: string;
  type: string;
  energie: string;
  instant: string;
  latitude: number;
  longitude: number;
}
export interface Episode {
  arrondissement: string;
  debut: string;
  fin: string;
  duree_h: number;
  pm25_moyen: number;
  pm25_pic: number;
}
export interface Priorite {
  uuid_capteur: string;
  arrondissement: string;
  type: string;
  statut: string;
  score: number;
  motifs: string;
  points_etat: number;
  points_visite: number;
  points_pannes: number;
  points_ecarts: number;
}
export interface Estimation {
  arrondissement: string;
  latitude: number;
  longitude: number;
  pm25_estime: number | null;
}
export interface Validation {
  arrondissement: string;
  pm25_mesure: number;
  pm25_estime: number | null;
  erreur: number | null;
}
export interface LignesPilotage {
  vehicules: Vehicule;
  episodes: Episode;
  priorite: Priorite;
  estimation: Estimation;
  validation: Validation;
}
export type ClePilotage = keyof LignesPilotage;
export type Cle = CleSource | ClePilotage;

export interface Source<L> {
  lignes: L[];
  sql: string;
  duree_ms: number;
}

/** Réponse de /api/citoyen : la part du tableau utile à l'accueil. */
export interface Infos {
  base: string;
  fuseau: string;
  charge_le: string;
  direct?: Tableau["direct"];
  sources: { [C in "carte" | "zones" | "dispo" | "predictif" | "trajets" | "profil"]: { lignes: Lignes[C][] } };
  pilotage?: { [C in "vehicules" | "estimation"]: { lignes: LignesPilotage[C][] } } | null;
  /** Schéma vie de sql/11_vie_quotidienne.sql ; null s'il n'est pas chargé. */
  vie?: { [C in keyof LignesVie]: { lignes: LignesVie[C][] } } | null;
}
export interface LignesVie {
  secteurs: { secteur: string; arrondissement: string; latitude: number; longitude: number };
  air: { secteur: string; pm25: number | null; estime: boolean };
  chaleur: { secteur: string; temperature: number; maximum_24h: number };
  passages: { secteur: string; code_grandeur: "DEBIT" | "PIETONS"; par_heure: number; heure_pointe: number };
  dechets: { secteur: string; remplissage_pct: number; bacs: number };
  electricite: { secteur: string; puissance: number };
  eclairage: { secteur: string; lux_nuit: number };
  consultations: { intitule: string; date_consultation: string; participants: number };
  durees: { origine: string; destination: string; trajets: number; duree_min: number };
  departs: { origine: string; destination: string; date_depart: string; type: string };
}

export interface Tableau {
  base: string;
  fuseau: string;
  charge_le: string;
  taux_global: number | null;
  messages: { sans_pm25: string; sans_pm25_7j: string };
  sources: { [C in CleSource]: Source<Lignes[C]> };
  /** Origine du flux en mode direct ; null ou absent quand la base ne bouge pas. */
  direct?: { libelle: string; demarre_le: string } | null;
  /** null si l'extension n'est pas chargée dans la base. */
  pilotage?: { [C in ClePilotage]: Source<LignesPilotage[C]> } | null;
}
