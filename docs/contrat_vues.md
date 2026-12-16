# Contrat prévisionnel des vues

Contrat de colonnes pour Wiem et Amal : noms en minuscules sans accents, ordre indiqué ci-dessous. Il ne s'agit pas de vues déjà implémentées. Les hypothèses sont dans [hypotheses.md](hypotheses.md).

Les concentrations de PM2.5 sont exprimées en µg/m³. Le fuseau horaire de référence est `Africa/Tunis`, notamment pour le mois civil courant et les fenêtres temporelles.

## `v_carte_pollution`

Une ligne par capteur retenu pour la carte, avec sa moyenne de PM2.5 sur les dernières 24 heures.

| Colonne | Signification |
|---|---|
| `uuid_capteur` | Identifiant unique du capteur. |
| `latitude` | Latitude du capteur. |
| `longitude` | Longitude du capteur. |
| `arrondissement` | Nom de l'arrondissement du capteur. |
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

Au plus 10 trajets, classés par économie de CO2 décroissante.

| Colonne | Signification |
|---|---|
| `id_trajet` | Identifiant du trajet. |
| `plaque` | Immatriculation du véhicule. |
| `origine` | Point de départ du trajet. |
| `destination` | Point d'arrivée du trajet. |
| `economie_co2_kg` | Économie de CO2 du trajet, en kg. |

## Détails à convenir avant implémentation

Limites exactes des fenêtres ; traitement des mesures absentes et des arrondissements sans capteur (`total = 0`) ; arrondis, ex æquo et ordre stable des classements ; valeur et ligne de résultat en l'absence d'intervention ; statut des trajets et interventions admissibles. Ces choix ne sont pas encore figés.
