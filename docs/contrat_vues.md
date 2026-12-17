# Contrat des vues

Contrat entre la base (Wiem) et le tableau de bord (Amal) : six vues implémentées dans [`sql/04_views.sql`](../sql/04_views.sql) et vérifiées par [`sql/tests.sql`](../sql/tests.sql). Noms en minuscules sans accents, colonnes dans l'ordre indiqué ci-dessous ; ces colonnes sont **figées**. Les décisions de fond sont dans [hypotheses.md](hypotheses.md).

Les concentrations de PM2.5 sont exprimées en µg/m³. Le fuseau horaire de référence est `Africa/Tunis`, notamment pour le mois civil courant et les fenêtres temporelles.

## `v_carte_pollution`

Une ligne par capteur retenu pour la carte, avec sa moyenne de PM2.5 sur les dernières 24 heures.

| Colonne | Signification |
|---|---|
| `uuid_capteur` | Identifiant unique du capteur. |
| `latitude` | Latitude du capteur. |
| `longitude` | Longitude du capteur. |
| `arrondissement` | Nom de l'arrondissement auquel le capteur est rattaché administrativement à son installation (pas déduit des coordonnées). |
| `pm25_moyen` | Moyenne de ses mesures PM2.5 sur les dernières 24 heures, en µg/m³. |

## `v_zones_polluees`

Moyenne de toutes les mesures PM2.5 de l'arrondissement sur les dernières 24 heures, pour comparer les zones ; chaque mesure a le même poids.

| Colonne | Signification |
|---|---|
| `arrondissement` | Nom de l'arrondissement. |
| `pm25_moyen` | Moyenne de toutes les mesures PM2.5 de l'arrondissement sur les dernières 24 heures, en µg/m³. |

## `v_disponibilite`

Disponibilité par arrondissement selon les statuts actuels.

| Colonne | Signification |
|---|---|
| `arrondissement` | Nom de l'arrondissement. |
| `actifs` | Nombre de capteurs actuellement actifs. |
| `total` | Nombre total de capteurs, tous statuts confondus. |
| `taux_pct` | Pourcentage : 100 × `actifs` / `total`. |

## `v_predictif_mois`

Indicateur global des interventions prédictives du mois civil courant.

| Colonne | Signification |
|---|---|
| `nb_interventions` | Nombre d'interventions prédictives du mois. |
| `economie_tnd` | Somme des économies **estimées**, en TND, pour ces interventions. |

L'économie estimée ne représente pas nécessairement l'économie réellement générée demandée par le sujet.

## `v_citoyens_engages`

Au plus 10 citoyens, classés par score d'engagement stocké décroissant.

| Colonne | Signification |
|---|---|
| `id_citoyen` | Identifiant du citoyen. |
| `nom` | Nom du citoyen. |
| `score_engagement` | Score d'engagement écologique stocké. |

## `v_trajets_co2`

Au plus 10 trajets **déjà partis** (`date_depart <= now()`), classés par économie de CO2 décroissante. Les trajets planifiés sont exclus.

| Colonne | Signification |
|---|---|
| `id_trajet` | Identifiant du trajet. |
| `plaque` | Immatriculation du véhicule. |
| `origine` | Point de départ du trajet. |
| `destination` | Point d'arrivée du trajet. |
| `economie_co2_kg` | Économie de CO2 du trajet, en kg. |

## Règles figées

| Sujet | Décision | Justification |
|---|---|---|
| Fenêtre de 24 h | `(now() − 24 h, now()]` sur instants absolus : le relevé d'il y a exactement 24 h est exclu, celui de l'instant présent inclus ; un relevé daté du futur est ignoré. | Fenêtre glissante sans double comptage d'une borne ; robuste aux changements d'heure. |
| Mois courant | Du 1er du mois civil à 00:00 `Africa/Tunis` jusqu'à `now()`. | Le sujet raisonne en mois civil ; la ville est en Tunisie. |
| Mesures absentes | Un capteur sans relevé dans la fenêtre n'a pas de ligne dans `v_carte_pollution` ; une zone sans relevé n'en a pas dans `v_zones_polluees`. Pas de moyenne à 0. | Une absence de mesure n'est pas une pollution nulle. |
| Zone sans capteur | Ligne présente dans `v_disponibilite` avec `actifs = 0`, `total = 0`, `taux_pct = NULL`. | Un rapport 0/0 est indéfini ; afficher « — » plutôt que 0 %. |
| Arrondis | `taux_pct` arrondi à 2 décimales ; `pm25_moyen` non arrondi dans les vues (l'interface arrondit à l'affichage). | Le calcul garde sa précision ; la présentation relève de l'interface. |
| Ex æquo | Classements départagés par identifiant croissant (`id_citoyen`, `id_trajet`). | Ordre stable d'un appel à l'autre. |
| Sans intervention prédictive | `v_predictif_mois` renvoie toujours une ligne : `(0, 0)`. | Le tableau de bord n'a pas à gérer un résultat vide. |
| Interventions admissibles | Toute intervention prédictive datée du mois, quel que soit le statut IA ; comptée une fois, même avec plusieurs intervenants. | L'estimation est attachée à l'intervention, pas à la décision IA. |
| Trajets admissibles | Départ `<= now()` ; un trajet en cours compte avec son économie enregistrée. | Un trajet planifié n'a encore rien économisé. |
| Valeurs | Mesures et scores `>= 0`, finis (contraintes `mesure_valeur_positive`, `mesure_finie`, `score_positif`, `score_fini`). | Grandeurs physiques et note d'engagement non négatives. |

Les analyses complémentaires de [`sql/07_analyses.sql`](../sql/07_analyses.sql) (profil horaire, capteurs muets, coût contre économie) sont des requêtes, pas des vues du contrat.
