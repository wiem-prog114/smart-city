# Tableau de bord (Q10) — première version

Application Streamlit en **lecture seule** sur la base de Q9. C'est une base de travail simple, qu'Amal reprendra pour le design. Elle lit uniquement les six vues du [contrat](../docs/contrat_vues.md) et les trois requêtes de [`sql/07_analyses.sql`](../sql/07_analyses.sql), lues directement dans ce fichier. La session PostgreSQL est ouverte en `default_transaction_read_only`.

## Installation

Python 3.12 ou plus récent, sous PowerShell, depuis la racine du dépôt :

```powershell
python -m venv frontend\.venv
.\frontend\.venv\Scripts\Activate.ps1
pip install -r frontend\requirements.txt
```

## Configuration

Les paramètres de connexion sont les variables standard de libpq : `PGHOST`, `PGPORT`, `PGUSER` et `PGDATABASE`. La base de démo est `smart_city_demo`, partagée avec l'ETL et reconstruite par [`lancer.ps1`](../README.md#démarrage-rapide). Sans variable ni `.env`, `db.py` vise `smart_city_q9`. Ces variables peuvent être définies dans la session ou dans un fichier `frontend\.env`, qui est facultatif et ignoré par git :

```powershell
Copy-Item frontend\.env.example frontend\.env   # localhost:5433, smartcity_lecture, smart_city_demo
```

Le mot de passe ne figure jamais dans le dépôt. Il se place dans `%APPDATA%\postgresql\pgpass.conf`, sous la forme `localhost:5433:*:smartcity_lecture:MOT_DE_PASSE`. Le serveur doit être démarré, et la base construite par `lancer.ps1` (ou à la main avec `sql/01` à `04` puis `08`, voir le [README](../README.md#exécuter-q9)). Si la base est injoignable, l'application l'indique en clair, avec les paramètres à vérifier.

### Rôle de connexion en lecture seule

L'application se connecte avec le rôle `smartcity_lecture`, pas avec `postgres`. Ce rôle :
- ne peut que lire les six vues du contrat et les quatre tables lues par les analyses (`mesure`, `capteur`, `arrondissement`, `intervention`) ;
- n'a aucun accès à `citoyen`, `trajet`, `technicien` ni aux autres tables ;
- démarre chaque session en `default_transaction_read_only`.

Les analyses sont des requêtes, pas des vues : c'est pourquoi ces tables lui sont accordées.

`lancer.ps1` crée le rôle et ses droits sur `smart_city_demo`. Seul le mot de passe se définit à part, **une fois par serveur**. À la main, exécutez les commandes suivantes en superutilisateur, depuis la racine du dépôt (le script est rejouable).

```powershell
psql -X -v ON_ERROR_STOP=1 -U postgres -d smart_city_demo -f sql/08_role_lecture.sql
psql -X -U postgres -d smart_city_demo -c "\password smartcity_lecture"
```

Ajoutez ensuite la ligne `localhost:5433:*:smartcity_lecture:MOT_DE_PASSE` à `%APPDATA%\postgresql\pgpass.conf`. Le rôle est global au serveur, mais ses droits sont propres à chaque base : après une reconstruction sous un nouveau nom de base, relancez `sql/08_role_lecture.sql` sur cette base. Pour vérifier les droits : `psql -X -v ON_ERROR_STOP=1 -U postgres -d smart_city_demo -f sql/tests_role.sql`. Le script n'écrit rien en base.

## Lancement

```powershell
streamlit run frontend/app.py
```

L'application s'ouvre sur <http://localhost:8501>. Les données sont mises en cache pendant 60 s. Le bouton **Actualiser** relit la base immédiatement, et l'heure du dernier chargement est affichée en heure de Tunis.

## Fraîcheur des données

Les données de démonstration de `sql/03_data.sql` sont **datées au moment du chargement** (relevés PM2.5 sur les heures qui précèdent `now()`), alors que les vues ne retiennent que les mesures des dernières 24 h. Une base chargée la veille n'a donc presque plus de relevés récents. L'application ne comble pas ce vide. Elle affiche les états vides tels quels :

- carte et zones les plus polluées sans données : « Aucune mesure PM2.5 dans les dernières 24 h… », pas de carte vide ; l'indicateur « zone la plus polluée » affiche « — » ;
- arrondissement filtré sans mesure (par exemple Sousse Nord, équipé mais sans relevé avant l'ETL de démo) : « Aucune mesure récente pour cet arrondissement » ;
- tableau ou analyse sans ligne : un message explicite à la place du tableau ;
- `v_predictif_mois` à (0, 0) : ce n'est pas un état vide, les indicateurs affichent 0 et 0.000 TND.

Pour retrouver des données fraîches, relancez [`lancer.ps1`](../README.md#démarrage-rapide) depuis la racine du dépôt. Le script reconstruit `smart_city_demo`, la contrôle, charge par l'ETL des relevés PM2.5 récents de Sousse Nord, puis ouvre l'application en `smartcity_lecture` :

```powershell
powershell -ExecutionPolicy Bypass -File .\lancer.ps1
```

Le tableau de bord et l'ETL (Q11) lisent la même base. Les relevés chargés par l'ETL apparaissent donc sur la carte, après **Actualiser** ou au plus tard 60 s plus tard. Pendant la démo, Sousse Nord est d'abord absent de la carte, puis il apparaît une fois l'ETL passé.

## Les 5 questions métier couvertes

Chaque question de [`sql/05_queries.sql`](../sql/05_queries.sql) correspond à un bloc de l'onglet « Tableau de bord ».

| # | Question | Vue | Affichage |
|---|---|---|---|
| 1 | Zones les plus polluées (PM2.5, 24 h) | `v_zones_polluees`, `v_carte_pollution` | Barres triées avec le repère OMS de 15 µg/m³ ; carte thermique centrée sur Sousse, avec un marqueur par capteur (infobulle : arrondissement et µg/m³ à 1 décimale) ; indicateur « zone la plus polluée » |
| 2 | Disponibilité par arrondissement | `v_disponibilite` | Tableau (un taux `NULL` s'affiche « — », pas 0 %) ; indicateur de disponibilité globale = Σ actifs / Σ total |
| 3 | Citoyens les plus engagés | `v_citoyens_engages` | Tableau du top 10, dans l'ordre de la vue |
| 4 | Maintenance prédictive du mois | `v_predictif_mois` | Indicateurs : nombre d'interventions et économie **estimée** en TND |
| 5 | Trajets qui économisent le plus de CO2 | `v_trajets_co2` | Tableau du top 10 (kg CO2), trajets déjà partis uniquement |

L'onglet « Analyses » présente les trois requêtes de `07_analyses.sql` :
- le profil horaire de PM2.5 sur 7 jours ;
- les capteurs actifs sans relevé depuis 24 h, avec la durée de silence en heures et minutes ;
- le coût comparé à l'économie estimée, mois par mois.

Le filtre par arrondissement s'applique à la carte, au tableau de disponibilité et aux capteurs muets. Les indicateurs du bandeau restent calculés sur toute la ville.

Les valeurs ne sont arrondies qu'à l'affichage. Seule exception : les arrondis déjà écrits dans `07_analyses.sql`, que l'application exécute tels quels.

## Tests

```powershell
cd frontend
python -m pytest
```

- `tests/test_contrat.py` vérifie, via `information_schema.columns`, que chaque vue expose exactement les colonnes du contrat, dans l'ordre.
- `tests/test_db.py` vérifie, **sans base**, les formats (taux `NULL` et taux global sans capteur → « — », TND), les messages d'état vide, la valeur (0, 0) de `v_predictif_mois` et le découpage de `07_analyses.sql` en exactement 3 requêtes. **Avec la base**, il vérifie la lecture des neuf sources, la ligne unique de `v_predictif_mois`, et qu'une écriture (`UPDATE`, `DELETE`, table temporaire, transaction explicite) via la connexion de `db.py` est refusée, sans modification de la base.
- `tests/test_app.py` exécute `app.py` avec le moteur de test de Streamlit (`streamlit.testing`). **Sans base**, il couvre les états vides et le message d'une base injoignable. **Avec la base**, il vérifie chaque bloc, le filtre par arrondissement, le bouton « Actualiser » (qui vide le cache) et l'heure de Tunis.

Les tests qui ont besoin de la base sont ignorés, avec le motif, si elle est injoignable. Pour viser un autre serveur : `$env:PGPORT = '5440'` avant `python -m pytest`.

## Fichiers

- `app.py` : l'interface.
- `db.py` : la connexion, une fonction par source, les formats d'affichage et les messages d'état vide.
- `requirements.txt` : les versions épinglées.
- `.env.example` : le modèle de configuration, sans mot de passe.
- `pytest.ini`, `tests/` : les tests.
