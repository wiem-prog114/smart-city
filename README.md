# Smart City Analytics Platform

Projet de module IA2, ENISo — Neo-Sousse 2030.

## Équipe

- Wiem : modélisation, base de données et back-end.
- Amal : front-end.

## État

Q1–Q8 approuvées : [modèle conceptuel et cardinalités](docs/theorie/q1_q2.md), [diagramme E/A](docs/theorie/ea.svg) et [schéma relationnel](docs/theorie/q3_q8.md). Q9 fournit la base PostgreSQL, ses tests et les six vues destinées au tableau de bord.

## Exécuter Q9

Depuis la racine du projet, avec `psql` sur le PATH, un serveur accessible et un rôle autorisé à créer une base. Les commandes utilisent les paramètres de connexion habituels de PostgreSQL (`PGHOST`, `PGPORT`, `PGUSER`). Choisir un **nouveau nom de base** à chaque reconstruction. Sous PowerShell, si nécessaire : `$env:PGCLIENTENCODING = 'UTF8'`.

```sh
psql -X -v ON_ERROR_STOP=1 -d postgres -c "CREATE DATABASE smart_city_q9 TEMPLATE template0 ENCODING 'UTF8'"
psql -X -v ON_ERROR_STOP=1 -d smart_city_q9 -f sql/01_schema.sql -f sql/02_constraints.sql -f sql/03_data.sql -f sql/04_views.sql -c "VACUUM (ANALYZE)" -f sql/explain.sql -f sql/06_indexes.sql -f sql/explain.sql -f sql/05_queries.sql -f sql/tests.sql
```

Les dates sont relatives au chargement : exécuter les tests dans la foulée. Le comparatif des plans et les [résultats mesurés](docs/handoff.md) portent sur 40 capteurs ; Sousse Nord permet de vérifier le cas d’un arrondissement équipé mais sans relevé.

## Organisation

- `docs/` : hypothèses, notation, contrat des vues et passation.
- `sql/` : schéma, contraintes, données de démonstration, vues, requêtes, index et tests PostgreSQL.
- `etl/` : réservé aux futurs traitements.
- `frontend/` : réservé au futur tableau de bord.

La base utilise des noms en minuscules sans accents. Les outils du back-end et du front-end restent à confirmer.

Commencer par [la passation](docs/handoff.md), puis lire les [hypothèses](docs/hypotheses.md), la [notation](docs/notation.md) et le [contrat des vues](docs/contrat_vues.md).
