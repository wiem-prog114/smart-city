# Smart City Analytics Platform

Projet de module IA2, ENISo — Neo-Sousse 2030.

## Démarrage rapide

Toute la démo en une commande, depuis la racine du dépôt, sous PowerShell :

```powershell
powershell -ExecutionPolicy Bypass -File .\lancer.ps1      # options : -Port 5433, -SansTests, -SansApp
```

Le script effectue, dans l’ordre :
1. il reconstruit la base de démo `smart_city_demo` : `sql/01` à `04`, `VACUUM (ANALYZE)`, `06`, puis `08` pour le rôle en lecture seule ;
2. il lance `sql/tests.sql`, `sql/tests_role.sql` et les tests `pytest` de `etl/` et de `frontend/` ;
3. il ajoute l’[extension](docs/theorie/extension.md) (`sql/09`, `10` et `11`) et lance `sql/tests_extension.sql` et `sql/tests_vie_quotidienne.sql` ;
4. il installe deux sondes d’air à Sousse Nord, génère des relevés PM2.5 récents pour elles et les charge par l’ETL ;
5. il écrit le rapport HTML ;
6. il ouvre l’application sur <http://localhost:8501> : la page des habitants, avec un lien vers le tableau de bord et la page « Base de données ».

Le bilan affiché indique les relevés chargés et rejetés, Sousse Nord sur la carte avant puis après l’ETL, et le chemin du rapport. Le script s’arrête à la première erreur. Il est rejouable : chaque lancement supprime et recrée `smart_city_demo`.

Pour voir les données arriver en temps réel, avec des capteurs et des véhicules **simulés**, sur une base à part supprimée à l’arrêt : `powershell -ExecutionPolicy Bypass -File .\direct.ps1` (voir [simulateur/README.md](simulateur/README.md)). Ajouter `-Telephone` pour ouvrir la page sur un téléphone du même Wi-Fi.

Prérequis :
- **PostgreSQL 18** démarré sur le port 5433 (voir [Serveur de test](#serveur-de-test)) ; `psql` sur le PATH ou dans `C:\Program Files\PostgreSQL\18\bin`.
- **`%APPDATA%\postgresql\pgpass.conf`** avec deux lignes, l’une pour `postgres` (création de la base, ETL), l’autre pour `smartcity_lecture` (tableau de bord). Le mot de passe du rôle se définit une fois par serveur (voir [frontend/README.md](frontend/README.md#rôle-de-connexion-en-lecture-seule)). Aucun mot de passe n’est dans le dépôt.
  ```text
  localhost:5433:*:postgres:MOT_DE_PASSE
  localhost:5433:*:smartcity_lecture:MOT_DE_PASSE
  ```
- **Le venv `frontend\.venv`** (voir [frontend/README.md](frontend/README.md#installation)). Il contient aussi les dépendances de l’ETL (`etl\requirements.txt`).

Pourquoi ces étapes :
- Les tests passent **avant** l’ETL, car ils supposent le parc de Q9 intact : 40 capteurs, et Sousse Nord sans relevé.
- Le parc de Q9 n’a **aucune sonde d’air à Sousse Nord**, seulement des capteurs de trafic, d’énergie, de déchets et d’éclairage. Or l’ETL refuse un PM2.5 venant d’un autre type de capteur. Le script installe donc deux sondes (`…0041`, `…0042`) avant de générer leurs relevés avec `etl/exemples/generer_releves_demo.py`.

## État

Q1–Q8 approuvées : [modèle conceptuel et cardinalités](docs/theorie/q1_q2.md), [diagramme E/A](docs/theorie/ea.svg) et [schéma relationnel](docs/theorie/q3_q8.md). Q9 fournit la base PostgreSQL, ses tests et les six vues destinées au tableau de bord. Q10 livre le tableau de bord React, servi par FastAPI, en lecture seule sur ces vues et sur les analyses de `sql/07_analyses.sql`, via le rôle `smartcity_lecture` (`sql/08_role_lecture.sql`). Q11 ajoute l’ETL Python de relevés CSV et le rapport quotidien de qualité de l’air. L’ETL et le tableau de bord partagent la base de démo `smart_city_demo`, construite par `lancer.ps1`. Le modèle de base compte 15 relations ; une [extension](docs/theorie/extension.md) facultative en ajoute 2, avec des règles plus strictes et neuf analyses.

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

> Pour la démo, [`lancer.ps1`](#démarrage-rapide) remplace cette reconstruction manuelle. Elle reste utile pour rejouer Q9 seule, avec les plans d’exécution (`explain.sql`) et les requêtes de `05_queries.sql`.

Depuis la racine du projet, avec `psql` sur le PATH, un serveur accessible et un rôle autorisé à créer une base. Les commandes utilisent les paramètres de connexion habituels de PostgreSQL (`PGHOST`, `PGPORT`, `PGUSER`). Choisir un **nouveau nom de base** à chaque reconstruction. Sous PowerShell, si nécessaire : `$env:PGCLIENTENCODING = 'UTF8'`.

```sh
psql -X -P pager=off -v ON_ERROR_STOP=1 -d postgres -c "CREATE DATABASE smart_city_q9 TEMPLATE template0 ENCODING 'UTF8'"
psql -X -P pager=off -v ON_ERROR_STOP=1 -d smart_city_q9 -f sql/01_schema.sql -f sql/02_constraints.sql -f sql/03_data.sql -f sql/04_views.sql -c "VACUUM (ANALYZE)" -f sql/explain.sql -f sql/06_indexes.sql -f sql/explain.sql -f sql/05_queries.sql -f sql/07_analyses.sql -f sql/tests.sql
```

Les dates sont relatives au chargement : exécuter les tests dans la foulée. Les valeurs PM2.5 dépendent seulement du capteur et de l’instant (générateur déterministe `demo.pm25`, sans `random()`) : un même relevé a toujours la même valeur. Le comparatif des plans et les [résultats mesurés](docs/handoff.md) portent sur 40 capteurs dans quatre zones ; `sql/11` en ajoute quatre autres et 64 capteurs ; Sousse Nord permet de vérifier le cas d’un arrondissement équipé mais sans relevé. `sql/07_analyses.sql` ajoute le profil horaire de pollution, les capteurs actifs sans relevé récent et le coût contre l’économie estimée par mois.

## ETL et rapport quotidien (Q11)

`etl/` (Python 3.12 ou plus) charge des relevés CSV dans `mesure` et produit un rapport HTML de qualité de l’air sur les 24 dernières heures.

**Base** : l’ETL écrit dans la base de démo `smart_city_demo`, que le tableau de bord lit. Les relevés qu’il charge apparaissent donc sur la carte, et le rapport donne les mêmes moyennes que l’écran pour un même instant. [`lancer.ps1`](#démarrage-rapide) construit cette base, la contrôle, puis lance l’ETL. `sql/tests.sql` suppose Sousse Nord sans relevé : il se lance sur une base neuve, avant tout chargement par l’ETL, comme le fait le script.

Sans le script, une fois la base construite :

```powershell
Copy-Item etl\.env.example etl\.env        # base smart_city_demo, port 5433 ; aucun mot de passe
cd etl
..\frontend\.venv\Scripts\Activate.ps1     # ou un venv propre : pip install -r requirements.txt
python exemples\generer_releves_demo.py    # relevés PM2.5 récents de Sousse Nord dans etl\entree (sondes d'air requises)
python -m smartcity_etl charger            # etl\entree\*.csv ; ou un chemin : charger exemples
python -m smartcity_etl rapport            # etl\rapports\rapport_qualite_air_AAAA-MM-JJ.html
```

Les exemples de `etl/exemples/*.csv` sont datés du 16/12/2026 : chargés, ils sortent de la fenêtre de 24 h et n’apparaissent pas sur la carte. Ils servent à montrer les rejets. Le générateur écrit `etl/entree/releves_nord_demo.csv` dans le même format. Il produit 96 relevés par sonde d’air active de Sousse Nord, au pas de 15 min, sur les 24 h précédant le `now()` du serveur. Ses valeurs sont déterministes : ce sont celles de `demo.pm25`. Le relancer puis recharger n’écrit rien de nouveau.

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

**Tests** : `cd etl; python -m pytest`. Les tests unitaires n’ont pas besoin de base. Les tests d’intégration créent une base jetable `smart_city_etl_test_*` (01 à 04), puis la suppriment. Ils n’écrivent jamais dans `smart_city_demo`, même si `PGDATABASE` la désigne. Ils sont ignorés si le serveur est injoignable, sauf avec `$env:ETL_EXIGER_INTEGRATION = '1'`.

## Organisation

- `docs/` : hypothèses, notation, contrat des vues et passation.
- `sql/` : schéma, contraintes, données de démonstration, vues, requêtes, index, analyses et tests PostgreSQL.
- `etl/` : ETL Python (Q11) qui charge les relevés CSV dans la base de démo `smart_city_demo`, produit le rapport quotidien de qualité de l’air et sa planification, avec un générateur de relevés de démo ; voir [ETL et rapport quotidien](#etl-et-rapport-quotidien-q11).
- `frontend/` : tableau de bord React et son serveur FastAPI (Q10), en lecture seule (rôle `smartcity_lecture`) sur les six vues, les analyses de `sql/07_analyses.sql` et, si elle est chargée, l’extension ; voir [frontend/README.md](frontend/README.md).
- [Extension du modèle](docs/theorie/extension.md) : `sql/09_regles_avancees.sql` (règles et historique des statuts), `sql/10_analyses_avancees.sql` (schéma `pilotage`), `sql/11_vie_quotidienne.sql` (schéma `vie`, pour la page des habitants), `sql/tests_extension.sql`, `sql/bench_volume.sql` et `docs/theorie/verifier_normalisation.py`. Elle s’installe après `tests.sql` et `tests_role.sql`, qui supposent la base sans extension.
- `simulateur/` et `direct.ps1` : le mode direct, avec des données simulées en temps réel dans une base à part ; voir [simulateur/README.md](simulateur/README.md).
- `lancer.ps1` : la démo complète en une commande ; voir [Démarrage rapide](#démarrage-rapide).

La base utilise des noms en minuscules sans accents. **Décision d’outillage :** le back-end livré est la base PostgreSQL (18) et ses six vues, qui forment l’interface du tableau de bord. Le front-end (React et FastAPI) s’y connecte en lecture seule et ne dépend que du [contrat des vues](docs/contrat_vues.md) ; les blocs de l’extension disparaissent si elle n’est pas chargée.

Commencer par [la passation](docs/handoff.md), puis lire les [hypothèses](docs/hypotheses.md), la [notation](docs/notation.md) et le [contrat des vues](docs/contrat_vues.md).
