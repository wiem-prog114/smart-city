# Passation

## État

Q1–Q8 approuvées (commit `e0f8aa3`). Q9 reconstruite le 17 décembre 2026 sur **PostgreSQL 18.2** (`PostgreSQL 18.2 on x86_64-windows, compiled by msvc-19.44.35222, 64-bit`, serveur local `$HOME\pg_smartcity`, port 5433) à partir d’une base comptant **zéro table** dans `public`. Les cinq questions métier, les [six vues](contrat_vues.md) et les trois analyses de `sql/07_analyses.sql` sont exécutables.

Wiem : modélisation, base de données, back-end. Amal : front-end et relecture du contrat des vues.

## Prochaine étape

Amal peut brancher le tableau de bord sur les vues : une zone sans mesure récente ne figure pas sur la carte de pollution ; les trajets planifiés n’apparaissent pas dans le classement CO₂. Elle reste dans la disponibilité ; si elle n’a aucun capteur, le taux vaut `NULL`, pas 0 %.

## Rejouer le chargement et les contrôles

Dans un terminal à la racine, démarrer le serveur et régler `PGPORT` comme indiqué dans le [README](../README.md). Choisir un nom de base neuf. Arrêter en cas d’erreur.

```sh
psql -X -v ON_ERROR_STOP=1 -d postgres -c "CREATE DATABASE smart_city_controle TEMPLATE template0 ENCODING 'UTF8'"
psql -X -v ON_ERROR_STOP=1 -d smart_city_controle -f sql/01_schema.sql -f sql/02_constraints.sql -f sql/03_data.sql -f sql/04_views.sql -c "VACUUM (ANALYZE)"
psql -X -v ON_ERROR_STOP=1 -d smart_city_controle -f sql/explain.sql -f sql/06_indexes.sql -f sql/explain.sql
psql -X -v ON_ERROR_STOP=1 -d smart_city_controle -f sql/05_queries.sql -f sql/07_analyses.sql -f sql/tests.sql
```

### Résultats du chargement et des tests

Base `smart_city_20261217_120602`, chargée puis contrôlée dans la foulée. Les moyennes sur 24 h dépendent de l’heure du chargement ; les valeurs de chaque relevé, elles, sont reproductibles.

- 4 zones fictives × 10 capteurs, 5 types, 3 statuts. Les 12 capteurs d’air ont chacun **672 observations PM2.5** espacées de 15 minutes (7 jours), soit **8 064 relevés PM2.5**, tous égaux au générateur `demo.pm25`. Les autres grandeurs comptent 2 832 relevés horaires.
- Disponibilité : Médina **9/10 (90 %)**, Jawhara **8/10 (80 %)**, Riadh **7/10 (70 %)**, Nord **5/10 (50 %)**.
- Pollution des dernières 24 h au contrôle : Médina **33,46**, Jawhara **25,70**, Riadh **20,07 µg/m³**. Nord n’a aucun relevé. Profil horaire sur 7 jours : minimum **20,90 µg/m³** à 4 h, pointes **32,68** à 8 h et **30,86** à 18 h.
- **34 interventions** sur 6 mois civils. Les 2 prédictives du mois courant représentent **400 TND estimés** pour 140 TND de coût (solde estimé +260 TND).
- 30 citoyens (premier : Inès Saïdi, 96 ; Ala Rekik, 74, retenu au 10e rang devant Sarrah Gharbi, 74, par identifiant), 8 consultations, 60 participations, 4 véhicules, 120 positions. 64 trajets : 60 effectués, 4 planifiés exclus ; premier trajet : Médina → Riadh (6,5 kg de CO₂ économisés).
- Capteurs actifs sans relevé depuis 24 h : les 5 actifs de Nord (jamais relevés) et le compteur 25 de Jawhara (muet depuis 2 jours).
- `tests.sql` : **18 écritures invalides rejetées pour la contrainte attendue**, dont mesure négative, mesure `NaN` et score négatif ; remplacement du dernier intervenant accepté dans la même transaction. Les contrôles des séries, des volumes, des quatre taux et des six vues passent ; un départ dans une seconde est exclu de `v_trajets_co2`, un départ à l’instant présent y figure. Les mutations des tests sont annulées.

### Plans avant et après indexation

Même chargement et mêmes requêtes `EXPLAIN (ANALYZE, BUFFERS)`, avant puis après `06_indexes.sql`. Statistiques et visibilité préparées par `VACUUM (ANALYZE)` avant le premier passage, sans modification des données entre phases. Six passages de `sql/explain.sql` de chaque côté de `-f sql/06_indexes.sql` : le premier chauffe le cache, puis médiane de cinq `Execution Time` (hors planification). [Plans complets avant](performance/avant.txt) · [Plans complets après](performance/apres.txt) : cinquième passage mesuré de chaque phase, pas nécessairement le passage médian.

| Requête | Avant (ms) | Après (ms) | Lecture du résultat |
|---|---:|---:|---|
| Carte, moyenne par capteur | 1,705 | 1,267 | Le parcours des mesures passe de `Bitmap Heap Scan` sur `mesure_pkey` à `Index Only Scan` sur l’index partiel (`Heap Fetches: 0`) ; 1 152 mesures retenues ; tampons lus sur ce nœud : 78 avant, 12 après (passage archivé). |
| Classement des zones | 1,532 | 1,080 | Même changement de plan sur les mêmes 1 152 mesures. |
| Prédictif du mois | 0,058 | 0,068 | PostgreSQL conserve un `Seq Scan` sur les 34 interventions : le nouvel index n’est pas utilisé, l’écart de temps n’est pas attribuable à l’index. |

Médianes mesurées sur ce seul chargement : temps locaux, sur données en cache et en dessous de 2 ms, avec des passages isolés plus lents de part et d’autre (jusqu’à 2,25 ms avant, 1,65 ms après). Ils ne prédisent pas les performances d’un parc plus grand.

## Décisions prises

- **Hypothèses du sujet** : économie *estimée* affichée comme telle, date d’installation sur le capteur, PM2.5 sur 24 h. Justifications dans [hypotheses.md](hypotheses.md).
- **Validateur** : exactement un par intervention (`1:1`), un technicien pouvant valider plusieurs interventions (`0:n`), toujours distinct des intervenants.
- **Arrondissement** : rattachement administratif déclaré à l’installation, pas un calcul depuis des coordonnées GPS approximatives ; les zones sont fictives. Aucune DF `(latitude, longitude) → code_arrondissement`.
- **Outils** : la base PostgreSQL et ses six vues constituent le back-end livré ; le tableau de bord s’y connecte en lecture seule, son framework est au choix d’Amal.
- **Interface** : fenêtre `(maintenant − 24 h, maintenant]`, mois civil de Tunis, pas de point sans mesure, ex æquo départagés par identifiant, trajets planifiés exclus du classement CO₂.

## Note de séance — modèle à recopier

```text
Date :
Auteur ou autrice :
Terminé :
Blocages :
Décisions et validations :
Points restant à décider :
Prochaine action et responsable :
```
