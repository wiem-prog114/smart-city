# Passation

## État

Q1–Q8 approuvées (commit `e0f8aa3`). Q9 reconstruite le 17 décembre 2026 sur **PostgreSQL 18.2** (`PostgreSQL 18.2 on x86_64-windows, compiled by msvc-19.44.35222, 64-bit`, serveur local `$HOME\pg_smartcity`, port 5433) à partir d’une base comptant **zéro table** dans `public`. Les cinq questions métier, les [six vues](contrat_vues.md) et les trois analyses de `sql/07_analyses.sql` sont exécutables.

Le tableau de bord React (Q10), le mode direct et l’[extension du modèle](theorie/extension.md) (3 relations de plus, soit 18) sont fusionnés dans `main` depuis le 29 décembre 2026. Les sections suivantes gardent les mesures à leur date ; l’état des tests après la fusion est dans la dernière note de séance.

Wiem : modélisation, base de données, back-end. Amal : front-end, extension et relecture du contrat des vues.

## Règles d’affichage à conserver

Une zone sans mesure récente ne figure pas sur la carte de pollution, mais elle reste dans la disponibilité ; si elle n’a aucun capteur, le taux vaut `NULL`, pas 0 %. Les trajets planifiés n’apparaissent pas dans le classement CO₂.

## Rejouer le chargement et les contrôles

Dans un terminal à la racine, démarrer le serveur et régler `PGPORT` comme indiqué dans le [README](../README.md). Choisir un nom de base neuf. Arrêter en cas d’erreur.

```sh
psql -X -P pager=off -v ON_ERROR_STOP=1 -d postgres -c "CREATE DATABASE smart_city_controle TEMPLATE template0 ENCODING 'UTF8'"
psql -X -P pager=off -v ON_ERROR_STOP=1 -d smart_city_controle -f sql/01_schema.sql -f sql/02_constraints.sql -f sql/03_data.sql -f sql/04_views.sql -c "VACUUM (ANALYZE)"
psql -X -P pager=off -v ON_ERROR_STOP=1 -d smart_city_controle -f sql/explain.sql -f sql/06_indexes.sql -f sql/explain.sql
psql -X -P pager=off -v ON_ERROR_STOP=1 -d smart_city_controle -f sql/05_queries.sql -f sql/07_analyses.sql -f sql/tests.sql
```

### Résultats du chargement et des tests

Base `smart_city_20261217_120602`, chargée puis contrôlée dans la foulée. Les moyennes sur 24 h dépendent de l’heure du chargement ; les valeurs de chaque relevé, elles, sont reproductibles.

- 4 zones fictives × 10 capteurs, 5 types, 3 statuts. Les 12 capteurs d’air ont chacun **672 observations PM2.5** espacées de 15 minutes (7 jours), soit **8 064 relevés PM2.5**, tous égaux au générateur `demo.pm25`. Les autres grandeurs comptent 2 832 relevés horaires.
- Disponibilité : Médina **9/10 (90 %)**, Jawhara **8/10 (80 %)**, Riadh **7/10 (70 %)**, Nord **5/10 (50 %)**.
- Pollution des dernières 24 h au contrôle : Médina **33,46**, Jawhara **25,70**, Riadh **20,07 µg/m³**. Nord n’a aucun relevé. Profil horaire sur 7 jours : minimum **20,90 µg/m³** à 4 h, pointes **32,68** à 8 h et **30,86** à 18 h.
- **34 interventions** sur 6 mois civils. Les 2 prédictives du mois courant représentent **400 TND estimés** pour 140 TND de coût (solde estimé +260 TND).
- 30 citoyens (premier : Inès Saïdi, 96 ; Ala Rekik, 74, retenu au 10e rang devant Sarrah Gharbi, 74, par identifiant), 8 consultations, 129 participations, 4 véhicules, 120 positions. 64 trajets : 60 effectués, 4 planifiés exclus ; premier trajet : Riadh → Médina (2,03 kg de CO₂ économisés, trajet 22 ; données révisées le 29/12/2026).
- Capteurs actifs sans relevé depuis 24 h : les 5 actifs de Nord (jamais relevés) et le compteur 25 de Jawhara (muet depuis 2 jours).
- `tests.sql` : **18 écritures invalides rejetées pour la contrainte attendue**, dont mesure négative, mesure `NaN` et score négatif ; remplacement du dernier intervenant accepté dans la même transaction. Les contrôles des séries, des volumes, des quatre taux et des six vues passent ; un départ dans une seconde est exclu de `v_trajets_co2`, un départ à l’instant présent y figure. Les mutations des tests sont annulées.

### Plans avant et après indexation

Même chargement et mêmes requêtes `EXPLAIN (ANALYZE, BUFFERS)`, avant puis après `06_indexes.sql`. Statistiques et visibilité préparées par `VACUUM (ANALYZE)` avant le premier passage, sans modification des données entre phases. Six passages de `sql/explain.sql` de chaque côté de `-f sql/06_indexes.sql` : le premier chauffe le cache, puis médiane de cinq `Execution Time` (hors planification). [Plans complets avant](performance/avant.txt) · [Plans complets après](performance/apres.txt) : cinquième passage mesuré de chaque phase, pas nécessairement le passage médian.

| Requête | Avant (ms) | Après (ms) | Lecture du résultat |
|---|---:|---:|---|
| Carte, moyenne par capteur | 1,705 | 1,267 | Le parcours des mesures passe de `Bitmap Heap Scan` sur `mesure_pkey` à `Index Only Scan` sur l’index partiel (`Heap Fetches: 0`) ; 1 152 mesures retenues ; tampons lus sur ce nœud : 78 avant, 10 après (80 et 12 pour la requête entière, passage archivé). |
| Classement des zones | 1,532 | 1,080 | Même changement de plan sur les mêmes 1 152 mesures. |
| Prédictif du mois | 0,058 | 0,068 | PostgreSQL conserve un `Seq Scan` sur les 34 interventions : le nouvel index n’est pas utilisé, l’écart de temps n’est pas attribuable à l’index. |

Médianes mesurées sur ce seul chargement : temps locaux, sur données en cache et en dessous de 2 ms, avec des passages isolés plus lents de part et d’autre (jusqu’à 2,25 ms avant, 1,65 ms après). Ils ne prédisent pas les performances d’un parc plus grand : voir la [mesure sur 5,26 millions de relevés](theorie/extension.md#performance-sur-526-millions-de-relevés).

## Q11 — ETL et rapport quotidien

Code dans `etl/` ; mode d’emploi, planification et format CSV dans le [README](../README.md#etl-et-rapport-quotidien-q11). L’ETL écrit dans `mesure`, dans la base de démo `smart_city_demo` que lit aussi le tableau de bord (depuis le 19/12/2026, voir la note de séance). `sql/tests.sql` se lance sur une base neuve, avant tout chargement par l’ETL.

### Résultats des tests

Le 17 décembre 2026, sur un cluster PostgreSQL 18.2 jetable (`initdb` local, port 5440, supprimé ensuite), Python 3.14.4, psycopg2 2.9.12 :

- `python -m pytest` avec `ETL_EXIGER_INTEGRATION=1` : **27 tests passés**, dont 3 d’intégration sur une base `smart_city_etl_test_*` créée puis supprimée.
- Exemples (`etl/exemples`), premier passage : nord **18 lues, 16 insérées, 2 répétitions ignorées, 0 rejet** ; air **25 lues, 12 insérées, 13 rejetées** (12 raisons distinctes, dont 2 lignes en doublon contradictoire). Second passage : **0 insérée, 28 déjà présentes**, mêmes 13 rejets, fichier de rejets identique octet pour octet.
- Une ligne qui contredit une mesure de Q9 est rejetée (« conflit ») et la valeur enregistrée reste inchangée.
- Rapport : moyennes par zone identiques à `v_zones_polluees` ; les relevés récents chargés par l’ETL y sont comptés.
- `lancer_etl.cmd rapport` lancé depuis un autre dossier : code 0. Les scripts `installer_taches.ps1` et `desinstaller_taches.ps1` ont été vérifiés syntaxiquement ; **aucune tâche n’a été enregistrée** sur ce poste.

Ces tests n’ont pas tourné sur le serveur `$HOME\pg_smartcity` (port 5433), faute d’accès sans mot de passe. Pour les y rejouer : `cd etl; $env:PGPORT = '5433'; $env:ETL_EXIGER_INTEGRATION = '1'; python -m pytest`.

## Décisions prises

- **Hypothèses du sujet** : économie *estimée* affichée comme telle, date d’installation sur le capteur, PM2.5 sur 24 h. Justifications dans [hypotheses.md](hypotheses.md).
- **Validateur** : exactement un par intervention (`1:1`), un technicien pouvant valider plusieurs interventions (`0:n`), toujours distinct des intervenants.
- **Arrondissement** : rattachement administratif déclaré à l’installation, pas un calcul depuis des coordonnées GPS approximatives ; les zones sont fictives. Aucune DF `(latitude, longitude) → code_arrondissement`.
- **Outils** : la base PostgreSQL et ses six vues constituent le back-end livré ; le tableau de bord s’y connecte en lecture seule. Amal a remplacé la première version Streamlit par React et FastAPI (29/12/2026).
- **ETL — instants** : un instant sans fuseau est rejeté plutôt qu’interprété (UTC ou Tunis serait une supposition) ; un instant postérieur au `now()` du serveur est rejeté, comme les vues l’ignoreraient.
- **ETL — doublons** : même clé et même valeur, la ligne est ignorée (envoi répété) ; même clé et valeur différente, dans le fichier ou par rapport à la base, la ligne est rejetée, sans écrasement, car on ne sait pas quelle valeur est juste.
- **ETL — grandeur et type** : une grandeur doit correspondre au type du capteur (PM2.5 pour la qualité de l’air, DEBIT pour le trafic, PUISS pour l’énergie, REMPL pour les déchets, ECL pour l’éclairage).
- **Rapport** : repère de 15 µg/m³ (valeur guide journalière OMS 2021) comparé à la moyenne sur 24 h glissantes ; c’est un repère, pas un constat de dépassement réglementaire.
- **Interface** : fenêtre `(maintenant − 24 h, maintenant]`, mois civil de Tunis, pas de point sans mesure, ex æquo départagés par identifiant, trajets planifiés exclus du classement CO₂.

## Notes de séance

```text
Date : 19/12/2026
Auteur ou autrice : Wiem
Terminé :
  - Q10 livré : tableau de bord Streamlit en lecture seule sur les six vues et les trois analyses (frontend/).
  - Rôle smartcity_lecture (sql/08_role_lecture.sql) :
      - LOGIN sans super-droits, lecture seule par défaut ;
      - SELECT sur les 6 vues et sur mesure, capteur, arrondissement, intervention, rien d'autre ;
      - vérifié par sql/tests_role.sql ; le tableau de bord s'y connecte.
  - Base de démo unique smart_city_demo pour l'ETL et le tableau de bord (etl/.env.example, frontend/.env.example) :
      - les relevés chargés par l'ETL apparaissent sur la carte ;
      - les tests d'intégration de l'ETL gardent leur base jetable smart_city_etl_test_*.
  - lancer.ps1 : démo en une commande :
      - base neuve, puis tests SQL et pytest ;
      - deux sondes d'air installées à Sousse Nord ;
      - CSV généré (etl/exemples/generer_releves_demo.py), puis ETL et rapport ;
      - Streamlit.
  - Vérifié sur un serveur jetable (PostgreSQL 18.2, port 5440, supprimé ensuite), trois lancements consécutifs :
      - tests SQL OK ; pytest etl 27 passés, frontend 39 passés, 0 ignoré ;
      - 192 relevés chargés, 0 rejeté ;
      - Sousse Nord : 0 capteur sur la carte avant l'ETL, 2 après, confirmé dans une session Streamlit réelle.
Blocages :
  - Le parc de Q9 n'a aucune sonde d'air à Sousse Nord : l'ETL rejette un PM2.5 venant d'un compteur de trafic, d'énergie, etc.
  - frontend/tests/test_app.py suppose Sousse Nord sans relevé : ces tests ne peuvent pas passer après l'ETL de démo.
  - pg_isready est bloqué par Application Control : lancer.ps1 vérifie le serveur avec psql.
Décisions et validations :
  - lancer.ps1 installe les sondes ...0041 et ...0042 (actives, Sousse Nord) juste avant l'ETL.
      - sql/ reste inchangé : tests.sql compte toujours 40 capteurs.
  - Les tests (SQL et pytest) passent avant l'ETL, sur la base neuve.
  - Les valeurs générées sont celles de demo.pm25 : relancer le générateur puis l'ETL n'écrit rien de nouveau.
  - Les sondes de Sousse Nord restent dans lancer.ps1 (scénario de démo) ; sql/ inchangé.
  - lancer.ps1 validé sur le serveur $HOME\pg_smartcity (port 5433) le 19/12/2026 : tests SQL OK, pytest 27 + 39, 192 relevés chargés, Sousse Nord 0 → 2.
Points restant à décider :
  - Aucun.
Prochaine action et responsable :
  - Wiem : tag v1.0-base posé ; rédaction du rapport.
  - Amal : ajoutée au dépôt, design du tableau de bord sur la branche design (voir docs/passation_front.md).
```

```text
Date : 29/12/2026
Auteur ou autrice : Amal
Terminé :
  - Tableau de bord React et page « Base de données » (frontend/), à la place de Streamlit.
  - Mode direct : capteurs et véhicules simulés dans une base à part (simulateur/, direct.ps1).
  - Extension du modèle : sql/09, sql/10, tests_extension.sql, preuve des formes normales par le calcul.
  - Les deux pull requests sont fusionnées dans main.
  - Tests relancés sur main sous Linux (PostgreSQL 18.7) :
      - tests.sql, tests_role.sql et tests_extension.sql OK ;
      - pytest : etl 29, frontend 49 (dont 1 qui demande l'extension), simulateur 10 ;
      - interface (npm test) : 41 ;
      - verifier_normalisation.py : tout concorde, 17 relations.
Blocages :
  - Aucun.
Décisions et validations :
  - tests.sql et tests_role.sql passent avant l'extension : ils supposent la base sans elle.
  - Le gain de CO₂ par km vient de facteurs publiés, européens (docs/hypotheses.md).
Points restant à décider :
  - arrondissement.nom doit-il être UNIQUE ?
Prochaine action et responsable :
  - Wiem et Amal : installer les tâches planifiées sur un poste Windows et vérifier le rapport de 07:00.
  - Wiem : rédaction du rapport.
```

## Note de séance — vrais quartiers du Grand Sousse

```text
Date : 2026-12-29
Terminé :
  - 24 vrais quartiers dans 8 zones, table secteur et vues par quartier (sql/11).
  - Capteurs placés dans ces quartiers : 40 dans sql/03, 64 de plus dans sql/11, soit 104.
  - Dernière heure des véhicules sur les vraies rues ; consommation électrique selon l'heure.
  - Carte des habitants à deux niveaux : zones, puis quartiers.
  - Tests : etl 30, frontend 50, simulateur 10, interface 94 ; verifier_normalisation.py : 18 relations.
À faire après git pull :
  - Relancer lancer.ps1 : la base de démonstration doit être reconstruite. Aucun nouveau paquet.
```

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
