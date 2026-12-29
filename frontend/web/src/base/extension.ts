/**
 * Explications de l'extension (sql/09, 10 et 11), d'après docs/theorie/extension.md.
 * Affichées seulement si ces fichiers sont dans le dépôt.
 */
import type { ClePilotage } from "../types";

export interface Ajout {
  titre: string;
  /** Objets de sql/09, 10 ou 11 dont la définition est montrée. */
  objets: string[];
  technique: string;
  texte: string;
  /** Source du tableau de bord qui affiche ce résultat. */
  source?: ClePilotage;
}

export const REGLES: Ajout[] = [
  {
    titre: "Un compteur de trafic ne mesure pas l’air",
    objets: ["compatibilite", "verifier_mesures", "compatibilite_insertion", "compatibilite_modification", "proteger_compatibilite", "compatibilite_protegee"],
    technique: "Déclencheur par instruction, avec table de transition",
    texte:
      "Une seule ligne de PM2.5 à 500 µg/m³ envoyée par un capteur de trafic aurait placé Sousse Nord en tête des zones polluées. La relation compatibilite dit quel type mesure quoi. Le contrôle fait une seule jointure pour tout un lot de relevés, pas une par ligne. Un couple encore utilisé par des mesures ne peut plus être retiré.",
  },
  {
    titre: "Le type d’un capteur qui a des mesures est figé",
    objets: ["figer_type_capteur", "type_fige"],
    technique: "Déclencheur avant modification",
    texte: "Changer son type rendrait tout son historique incohérent avec la règle précédente.",
  },
  {
    titre: "Le passé des statuts n’est plus perdu",
    objets: ["historique_statut", "historiser_statut", "statut_historise_ajout", "statut_historise"],
    technique: "Clé temporelle WITHOUT OVERLAPS, nouveauté de PostgreSQL 18",
    texte:
      "capteur.statut ne connaît que l’instant présent. historique_statut garde les périodes, et sa clé primaire refuse deux périodes qui se recouvrent, là où une clé ordinaire ne refuserait que deux périodes identiques.",
  },
  {
    titre: "Un véhicule ne fait pas deux trajets à la fois",
    objets: ["periode_trajet", "trajet_sans_chevauchement"],
    technique: "Contrainte d’exclusion sur un intervalle",
    texte: "Ni une clé ni un CHECK ne comparent deux lignes entre elles. EXCLUDE le fait : même plaque et périodes qui se touchent, c’est refusé.",
  },
  {
    titre: "Un intervenant n’est pas à deux endroits à la fois",
    objets: ["verifier_disponibilite_intervenant", "intervenant_disponible_equipe", "intervenant_disponible_horaire"],
    technique: "Déclencheur différé, avec verrou sur le technicien",
    texte: "La règle traverse effectue et intervention, donc EXCLUDE ne suffit pas. Le verrou empêche deux transactions simultanées de réserver le même technicien. Le validateur n’est pas concerné : il contrôle, il n’est pas sur place.",
  },
  {
    titre: "Mesures et interventions suivent l’installation",
    objets: ["verifier_mesures", "verifier_date_intervention", "date_intervention_valide"],
    technique: "Déclencheur entre deux tables",
    texte: "La date d’installation est dans capteur, celles des mesures et des interventions sont ailleurs : un CHECK ne voit qu’une seule table. Les mesures sont contrôlées par lot, dans la même fonction que leur compatibilité.",
  },
  {
    titre: "Un bac ne se remplit pas à plus de 100 %",
    objets: ["mesure_remplissage_max"],
    technique: "CHECK conditionnel",
    texte: "La borne ne vaut que pour la grandeur REMPL : un débit de trafic peut dépasser 100.",
  },
  {
    titre: "Les clés étrangères ont leurs index",
    objets: ["intervention_capteur_date_idx", "intervention_validateur_idx", "effectue_matricule_idx", "participe_a_consultation_idx"],
    technique: "Quatre index B-tree",
    texte: "PostgreSQL n’en crée pas pour les clés étrangères. Aucun gain sur 40 capteurs : ils comptent quand l’historique grandit, et à chaque suppression d’un parent.",
  },
];

export const ANALYSES: Ajout[] = [
  {
    titre: "Combien de temps durent les épisodes de pollution ?",
    objets: ["episodes_pollution"], source: "episodes",
    technique: "Lacunes et îlots",
    texte: "Dans une suite d’heures consécutives, l’heure moins son rang reste constante. Regrouper sur cette différence donne un groupe par épisode.",
  },
  {
    titre: "Quel capteur visiter d’abord, et pourquoi ?",
    objets: ["v_priorite_maintenance"], source: "priorite",
    technique: "Score sur 100, avec ses motifs",
    texte: "Chaque point a une cause affichée, d’après les questions de l’AMDEC. Sur 81 jeux de poids essayés, quatre des cinq premiers capteurs restent toujours dans les dix premiers. Les poids restent une hypothèse : le score propose, un technicien décide.",
  },
  {
    titre: "L’air est-il pollué, ou la sonde est-elle en cause ?",
    objets: ["v_diagnostic_sondes"],
    technique: "Médiane et écart absolu médian (MAD)",
    texte:
      "Chaque relevé est comparé à la médiane des sondes de sa zone au même instant. Si toutes montent, l’air est en cause ; si une seule monte, c’est elle. La médiane et le MAD résistent aux valeurs extrêmes, pas la moyenne.",
  },
  {
    titre: "Quel air là où il n’y a pas de sonde ?",
    objets: ["v_zones_sans_sonde", "estimer_pm25", "distance_km"], source: "estimation",
    technique: "Pondération par l’inverse du carré de la distance",
    texte: "Les sondes proches comptent plus que les lointaines. Le résultat est une estimation, affichée comme telle et jamais mélangée aux mesures.",
  },
  {
    titre: "Peut-on croire cette estimation ?",
    objets: ["v_validation_estimation"], source: "validation",
    technique: "Validation croisée",
    texte: "On cache une zone mesurée, on l’estime avec les autres, on compare. Trois zones ne suffisent pas pour une estimation fiable : c’est un argument pour équiper Sousse Nord.",
  },
  {
    titre: "Où sont les véhicules maintenant ?",
    objets: ["v_positions_actuelles"], source: "vehicules",
    technique: "DISTINCT ON",
    texte: "Une seule ligne par plaque, la plus récente, sans sous-requête. La clé (plaque, instant) sert déjà d’index.",
  },
  {
    titre: "Quelle disponibilité sur 30 jours ?",
    objets: ["v_disponibilite_30j"],
    technique: "Intersection d’intervalles",
    texte: "Le taux du sujet décrit l’instant présent. Celui-ci mesure la part du temps passée « actif », en croisant chaque période avec les 30 derniers jours.",
  },
  {
    titre: "Quels trajets font l’essentiel du gain de CO₂ ?",
    objets: ["v_pareto_co2", "v_bilan_co2"],
    technique: "Fenêtre cumulée et ROLLUP",
    texte: "Le cumul en pourcentage donne la courbe de Pareto. ROLLUP calcule en une seule lecture le détail par véhicule, le sous-total par énergie et le total.",
  },
  {
    titre: "Qui a suivi toutes les consultations du premier ?",
    objets: ["v_citoyens_assidus"],
    technique: "Division relationnelle",
    texte: "Double NOT EXISTS : aucune consultation du premier où ce citoyen était absent. La vue nomme des citoyens : le rôle du tableau de bord n’y a pas accès.",
  },
];

/** sql/11 : les réponses de la page d'accueil, destinée aux habitants. */
export const VIE: Ajout[] = [
  {
    titre: "Où fait-il le plus chaud ?",
    objets: ["v_chaleur", "temperature"],
    technique: "Une grandeur de plus, aucune table de plus",
    texte: "La température est une ligne dans grandeur et une dans compatibilite ; les sondes d’air la relèvent. Le schéma en troisième forme normale s’étend par des lignes, pas par des colonnes. Une zone sans relevé depuis 3 heures n’a pas de ligne : l’accueil dit « pas mesuré ».",
  },
  {
    titre: "Où y a-t-il le plus de voitures, le plus de monde ?",
    objets: ["v_passages", "pietons"],
    technique: "Agrégat ordonné : array_agg(… ORDER BY …)",
    texte: "Une seule vue pour les deux grandeurs. Elle moyenne d’abord par heure, pour qu’un compteur bavard ne pèse pas plus, puis garde l’heure la plus chargée.",
  },
  {
    titre: "Où les poubelles sont-elles pleines ?",
    objets: ["v_dechets"],
    technique: "DISTINCT ON",
    texte: "Le dernier relevé de chaque bac, puis la moyenne du quartier.",
  },
  {
    titre: "Quel quartier utilise le plus d’électricité ?",
    objets: ["v_electricite"],
    technique: "Moyenne sur 24 heures",
    texte: "L’accueil n’affiche pas de kilowatts : il compare les quartiers entre eux, en pourcentage.",
  },
  {
    titre: "Les lampadaires éclairent-ils la nuit ?",
    objets: ["v_eclairage"],
    technique: "Filtre sur l’heure de Tunis",
    texte: "Seuls les relevés de 21 h à 5 h comptent : le jour, le soleil éclaire à la place des lampes.",
  },
  {
    titre: "Quand part le bus, combien de temps dure le trajet ?",
    objets: ["v_departs", "v_durees"],
    technique: "La même table, avant et après maintenant",
    texte: "Un trajet futur est un départ prévu, un trajet passé donne une durée. Les utilitaires, qui ne prennent personne, sont exclus.",
  },
  {
    titre: "Dans quel quartier est ce capteur ?",
    objets: ["secteur", "v_capteurs", "v_secteurs"],
    technique: "LATERAL … ORDER BY distance LIMIT 1",
    texte: "Une table de plus, secteur : les 24 vrais quartiers du Grand Sousse, chacun dans un arrondissement. Le quartier d’un capteur n’est pas stocké, il se déduit de sa position. Le recopier aurait créé une dépendance transitive uuid_capteur → secteur → arrondissement, donc une perte de la 3FN.",
  },
  {
    titre: "Quel air dans mon quartier ?",
    objets: ["v_air"],
    technique: "Jointure externe, puis estimation à défaut",
    texte: "Un quartier avec une sonde montre sa moyenne sur 24 heures. Sans sonde, il reçoit l’estimation d’après ses voisins, et la colonne estime le dit.",
  },
  {
    titre: "Combien d’habitants ont participé ?",
    objets: ["v_consultations"],
    technique: "Jointure externe et comptage",
    texte: "Un nombre, jamais un nom. Une consultation sans participant compte zéro.",
  },
];

/** docs/performance/volume.txt : médianes de 7 passages, 5,26 millions de relevés simulés. */
export const VOLUME = [
  { acces: "Lecture complète", ms: 292, taille: "table de 342 Mo" },
  { acces: "Index BRIN", ms: 3.8, taille: "32 ko" },
  { acces: "Clé primaire", ms: 3.4, taille: "249 Mo" },
  { acces: "Index partiel couvrant", ms: 2.1, taille: "249 Mo" },
];
