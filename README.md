# Smart City Analytics Platform

Projet de module IA2, ENISo — Neo-Sousse 2030.


## État

Q1–Q8 approuvées : [modèle conceptuel et cardinalités](docs/theorie/q1_q2.md), [diagramme E/A](docs/theorie/ea.svg) et [schéma relationnel](docs/theorie/q3_q8.md). Q9 fournit la base PostgreSQL, ses tests et les six vues destinées au tableau de bord. Q11 ajoute l’ETL Python de relevés CSV et le rapport quotidien de qualité de l’air.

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

## ETL et rapport quotidien (Q11)

`etl/` (Python 3.12 ou plus) charge des relevés CSV dans `mesure` et produit un rapport HTML de qualité de l’air sur les 24 dernières heures. Il travaille sur une **base séparée** de celle de Q9 : les relevés chargés modifieraient les résultats attendus par `sql/tests.sql` (par exemple, Sousse Nord n’y serait plus sans relevé).

```powershell
cd etl
python -m venv .venv; .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env        # base smart_city_etl, port 5433 ; aucun mot de passe
psql -X -v ON_ERROR_STOP=1 -d postgres -c "CREATE DATABASE smart_city_etl TEMPLATE template0 ENCODING 'UTF8'"
psql -X -v ON_ERROR_STOP=1 -d smart_city_etl -f ..\sql\01_schema.sql -f ..\sql\02_constraints.sql -f ..\sql\03_data.sql -f ..\sql\04_views.sql
python -m smartcity_etl charger exemples   # ou sans argument : etl\entree\*.csv
python -m smartcity_etl rapport            # etl\rapports\rapport_qualite_air_AAAA-MM-JJ.html
```

- **Format CSV** : UTF-8, virgule, point décimal, en-tête `uuid_capteur,code_grandeur,instant,valeur` ; `instant` en ISO 8601 **avec fuseau** (`2026-12-16T09:07:00+01:00` ou `…Z`).
- **Rejets** : chaque ligne invalide va dans `etl\rejets\<fichier>_rejets.csv` avec son numéro de ligne et la raison (capteur ou grandeur inconnus, grandeur incompatible avec le type de capteur, instant sans fuseau ou futur, valeur non numérique, négative ou non finie, champ manquant, doublon contradictoire, conflit avec une mesure déjà enregistrée).
- **Relance sans doublon** : la clé de `mesure` identifie le relevé ; un relevé déjà présent avec la même valeur est ignoré, avec une autre valeur il est rejeté, jamais écrasé. Relancer sur les mêmes fichiers n’écrit rien et régénère le même fichier de rejets.
- **Journal** : `etl\journaux\etl.log`. Code de sortie 0 si tous les fichiers ont été traités (des rejets ne sont pas un échec), 1 sinon.
- **Mot de passe** : uniquement dans `%APPDATA%\postgresql\pgpass.conf`. `.env` est ignoré par git ; `.env.example` n’en contient pas.

**Planification (Planificateur de tâches Windows)**, sous votre compte, quand vous êtes connecté :

```powershell
powershell -ExecutionPolicy Bypass -File etl\planification\installer_taches.ps1   # charge toutes les heures, rapport à 07:00
Start-ScheduledTask -TaskPath '\SmartCity\' -TaskName 'ETL-rapport'               # essai immédiat
powershell -ExecutionPolicy Bypass -File etl\planification\desinstaller_taches.ps1
```

Équivalent avec `schtasks` (remplacer le chemin si le dépôt est ailleurs) :

```bat
schtasks /Create /TN "SmartCity\ETL-chargement" /SC HOURLY /ST 00:05 /TR "\"%USERPROFILE%\Documents\smart city\etl\planification\lancer_etl.cmd\" charger"
schtasks /Create /TN "SmartCity\ETL-rapport" /SC DAILY /ST 07:00 /TR "\"%USERPROFILE%\Documents\smart city\etl\planification\lancer_etl.cmd\" rapport"
```

**Tests** : `cd etl; python -m pytest`. Les tests unitaires n’ont pas besoin de base. Les tests d’intégration créent une base jetable `smart_city_etl_test_*` (01 à 04), puis la suppriment ; ils sont ignorés si le serveur est injoignable, sauf avec `$env:ETL_EXIGER_INTEGRATION = '1'`.

## Organisation

- `docs/` : hypothèses, notation, contrat des vues et passation.
- `sql/` : schéma, contraintes, données de démonstration, vues, requêtes, index, analyses et tests PostgreSQL.
- `etl/` : ETL Python (Q11) qui charge les relevés CSV dans la base `smart_city_etl`, produit le rapport quotidien de qualité de l’air et sa planification ; voir [ETL et rapport quotidien](#etl-et-rapport-quotidien-q11).
- `frontend/` : tableau de bord Streamlit (Q10), en lecture seule sur les six vues et les analyses de `sql/07_analyses.sql` ; voir [frontend/README.md](frontend/README.md).

La base utilise des noms en minuscules sans accents. **Décision d’outillage :** le back-end livré est la base PostgreSQL (18) et ses six vues, qui forment l’interface du tableau de bord. Le front-end s’y connecte en lecture seule ; son framework relève d’Amal et ne modifie pas la base tant que le [contrat des vues](docs/contrat_vues.md) est respecté.

Commencer par [la passation](docs/handoff.md), puis lire les [hypothèses](docs/hypotheses.md), la [notation](docs/notation.md) et le [contrat des vues](docs/contrat_vues.md).
