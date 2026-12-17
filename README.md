# Smart City Analytics Platform

Projet de module IA2, ENISo — Neo-Sousse 2030.

## Équipe

- Wiem : modélisation, base de données et back-end.
- Amal : front-end.

## État

Q1–Q8 approuvées : [modèle conceptuel et cardinalités](docs/theorie/q1_q2.md), [diagramme E/A](docs/theorie/ea.svg) et [schéma relationnel](docs/theorie/q3_q8.md). Q9 fournit la base PostgreSQL, ses tests et les six vues destinées au tableau de bord.

## Exécuter Q9

### Serveur de test

Q9 a été vérifiée sur **PostgreSQL 18.2**, avec le cluster local `$HOME\pg_smartcity` sur le port **5433**. Le PostgreSQL 17 de `Downloads\postgres` ne convient pas : Windows Application Control y bloque `plpgsql.dll`, nécessaire aux déclencheurs de `02_constraints.sql`. Sous PowerShell :

```powershell
$env:PATH = "C:\Program Files\PostgreSQL\18\bin;$env:PATH"
pg_ctl -D "$HOME\pg_smartcity" -l "$HOME\pg_smartcity\serveur.log" -o "-p 5433" start
$env:PGHOST = 'localhost'; $env:PGPORT = '5433'; $env:PGUSER = 'postgres'
$env:PGCLIENTENCODING = 'UTF8'
psql -X -d postgres -c "SELECT version();"
```

`PGPORT` indique à `psql` le port du serveur : sans lui, `psql` vise 5432, où écoute un autre serveur. Le mot de passe se place dans `%APPDATA%\postgresql\pgpass.conf` (`localhost:5433:*:postgres:MOT_DE_PASSE`), jamais dans le dépôt. Arrêt : `pg_ctl -D "$HOME\pg_smartcity" stop`.

### Reconstruction

Depuis la racine du projet, avec `psql` sur le PATH, un serveur accessible et un rôle autorisé à créer une base. Les commandes utilisent les paramètres de connexion habituels de PostgreSQL (`PGHOST`, `PGPORT`, `PGUSER`). Choisir un **nouveau nom de base** à chaque reconstruction. Sous PowerShell, si nécessaire : `$env:PGCLIENTENCODING = 'UTF8'`.

```sh
psql -X -v ON_ERROR_STOP=1 -d postgres -c "CREATE DATABASE smart_city_q9 TEMPLATE template0 ENCODING 'UTF8'"
psql -X -v ON_ERROR_STOP=1 -d smart_city_q9 -f sql/01_schema.sql -f sql/02_constraints.sql -f sql/03_data.sql -f sql/04_views.sql -c "VACUUM (ANALYZE)" -f sql/explain.sql -f sql/06_indexes.sql -f sql/explain.sql -f sql/05_queries.sql -f sql/07_analyses.sql -f sql/tests.sql
```

Les dates sont relatives au chargement : exécuter les tests dans la foulée. Les valeurs PM2.5 dépendent seulement du capteur et de l’instant (générateur déterministe `demo.pm25`, sans `random()`) : un même relevé a toujours la même valeur. Le comparatif des plans et les [résultats mesurés](docs/handoff.md) portent sur 40 capteurs dans quatre zones fictives ; Sousse Nord permet de vérifier le cas d’un arrondissement équipé mais sans relevé. `sql/07_analyses.sql` ajoute le profil horaire de pollution, les capteurs actifs sans relevé récent et le coût contre l’économie estimée par mois.

## Organisation

- `docs/` : hypothèses, notation, contrat des vues et passation.
- `sql/` : schéma, contraintes, données de démonstration, vues, requêtes, index, analyses et tests PostgreSQL.
- `etl/` : réservé aux futurs traitements.
- `frontend/` : réservé au futur tableau de bord.

La base utilise des noms en minuscules sans accents. **Décision d’outillage :** le back-end livré est la base PostgreSQL (18) et ses six vues, qui forment l’interface du tableau de bord. Le front-end s’y connecte en lecture seule ; son framework relève d’Amal et ne modifie pas la base tant que le [contrat des vues](docs/contrat_vues.md) est respecté.

Commencer par [la passation](docs/handoff.md), puis lire les [hypothèses](docs/hypotheses.md), la [notation](docs/notation.md) et le [contrat des vues](docs/contrat_vues.md).
