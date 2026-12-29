# Tableau de bord (Q10)

Interface **React** (TypeScript, Vite) en **lecture seule** sur la base de Q9. Elle remplace la première version Streamlit.

```text
PostgreSQL ── db.py ── app.py (FastAPI) ── /api/tableau ── web/ (React)
sql/*.sql ──────────── app.py ──────────── /api/sql ───────── page « Base de données »
```

`db.py` est le seul fichier qui contient des requêtes. Il lit les six vues du [contrat](../docs/contrat_vues.md) et les trois requêtes de [`sql/07_analyses.sql`](../sql/07_analyses.sql), lues directement dans ce fichier, dans une session `default_transaction_read_only`. Si l'extension (`sql/09` et `10`) est chargée, il lit aussi cinq sources du schéma `pilotage` ; sinon, leurs blocs n'apparaissent pas. `app.py` transforme ses résultats en JSON et sert l'interface compilée.

## Les pages

| Adresse | Pour qui |
|---|---|
| `/` | Tous les habitants, au téléphone d'abord : l'air de son quartier, « Pour qui ? », une carte à toucher, une question à écrire ou à choisir, la réponse en une phrase, lisible à voix haute. |
| `/?vue=tableau` | Le tableau de bord complet. |
| `/?vue=base` | La base de données expliquée. |

La page des habitants (`web/src/accueil/`) lit `/api/citoyen` : ni nom de citoyen, ni SQL. Ses règles :
- aucun sigle, aucune unité, aucun mot technique (un test le vérifie) ;
- un quartier sans relevé récent n'est jamais classé ni conseillé : « pas mesuré » ;
- ce que la base ne mesure pas (pollen, fumée de cigarette, bruit, pluie, mer, parking…) est dit tel quel ;
- « Pour qui ? » reste dans le téléphone : rien n'est envoyé, ni mis dans l'adresse ;
- la question écrite est comprise par mots-clés dans la page, sans service extérieur. Les fautes de frappe d'une lettre sont tolérées.

Les couches Chaleur, Voitures, Monde et Poubelles demandent `sql/11_vie_quotidienne.sql` ; sans lui, seule la couche Air reste. Seuils et sources des conseils : [docs/hypotheses.md](../docs/hypotheses.md#page-des-habitants).

**Sur un téléphone du même Wi-Fi** : `$env:HOTE = '0.0.0.0'; python frontend/app.py`. L'adresse à ouvrir s'affiche au démarrage. Windows demande une fois d'autoriser Python sur le réseau privé. Tout appareil de ce Wi-Fi peut alors lire l'application : à éviter sur un réseau public. « Trouver mon quartier » n'apparaît pas dans ce cas, car les navigateurs réservent la position aux adresses sécurisées.

## Installation

Python 3.12 ou plus récent, sous PowerShell, depuis la racine du dépôt :

```powershell
python -m venv frontend\.venv
.\frontend\.venv\Scripts\Activate.ps1
pip install -r frontend\requirements.txt
```

Node n'est **pas** nécessaire pour lancer l'application : l'interface compilée (`web/dist`) est dans le dépôt. Il ne sert qu'à la modifier (voir [Modifier l'interface](#modifier-linterface)).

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
python frontend/app.py
```

L'application s'ouvre sur <http://localhost:8501> (autre port : `$env:PORT = '8600'`). Elle n'écoute que sur le poste local. Elle fonctionne **sans Internet** : polices et fond de carte sont dans le dépôt. Les données sont mises en cache pendant 60 s. La page relit la base chaque minute tant que son onglet est visible ; le bouton **Actualiser** la relit immédiatement, et l'heure du dernier chargement est affichée en heure de Tunis, en bas de page.

## Mode direct

[`direct.ps1`](../simulateur/README.md) ouvre le même tableau de bord sur une base à part où des capteurs et des véhicules **simulés** écrivent en temps réel. `app.py` écoute PostgreSQL (`LISTEN`) et transmet chaque écriture à la page (`/api/flux`, Server-Sent Events) ; les vues sont relues au plus toutes les 4 s. La carte montre chaque relevé à son arrivée et les véhicules en mouvement (un clic en suit un), et le bloc « De la rue à l'écran » suit une donnée du capteur à la page. Le bouton **Suspendre le direct** fige tout.

Sur une base sans schéma `direct`, rien de cela n'apparaît et la page se comporte comme décrit ci-dessus.

## Fraîcheur des données

Les données de démonstration de `sql/03_data.sql` sont **datées au moment du chargement** (relevés PM2.5 sur les heures qui précèdent `now()`), alors que les vues ne retiennent que les mesures des dernières 24 h. Une base chargée la veille n'a donc presque plus de relevés récents. L'application ne comble pas ce vide. Elle affiche les états vides tels quels :

- carte et zones les plus polluées sans données : « Aucune mesure PM2.5 dans les dernières 24 h… », aucun point sur la carte ; l'indicateur « zone la plus polluée » affiche « — » ;
- arrondissement filtré sans mesure (par exemple Sousse Nord, équipé mais sans relevé avant l'ETL de démo) : « Sousse Nord n’a pas de mesure récente » ;
- tableau ou analyse sans ligne : un message explicite à la place du tableau ;
- `v_predictif_mois` à (0, 0) : ce n'est pas un état vide, les indicateurs affichent 0 et 0 TND.

Pour retrouver des données fraîches, relancez [`lancer.ps1`](../README.md#démarrage-rapide) depuis la racine du dépôt. Le script reconstruit `smart_city_demo`, la contrôle, charge par l'ETL des relevés PM2.5 récents de Sousse Nord, puis ouvre l'application en `smartcity_lecture`. Avec `-SansApp`, il s'arrête avant d'ouvrir l'application ; lancez-la ensuite avec `python frontend/app.py`.

Le tableau de bord et l'ETL (Q11) lisent la même base. Les relevés chargés par l'ETL apparaissent donc sur la carte, après **Actualiser** (ou un rechargement de la page, au plus tard 60 s après). Pendant la démo, Sousse Nord est d'abord absent de la carte, puis il apparaît une fois l'ETL passé.

## Les 5 questions métier couvertes

Chaque question de [`sql/05_queries.sql`](../sql/05_queries.sql) correspond à un bloc de la page.

| # | Question | Vue | Affichage |
|---|---|---|---|
| 1 | Zones les plus polluées (PM2.5, 24 h) | `v_zones_polluees`, `v_carte_pollution` | Carte de Sousse où chaque capteur sème un grain par 0,1 µg/m³, ou carte thermique au choix ; classement avec le repère OMS de 15 µg/m³ ; un clic sur une zone montre ses capteurs un par un ; indicateur « zone la plus polluée » |
| 2 | Disponibilité par arrondissement | `v_disponibilite` | Un point par capteur, plein s'il est actif (un taux `NULL` s'affiche « — », pas 0 %) ; indicateur de disponibilité globale = Σ actifs / Σ total |
| 3 | Citoyens les plus engagés | `v_citoyens_engages` | Classement du top 10, dans l'ordre de la vue |
| 4 | Maintenance prédictive du mois | `v_predictif_mois` | Indicateurs : nombre d'interventions et économie **estimée** en TND |
| 5 | Trajets qui économisent le plus de CO2 | `v_trajets_co2` | Top 10 (kg de CO₂) : la longueur du trait suit l'économie ; trajets déjà partis uniquement |

La page présente aussi les trois requêtes de `07_analyses.sql` :
- le profil horaire de PM2.5 sur 7 jours ;
- les capteurs actifs sans relevé depuis 24 h, avec la durée de silence en heures et minutes ;
- le coût comparé à l'économie estimée, mois par mois.

Avec l'extension (`sql/10_analyses_avancees.sql`), elle ajoute :
- les véhicules sur la carte, à leur dernière position connue ;
- les épisodes de pollution des 7 derniers jours (heures consécutives au-dessus de 25 µg/m³) ;
- l'ordre de visite des capteurs, avec les quatre parts du score et ses motifs ;
- pour une zone sans mesure, une estimation annoncée comme telle, avec l'erreur de la méthode. Elle n'entre ni dans le classement ni dans les indicateurs.

Le filtre par arrondissement s'applique à la carte, à la disponibilité et aux capteurs muets. Il est gardé dans l'adresse (`?zone=Sousse+Nord`). Les indicateurs du bandeau restent calculés sur toute la ville.

Sous chaque bloc, **Données et SQL** ouvre la preuve du chiffre : la vue lue, sa règle de calcul, la requête réellement exécutée par `db.py`, sa durée et toutes les lignes.

Les valeurs ne sont arrondies qu'à l'affichage (`web/src/format.ts`). Seule exception : les arrondis déjà écrits dans `07_analyses.sql`, que l'application exécute tels quels.

## Page « Base de données »

Elle explique la base à partir des fichiers de `sql/`, lus à chaque ouverture : la page suit le dépôt, elle n'en garde pas de copie.

- **Schéma** : le diagramme entité-association se transforme en schéma relationnel. Une table montre ses colonnes, dépendances et contraintes ; une association, ses cardinalités et ce qu'elle devient.
- **Requêtes** : chacune des neuf se suit clause par clause, et les tables lues s'allument au fur et à mesure.
- **Règles** : les écritures que `sql/tests.sql` fait refuser, avec le code d'erreur et la contrainte en cause. Rien n'est exécuté depuis la page.
- **Équipes** : une simulation de `verifier_equipe()`, étape par étape jusqu'au `COMMIT`.
- **Normalisation** et **index** : anomalies évitées, formes normales, blocs lus avant et après.
- **Extension** : les règles de `sql/09` et les analyses de `sql/10`, si ces fichiers sont présents.

Les explications sont dans `web/src/base/textes.ts` et `extension.ts`. Les tests échouent si une table, une contrainte, un déclencheur, un index ou un extrait de requête de `sql/` n'y correspond plus : après une modification de `sql/`, lancez `npm test`.

## Fond de carte

`web/public/carte/sousse.json` contient le trait de côte, les rues, les oueds et le rail réels de Sousse. Source : [Overture Maps](https://overturemaps.org), objets © les contributeurs d'OpenStreetMap, licence ODbL (mention affichée sur la carte). Il ne contient **aucune donnée du projet** et ne définit aucune limite d'arrondissement. `web/outils/fond_de_carte.py` le reconstruit.

L'étalement des grains autour d'un capteur est illustratif, et la légende le dit : seul leur nombre est une mesure.

## Modifier l'interface

Avec Node 22 ou plus récent, et `python frontend/app.py` lancé à côté :

```powershell
cd frontend\web
npm ci
npm run dev      # http://localhost:5173, rechargé à chaque enregistrement
npm test         # tests de l'interface, sans base
npm run build    # met à jour web/dist : à commiter avec les sources
```

## Tests

```powershell
cd frontend
python -m pytest
```

- `tests/test_contrat.py` vérifie, via `information_schema.columns`, que chaque vue expose exactement les colonnes du contrat, dans l'ordre.
- `tests/test_db.py` vérifie, **sans base**, les fonctions de `db.py` et le découpage de `07_analyses.sql` en exactement 3 requêtes. **Avec la base**, il vérifie la lecture des neuf sources et qu'une écriture est refusée, sans modification de la base.
- `tests/test_app.py` vérifie le serveur. **Sans base** : états vides, base injoignable, conversion en JSON, interface servie. **Avec la base** : les neuf sources et leur SQL, Sousse Nord absent tant qu'il n'a pas de relevé, le cache et « Actualiser », l'heure de Tunis, et les sources de l'extension si elle est chargée.
- `web/src/tests/` (`npm test`) vérifie, **sans base**, que chaque objet de `sql/` est expliqué et que chaque extrait cité est exact, puis l'affichage : indicateurs, titres, filtre, états vides, « — » pour un taux `NULL`, message d'erreur, volet « Données et SQL ».

Les tests qui ont besoin de la base sont ignorés, avec le motif, si elle est injoignable. Ils supposent une base neuve, avant l'ETL. Pour viser un autre serveur : `$env:PGPORT = '5440'` avant `python -m pytest`.

## Fichiers

- `db.py` : la connexion, une fonction par source et les messages d'état vide.
- `app.py` : le serveur (API en lecture seule et fichiers de l'interface). `flux.py` : la diffusion du mode direct.
- `web/src/` : l'interface. `App.tsx` assemble la page, `blocs/` contient un fichier par thème, `carte/` la carte, `direct/` le mode direct, `base/` la page « Base de données », `sources.ts` les règles et colonnes du volet « Données et SQL », `styles.css` les couleurs et la mise en page.
- `web/dist/` : l'interface compilée. Ne pas la modifier à la main.
- `requirements.txt` : les versions épinglées. `.env.example` : le modèle de configuration, sans mot de passe.
