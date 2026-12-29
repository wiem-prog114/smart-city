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

export interface Source<L> {
  lignes: L[];
  sql: string;
  duree_ms: number;
}

export interface Tableau {
  base: string;
  fuseau: string;
  charge_le: string;
  taux_global: number | null;
  messages: { sans_pm25: string; sans_pm25_7j: string };
  sources: { [C in CleSource]: Source<Lignes[C]> };
}
