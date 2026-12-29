/**
 * Explications du schéma. La structure vient de sql/ (modele.ts) ; les
 * justifications viennent de docs/theorie (Q1 à Q8), docs/hypotheses.md et
 * docs/contrat_vues.md. src/tests/base.test.ts vérifie que rien n'est oublié.
 */
import type { CleSource } from "../types";

export type Domaine = "Capteurs et mesures" | "Maintenance" | "Citoyens" | "Flotte municipale";

export interface Noeud {
  /** Nom dans le modèle entité-association ; null si la table naît du passage au relationnel. */
  entite: string | null;
  domaine: Domaine;
  x: number;
  y: number;
  role: string;
  /** Pourquoi la relation est en FNBC (Q8). */
  forme: string;
}

export const TABLES: Record<string, Noeud> = {
  proprietaire: {
    entite: "Propriétaire", domaine: "Capteurs et mesures", x: 88, y: 78,
    role: "La municipalité ou un partenaire privé qui possède des capteurs. Une seule relation suffit : les deux catégories ont les mêmes renseignements.",
    forme: "L’identifiant seul détermine les coordonnées. Aucune dépendance du code postal vers la ville n’est imposée, faute de référentiel postal.",
  },
  arrondissement: {
    entite: "Arrondissement", domaine: "Capteurs et mesures", x: 88, y: 266,
    role: "Une zone de la ville. Elle existe même sans capteur, d’où une relation à part plutôt qu’un nom répété sur chaque capteur.",
    forme: "Le code seul détermine le nom.",
  },
  capteur: {
    entite: "Capteur", domaine: "Capteurs et mesures", x: 362, y: 172,
    role: "Un appareil fixe, avec son type, son statut et sa position. Son arrondissement est déclaré à l’installation, il n’est pas calculé depuis les coordonnées GPS.",
    forme: "L’UUID détermine l’installation et les deux rattachements. La paire de coordonnées, approximative, ne détermine pas l’arrondissement.",
  },
  mesure: {
    entite: "Mesure", domaine: "Capteurs et mesures", x: 638, y: 78,
    role: "Une valeur relevée par un capteur, pour une grandeur, à un instant. C’est une entité faible : l’instant seul ne l’identifie pas, il faut aussi le capteur et la grandeur.",
    forme: "Seul le triplet entier capteur, grandeur, instant détermine la valeur. L’unité ne dépend que de la grandeur : elle est donc dans grandeur.",
  },
  grandeur: {
    entite: "Grandeur", domaine: "Capteurs et mesures", x: 912, y: 78,
    role: "Ce que l’on mesure, avec son unité de référence. L’unité est écrite une fois ici, jamais dans chaque relevé.",
    forme: "Le code seul détermine le libellé et l’unité.",
  },
  intervention: {
    entite: "Intervention", domaine: "Maintenance", x: 362, y: 430,
    role: "Une opération sur un capteur : prédictive, corrective ou curative. Elle porte son validateur ; ses intervenants sont dans effectue.",
    forme: "L’identifiant détermine toute l’opération. La nature impose la présence d’une estimation, pas son montant ; le statut IA impose une date, pas laquelle.",
  },
  technicien: {
    entite: "Technicien", domaine: "Maintenance", x: 912, y: 430,
    role: "Une personne certifiée. Elle peut intervenir sur une opération et en valider une autre, mais jamais les deux sur la même.",
    forme: "Le matricule détermine le nom et la certification, sans intermédiaire.",
  },
  effectue: {
    entite: null, domaine: "Maintenance", x: 638, y: 378,
    role: "Un couple par intervenant. Une équipe de trois donne trois lignes ici, mais le coût reste écrit une seule fois dans intervention.",
    forme: "Il n’existe aucune dépendance non triviale entre intervention et intervenant : la clé est toute la relation.",
  },
  citoyen: {
    entite: "Citoyen", domaine: "Citoyens", x: 362, y: 606,
    role: "Un profil volontaire. Le score d’engagement est fourni et stocké ; le rang, lui, se calcule en comparant les scores.",
    forme: "Seul l’identifiant détermine le profil, y compris son score, qu’aucune formule ne déduit des autres champs.",
  },
  preference_mobilite: {
    entite: null, domaine: "Citoyens", x: 88, y: 606,
    role: "Un citoyen peut préférer la marche et le vélo. Cet attribut multivalué devient une ligne par préférence : c’est ce qui met le modèle en première forme normale.",
    forme: "Le couple citoyen et préférence constitue toute la relation, sans dépendance non triviale.",
  },
  consultation: {
    entite: "Consultation", domaine: "Citoyens", x: 912, y: 606,
    role: "Une consultation citoyenne annoncée à une date. Elle peut encore n’avoir aucun participant.",
    forme: "Seul l’identifiant détermine l’intitulé et la date.",
  },
  participe_a: {
    entite: null, domaine: "Citoyens", x: 638, y: 606,
    role: "La présence d’un citoyen à une consultation, enregistrée une seule fois par couple, avec son instant.",
    forme: "L’instant dépend du couple citoyen et consultation entier : ni l’un ni l’autre ne suffit.",
  },
  trajet: {
    entite: "Trajet", domaine: "Flotte municipale", x: 362, y: 726,
    role: "Un déplacement d’un véhicule, avec le CO₂ économisé. Origine et destination sont des noms de lieux.",
    forme: "Seul l’identifiant du trajet détermine ses caractéristiques : le même parcours peut avoir une autre durée ou une autre économie.",
  },
  vehicule: {
    entite: "Véhicule", domaine: "Flotte municipale", x: 638, y: 726,
    role: "Un véhicule de la flotte, identifié par sa plaque.",
    forme: "La plaque détermine le type et l’énergie. Le type n’impose pas l’énergie.",
  },
  position: {
    entite: "Position", domaine: "Flotte municipale", x: 912, y: 726,
    role: "Où se trouvait un véhicule à un instant. Entité faible : l’instant seul ne dit pas de quel véhicule il s’agit.",
    forme: "Latitude et longitude dépendent chacune du couple plaque et instant entier.",
  },
};

export interface Association {
  nom: string;
  x: number;
  y: number;
  /** Les deux rôles : entité, cardinalité lue du côté de l'entité, justification (Q2). */
  a: [table: string, cardinalite: string, pourquoi: string];
  b: [table: string, cardinalite: string, pourquoi: string];
  /** Table qui reçoit l'association au passage au relationnel. */
  porteur: string;
  devient: string;
}

export const ASSOCIATIONS: Record<string, Association> = {
  possede: {
    nom: "Possède", x: 225, y: 125, porteur: "capteur",
    a: ["proprietaire", "0:n", "Il peut être enregistré avant son premier capteur, puis en détenir plusieurs."],
    b: ["capteur", "1:1", "Tout capteur inventorié a un propriétaire actuel ; on ne modélise pas de copropriété."],
    devient: "Côté 1:1, l’association se réduit à une clé étrangère : capteur.#id_proprietaire.",
  },
  installe: {
    nom: "Est installé dans", x: 225, y: 219, porteur: "capteur",
    a: ["arrondissement", "0:n", "Le territoire existe sans équipement et peut accueillir plusieurs capteurs."],
    b: ["capteur", "1:1", "Le point d’installation est rattaché à un seul arrondissement, même en limite de zone."],
    devient: "Côté 1:1, l’association se réduit à une clé étrangère : capteur.#code_arrondissement.",
  },
  produit: {
    nom: "Produit", x: 500, y: 125, porteur: "mesure",
    a: ["capteur", "0:n", "Avant le premier relevé il ne produit aucune mesure ; ensuite chaque observation s’ajoute."],
    b: ["mesure", "1:1", "Un relevé provient d’un seul appareil ; une moyenne entre appareils est un calcul, pas un relevé."],
    devient: "mesure est une entité faible : #uuid_capteur est à la fois clé étrangère et partie de sa clé primaire.",
  },
  quantifie: {
    nom: "Quantifie", x: 775, y: 78, porteur: "mesure",
    a: ["grandeur", "0:n", "Elle peut être définie avant la collecte puis servir à plusieurs mesures."],
    b: ["mesure", "1:1", "Une valeur porte sur une seule grandeur et s’interprète dans son unité."],
    devient: "#code_grandeur entre lui aussi dans la clé primaire de mesure.",
  },
  concerne: {
    nom: "Concerne", x: 362, y: 301, porteur: "intervention",
    a: ["capteur", "0:n", "Il peut n’avoir encore reçu aucune intervention ou être entretenu plusieurs fois."],
    b: ["intervention", "1:1", "La fiche rend compte de l’opération sur un capteur déterminé."],
    devient: "Une clé étrangère obligatoire : intervention.#uuid_capteur.",
  },
  effectue: {
    nom: "Effectue", x: 638, y: 378, porteur: "effectue",
    a: ["technicien", "0:n", "Un technicien certifié peut n’avoir encore participé à aucune opération, puis en effectuer plusieurs."],
    b: ["intervention", "1:n", "Il faut au moins un exécutant ; une équipe peut réaliser la même opération."],
    devient: "Les deux maximums valent n : l’association devient une table, effectue, identifiée par le couple.",
  },
  valide: {
    nom: "Valide", x: 638, y: 482, porteur: "intervention",
    a: ["technicien", "0:n", "Il peut ne jamais valider, ou valider plusieurs opérations distinctes."],
    b: ["intervention", "1:1", "Il y a exactement un responsable de la validation humaine."],
    devient: "Une clé étrangère obligatoire : intervention.#matricule_validateur. Elle n’est pas unique, car un technicien valide plusieurs fiches.",
  },
  participe: {
    nom: "Participe à", x: 638, y: 606, porteur: "participe_a",
    a: ["citoyen", "0:n", "Un profil peut être créé avant toute participation, puis prendre part à plusieurs consultations."],
    b: ["consultation", "0:n", "Une consultation annoncée n’a pas encore nécessairement de participants."],
    devient: "Les deux maximums valent n : l’association devient une table, participe_a, qui garde l’instant de participation.",
  },
  parcourt: {
    nom: "Parcourt", x: 500, y: 726, porteur: "trajet",
    a: ["vehicule", "0:n", "Il peut être immatriculé avant sa première sortie puis effectuer plusieurs trajets."],
    b: ["trajet", "1:1", "On enregistre le déplacement d’un véhicule déterminé, même si d’autres suivent le même parcours."],
    devient: "Une clé étrangère obligatoire : trajet.#plaque.",
  },
  localise: {
    nom: "Est localisé par", x: 775, y: 726, porteur: "position",
    a: ["vehicule", "0:n", "Il peut être inventorié avant le premier signal, puis être localisé à des instants successifs."],
    b: ["position", "1:1", "Chaque relevé de position concerne un seul véhicule."],
    devient: "position est une entité faible : #plaque entre dans sa clé primaire, avec l’instant.",
  },
};

export const CONTRAINTES: Record<string, string> = {
  proprietaire_type: "Deux catégories seulement : municipalité ou partenaire privé.",
  capteur_type: "Cinq types de capteurs, ceux du sujet.",
  capteur_statut: "Trois statuts possibles. La disponibilité compte les « actif ».",
  capteur_coordonnees: "Une latitude et une longitude qui existent sur Terre.",
  position_coordonnees: "La même règle pour les positions des véhicules.",
  grandeur_unite_pm25: "Le PM2.5 ne peut être exprimé qu’en µg/m³ : les moyennes comparent donc toujours la même unité.",
  intervention_nature: "Trois natures : prédictive, corrective (un défaut, l’appareil fonctionne) ou curative (une panne).",
  intervention_quantites: "Une durée strictement positive, des montants jamais négatifs, et pas de NaN, que PostgreSQL classe au-dessus de tous les nombres.",
  intervention_estimation: "Une estimation si, et seulement si, l’intervention est prédictive. L’égalité de deux booléens exprime l’équivalence.",
  intervention_decision_ia: "En attente : pas de date. Acceptée ou refusée : une date, jamais antérieure à l’intervention.",
  trajet_quantites: "Une durée strictement positive et une économie de CO₂ jamais négative.",
  mesure_finie: "Ni NaN ni infini. Ce contrôle est séparé, car « NaN >= 0 » est vrai pour PostgreSQL.",
  mesure_valeur_positive: "Une concentration, un débit ou une puissance ne sont jamais négatifs.",
  score_fini: "Un score est un nombre fini.",
  score_positif: "0 signifie « aucun engagement » ; rien n’existe en dessous.",
  intervention_equipe_non_vide: "Toute intervention a au moins un intervenant. Les clés ne peuvent pas l’exprimer : c’est un déclencheur qui le vérifie.",
  intervention_roles_distincts: "Le validateur ne fait jamais partie des intervenants : il faut donc au moins deux techniciens.",
  mesure_pkey: "Une seule valeur par capteur, grandeur et instant : c’est la clé primaire.",
  position_plaque_fkey: "Une position désigne un véhicule qui existe : c’est la clé étrangère.",
};

export const DECLENCHEURS: Record<string, string> = {
  changement_equipe:
    "Toute modification d’effectue réécrit la fiche concernée. Deux transactions simultanées qui retirent chacune un intervenant se bloquent donc sur la même ligne, et le contrôle final est programmé.",
  equipe_valide:
    "Contrôle différé à la fin de la transaction (DEFERRABLE INITIALLY DEFERRED). Sans ce délai, on ne pourrait pas insérer la fiche avant son premier intervenant.",
  vidage_equipe: "TRUNCATE ne déclenche pas les contrôles ligne par ligne : ce déclencheur ferme cette porte.",
};

export const INDEX: Record<string, { pourquoi: string; bilan: string }> = {
  mesure_pm25_instant_idx: {
    pourquoi:
      "La clé primaire de mesure commence par le capteur, alors que la carte cherche une période pour tous les capteurs. Cet index est trié par instant, ne contient que le PM2.5 (partiel) et porte déjà la valeur (couvrant) : PostgreSQL n’ouvre même plus la table.",
    bilan: "Utilisé : Bitmap Heap Scan devient Index Only Scan, avec 0 accès à la table.",
  },
  intervention_predictive_date_idx: {
    pourquoi: "Le même principe pour le bilan mensuel : trié par date, limité aux prédictives, il porte l’économie estimée.",
    bilan: "Pas encore utilisé : avec 34 interventions, lire toute la table coûte moins cher. Il servira quand l’historique grandira.",
  },
};

export interface Etape {
  /** Extrait exact de la requête, tel qu'il est écrit dans sql/. */
  extrait: string;
  titre: string;
  texte: string;
}
export interface Requete {
  question: string;
  /** Vue de sql/04_views.sql, ou rang dans sql/07_analyses.sql. */
  objet: string | number;
  /** Associations empruntées par les jointures, dans l'ordre. */
  chemin: string[];
  etapes: Etape[];
}

const FENETRE: Etape = {
  extrait: "m.instant > now()-interval '24 hours' AND m.instant <= now()",
  titre: "Garder les dernières 24 h",
  texte:
    "La fenêtre est (maintenant − 24 h, maintenant] : le relevé d’il y a exactement 24 h est exclu, celui de l’instant présent est inclus, et un relevé daté du futur est ignoré.",
};
const PM25: Etape = {
  extrait: "m.code_grandeur = 'PM2.5'",
  titre: "Ne garder que les particules",
  texte: "mesure contient aussi du trafic, de l’énergie, des déchets et de l’éclairage. Moyenner des µg/m³ avec des kW n’aurait aucun sens.",
};

export const REQUETES: Record<CleSource, Requete> = {
  zones: {
    question: "Quelles sont les zones les plus polluées ?",
    objet: "v_zones_polluees",
    chemin: ["produit", "installe"],
    etapes: [
      { extrait: "FROM mesure m", titre: "Partir des mesures", texte: "La question porte sur des relevés : on part de la table des faits, pas de la liste des arrondissements." },
      { extrait: "JOIN capteur c USING (uuid_capteur)", titre: "Retrouver le capteur", texte: "Le relevé ne connaît que l’UUID de l’appareil. La jointure suit la clé étrangère ; elle est interne, donc une zone sans relevé n’apparaîtra pas." },
      { extrait: "JOIN arrondissement a USING (code_arrondissement)", titre: "Remonter à la zone", texte: "Le nom de la zone n’est ni dans mesure ni dans capteur : le recopier créerait une redondance." },
      PM25,
      FENETRE,
      { extrait: "GROUP BY a.code_arrondissement", titre: "Un groupe par zone", texte: "On regroupe par la clé, pas par le nom : deux zones homonymes resteraient distinctes. PostgreSQL accepte a.nom dans le SELECT, car la clé le détermine." },
      { extrait: "avg(m.valeur) AS pm25_moyen", titre: "Moyenner les relevés", texte: "Chaque mesure a le même poids. Une moyenne des moyennes par capteur donnerait trop d’importance à un capteur qui émet peu." },
    ],
  },
  carte: {
    question: "Quel air mesure chaque capteur ?",
    objet: "v_carte_pollution",
    chemin: ["produit", "installe"],
    etapes: [
      { extrait: "FROM mesure m", titre: "Partir des mesures", texte: "Un capteur sans relevé récent n’aura aucune ligne : une absence de mesure n’est pas une pollution nulle." },
      { extrait: "JOIN capteur c USING (uuid_capteur)", titre: "Ajouter la position", texte: "Latitude et longitude décrivent l’appareil, pas le relevé : elles viennent de capteur." },
      { extrait: "JOIN arrondissement a USING (code_arrondissement)", titre: "Ajouter la zone", texte: "Le nom de l’arrondissement sert au filtre du tableau de bord." },
      PM25,
      FENETRE,
      { extrait: "GROUP BY c.uuid_capteur, a.code_arrondissement", titre: "Un groupe par capteur", texte: "Les deux clés primaires figurent dans le regroupement : toutes les autres colonnes affichées en dépendent, donc aucune agrégation inutile." },
      { extrait: "avg(m.valeur) AS pm25_moyen", titre: "Moyenner sur 24 h", texte: "La vue ne l’arrondit pas : l’arrondi relève de l’affichage." },
    ],
  },
  dispo: {
    question: "Quel est le taux de disponibilité des capteurs par arrondissement ?",
    objet: "v_disponibilite",
    chemin: ["installe"],
    etapes: [
      { extrait: "FROM arrondissement a", titre: "Partir des zones", texte: "Ici, chaque arrondissement doit apparaître, même vide : on part donc de lui." },
      { extrait: "LEFT JOIN capteur c USING (code_arrondissement)", titre: "Jointure externe", texte: "Une zone sans capteur garde une ligne, complétée par des NULL. Une jointure interne l’effacerait." },
      { extrait: "GROUP BY a.code_arrondissement", titre: "Un groupe par zone", texte: "La clé détermine le nom : on peut l’afficher sans l’ajouter au regroupement." },
      { extrait: "count(*) FILTER (WHERE c.statut='actif') AS actifs", titre: "Compter les actifs", texte: "FILTER compte seulement les lignes voulues sans retirer les autres, dont on a besoin pour le total." },
      { extrait: "count(c.uuid_capteur) AS total", titre: "Compter tous les capteurs", texte: "On compte l’UUID et non count(*) : pour une zone vide, la ligne complétée par NULL compterait à tort pour 1." },
      { extrait: "nullif(count(c.uuid_capteur),0)", titre: "Éviter la division par zéro", texte: "Sans capteur, le total devient NULL et le taux aussi. L’interface affiche « — », jamais 0 %." },
    ],
  },
  citoyens: {
    question: "Quels citoyens sont les plus engagés ?",
    objet: "v_citoyens_engages",
    chemin: [],
    etapes: [
      { extrait: "SELECT id_citoyen, nom, score_engagement", titre: "Choisir peu de colonnes", texte: "Ni adresse, ni téléphone, ni courriel : la vue protège les données personnelles, et le rôle du tableau de bord n’a aucun accès à la table citoyen." },
      { extrait: "FROM citoyen", titre: "Une seule table", texte: "Le score est stocké dans le profil. Compter les participations répondrait à une autre question." },
      { extrait: "ORDER BY score_engagement DESC, id_citoyen", titre: "Classer sans hasard", texte: "À score égal, le plus petit identifiant passe devant. Sans ce second critère, l’ordre des ex æquo pourrait changer d’un appel à l’autre." },
      { extrait: "LIMIT 10", titre: "S’arrêter à dix", texte: "La coupe intervient après le tri. Un ex æquo au onzième rang n’apparaît donc pas." },
    ],
  },
  predictif: {
    question: "Combien d’interventions prédictives ce mois-ci, et quelle économie ?",
    objet: "v_predictif_mois",
    chemin: [],
    etapes: [
      { extrait: "FROM intervention", titre: "Une seule table", texte: "Joindre effectue compterait une opération une fois par intervenant, et multiplierait l’économie d’autant." },
      { extrait: "nature='prédictive'", titre: "Les prédictives seulement", texte: "Elles sont les seules à porter une estimation : la contrainte intervention_estimation le garantit." },
      { extrait: "date_intervention >= date_trunc('month',now(),'Africa/Tunis')", titre: "Depuis le 1er du mois à Tunis", texte: "Le troisième argument fixe le fuseau : le mois commence à minuit à Tunis, quel que soit le réglage du serveur." },
      { extrait: "date_intervention <= now()", titre: "Jusqu’à maintenant", texte: "Une intervention planifiée n’a encore rien économisé." },
      { extrait: "count(*) AS nb_interventions", titre: "Compter", texte: "Sans GROUP BY, un agrégat renvoie toujours exactement une ligne, même sans intervention." },
      { extrait: "coalesce(sum(economie_estimee_tnd),0) AS economie_tnd", titre: "Additionner les estimations", texte: "La somme d’un ensemble vide vaut NULL ; coalesce la ramène à 0. C’est une estimation, pas une économie constatée." },
    ],
  },
  trajets: {
    question: "Quels trajets ont le plus réduit le CO₂ ?",
    objet: "v_trajets_co2",
    chemin: [],
    etapes: [
      { extrait: "FROM trajet", titre: "Une seule table", texte: "La plaque est déjà dans trajet, comme clé étrangère : inutile de joindre vehicule pour l’afficher." },
      { extrait: "WHERE date_depart <= now()", titre: "Seulement les trajets partis", texte: "Les trajets planifiés annoncent souvent les plus fortes économies, mais ils n’ont encore rien évité." },
      { extrait: "ORDER BY economie_co2_kg DESC, id_trajet", titre: "Classer sans hasard", texte: "Le second critère départage les ex æquo toujours de la même façon." },
      { extrait: "LIMIT 10", titre: "S’arrêter à dix", texte: "La limite s’applique après le filtre et le tri." },
    ],
  },
  profil: {
    question: "À quelle heure l’air est-il le plus chargé ?",
    objet: 0,
    chemin: [],
    etapes: [
      { extrait: "FROM mesure m", titre: "Partir des mesures", texte: "Tous capteurs d’air confondus : aucune jointure n’est utile." },
      PM25,
      { extrait: "m.instant > now()-interval '7 days' AND m.instant <= now()", titre: "Sept jours", texte: "Une semaine entière, pour que chaque heure soit observée aussi le week-end." },
      { extrait: "extract(hour FROM m.instant AT TIME ZONE 'Africa/Tunis')::int AS heure", titre: "Lire l’heure locale", texte: "L’instant est stocké en absolu. On le convertit à l’heure de Tunis avant d’en extraire l’heure, sinon les pointes de trafic seraient décalées." },
      { extrait: "GROUP BY 1", titre: "Un groupe par heure", texte: "1 désigne la première colonne du SELECT : cela évite de répéter l’expression." },
      { extrait: "percentile_cont(0.95) WITHIN GROUP (ORDER BY m.valeur)", titre: "Le 95e centile", texte: "95 % des relevés sont en dessous. Il montre les fortes valeurs sans dépendre d’un unique pic, contrairement au maximum." },
    ],
  },
  muets: {
    question: "Quels capteurs dits actifs n’envoient plus rien ?",
    objet: 1,
    chemin: ["installe", "produit"],
    etapes: [
      { extrait: "FROM capteur c", titre: "Partir des capteurs", texte: "On cherche une absence de mesures : il faut partir de ce qui existe, les appareils." },
      { extrait: "JOIN arrondissement a USING (code_arrondissement)", titre: "Ajouter la zone", texte: "Elle dit où envoyer le technicien." },
      { extrait: "CROSS JOIN LATERAL", titre: "Une sous-requête par capteur", texte: "LATERAL autorise la sous-requête à lire c.uuid_capteur. Elle renvoie toujours une ligne : aucun capteur n’est perdu, même s’il n’a jamais émis." },
      { extrait: "max(m.instant) FILTER (WHERE m.instant <= now()) AS dernier_releve", titre: "Son dernier relevé", texte: "Un relevé daté du futur est ignoré. Sans aucun relevé, max vaut NULL." },
      { extrait: "c.statut = 'actif'", titre: "Déclaré actif", texte: "Un appareil en maintenance a une bonne raison de se taire." },
      { extrait: "(d.dernier_releve IS NULL OR d.dernier_releve <= now()-interval '24 hours')", titre: "Muet depuis 24 h, ou depuis toujours", texte: "Le test IS NULL est indispensable : comparer NULL à une date ne donne ni vrai ni faux, et ces capteurs disparaîtraient." },
      { extrait: "ORDER BY d.dernier_releve NULLS FIRST, a.nom, c.uuid_capteur", titre: "Les plus graves d’abord", texte: "Ceux qui n’ont jamais émis viennent en tête." },
    ],
  },
  couts: {
    question: "La maintenance prédictive rapporte-t-elle plus qu’elle ne coûte ?",
    objet: 2,
    chemin: [],
    etapes: [
      { extrait: "WITH bornes AS (", titre: "Trouver la période", texte: "Du mois de la plus ancienne intervention jusqu’au mois courant, à l’heure de Tunis." },
      { extrait: "generate_series(debut, fin, interval '1 month', 'Africa/Tunis')", titre: "Fabriquer tous les mois", texte: "Un mois sans intervention doit exister dans le résultat. On crée donc le calendrier au lieu de le déduire des données." },
      { extrait: "LEFT JOIN intervention i", titre: "Accrocher les interventions", texte: "Jointure externe : un mois vide garde sa ligne, avec des montants à 0." },
      { extrait: "ON i.date_intervention >= mo.mois", titre: "Une condition sur la période", texte: "Les bornes sont dans le ON et non dans un WHERE, qui annulerait la jointure externe en supprimant les mois vides." },
      { extrait: "count(*) FILTER (WHERE i.nature='prédictive')", titre: "Compter les prédictives", texte: "Pour un mois vide, la nature est NULL : la ligne ne passe pas le filtre, et le compte vaut bien 0." },
      { extrait: "- coalesce(sum(i.cout_tnd) FILTER (WHERE i.nature='prédictive'),0) AS solde_tnd", titre: "Comparer à périmètre égal", texte: "Le solde soustrait le coût des seules prédictives, car elles seules portent une estimation." },
    ],
  },
};

/** Q4 : ce qui arriverait sans la décomposition. */
export const ANOMALIES = [
  {
    si: "Le nom du propriétaire et de la zone sur chaque capteur",
    alors: "Un changement de nom exigerait autant de corrections qu’il y a de capteurs. Et un arrondissement sans capteur ne pourrait pas être décrit.",
    choix: "Les descriptions restent dans leur relation. Le capteur ne garde que deux clés étrangères.",
    tables: ["proprietaire", "arrondissement", "capteur"],
  },
  {
    si: "L’unité et le type du capteur dans chaque mesure",
    alors: "Deux relevés de PM2.5 pourraient afficher deux unités. Et supprimer le dernier relevé effacerait la définition de la grandeur.",
    choix: "La mesure ne porte que la valeur. L’unité est écrite une fois, dans la grandeur.",
    tables: ["mesure", "grandeur", "capteur"],
  },
  {
    si: "Une fiche d’intervention répétée par intervenant",
    alors: "Avec trois intervenants, le même coût figurerait trois fois et l’économie du mois pourrait être triplée.",
    choix: "Une seule fiche, et un couple par intervenant dans effectue.",
    tables: ["intervention", "effectue", "technicien"],
  },
  {
    si: "Le profil du citoyen sur chaque participation",
    alors: "Modifier son score imposerait de corriger plusieurs lignes. Croiser ses deux préférences et ses trois consultations produirait six combinaisons sans signification.",
    choix: "Trois relations séparées : le profil, ses préférences, ses participations.",
    tables: ["citoyen", "preference_mobilite", "participe_a"],
  },
  {
    si: "Le type du véhicule sur chaque trajet et chaque position",
    alors: "Une correction oubliée laisserait des descriptions contradictoires dans l’historique du même véhicule.",
    choix: "Trajets et positions désignent le véhicule par sa plaque.",
    tables: ["vehicule", "trajet", "position"],
  },
];

export const FORMES = [
  { nom: "1FN", regle: "Une case, une valeur simple.", preuve: "L’adresse est éclatée en numéro, rue, ville et code postal. « marche » et « vélo » donnent deux lignes, jamais une liste." },
  { nom: "2FN", regle: "Rien ne dépend d’un morceau de la clé.", preuve: "Seules cinq relations ont une clé composée. Dans mesure, l’unité ne dépendrait que de la grandeur : elle n’y est donc pas." },
  { nom: "3FN", regle: "Rien ne dépend d’un attribut intermédiaire.", preuve: "Le nom du propriétaire dépendrait de capteur à travers id_proprietaire : il reste dans proprietaire." },
  { nom: "FNBC", regle: "Tout déterminant est une clé.", preuve: "Dans les 15 relations, la seule source de dépendance est la clé entière. Aucune décomposition de plus n’est nécessaire." },
];

export const VARIANTES = [
  {
    df: "code_postal → ville",
    pourquoi: "Aucun référentiel ne garantit qu’un code corresponde à une seule ville. Si c’était le cas, citoyen et proprietaire violeraient la 3FN, et il faudrait isoler une relation (code_postal, ville).",
  },
  {
    df: "(latitude, longitude) → code_arrondissement",
    pourquoi: "L’arrondissement est déclaré à l’installation. Deux capteurs de part et d’autre d’une limite peuvent avoir les mêmes coordonnées approchées et deux rattachements différents.",
  },
];

/** docs/performance (cinquième passage) et médianes de docs/handoff.md, PostgreSQL 18.2. */
export const PERFORMANCE = [
  { nom: "Carte, moyenne par capteur", avant: { blocs: 80, ms: 1.705 }, apres: { blocs: 12, ms: 1.267 } },
  { nom: "Classement des zones", avant: { blocs: 80, ms: 1.532 }, apres: { blocs: 12, ms: 1.08 } },
];
