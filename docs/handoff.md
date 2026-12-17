# Passation

## État

Q1–Q8 approuvées (commit `e0f8aa3`). Q9 reconstruite sur PostgreSQL 18.2 à partir d’une base comptant **zéro table** dans `public`. Les cinq questions métier et les [six vues](contrat_vues.md) sont exécutables.

Wiem : modélisation, base de données, back-end. Amal : front-end et relecture du contrat des vues.

## Prochaine étape

Amal peut brancher le tableau de bord sur les vues : une zone sans mesure récente ne figure pas sur la carte de pollution. Elle reste dans la disponibilité ; si elle n’a aucun capteur, le taux vaut `NULL`, pas 0 %.

## Rejouer le chargement et les contrôles

Dans un terminal à la racine, utiliser `psql` avec les paramètres de connexion du serveur (voir le [README](../README.md)). Choisir un nom de base neuf. Arrêter en cas d’erreur.

```sh
psql -X -v ON_ERROR_STOP=1 -d postgres -c "CREATE DATABASE smart_city_controle TEMPLATE template0 ENCODING 'UTF8'"
psql -X -v ON_ERROR_STOP=1 -d smart_city_controle -f sql/01_schema.sql -f sql/02_constraints.sql -f sql/03_data.sql -f sql/04_views.sql -c "VACUUM (ANALYZE)"
psql -X -v ON_ERROR_STOP=1 -d smart_city_controle -f sql/explain.sql -f sql/06_indexes.sql -f sql/explain.sql
psql -X -v ON_ERROR_STOP=1 -d smart_city_controle -f sql/05_queries.sql -f sql/tests.sql
```

### Résultats du chargement et des tests

- 4 arrondissements × 10 capteurs, 5 types, 3 statuts. Les 12 capteurs d’air ont chacun **672 observations PM2.5** espacées de 15 minutes (7 jours), soit **8 064 relevés PM2.5**. Les autres grandeurs comptent 2 880 relevés.
- **34 interventions** sur 6 mois civils. Au moment du contrôle, les 2 prédictives du mois courant représentent **400 TND estimés** ; la validation IA et le nombre d’intervenants ne modifient pas ce total.
- Pollution des dernières 24 h au contrôle : Médina **35,25**, Jawhara **26,25**, Riadh **20,25 µg/m³**. Nord n’a aucun relevé. Les quatre arrondissements ont chacun **8 capteurs actifs sur 10**. Premier score : Inès Saïdi (96) ; premier trajet : Port de Sousse → Riadh (5,6 kg de CO₂ économisés).
- `tests.sql` : **15 écritures invalides rejetées pour la contrainte attendue** ; remplacement du dernier intervenant accepté dans la même transaction. Les contrôles des séries, des six mois et des six vues passent. Les zones témoins vérifient aussi la borne de 24 h, la moyenne pondérée par relevé et le taux indéfini sans capteur. Les mutations des tests sont annulées.

### Plans avant et après indexation

Même chargement et mêmes requêtes `EXPLAIN (ANALYZE, BUFFERS)`, avant puis après `06_indexes.sql`. Statistiques et visibilité préparées par `VACUUM (ANALYZE)` avant le premier passage, sans modification des données entre phases. Pour reproduire les répétitions, passer six fois `-f sql/explain.sql` de chaque côté de `-f sql/06_indexes.sql` dans la troisième commande. Premier passage de chaque phase pour chauffer le cache, puis médiane de cinq `Execution Time` (hors planification). [Plans complets avant](performance/avant.txt) · [Plans complets après](performance/apres.txt) : cinquième passage mesuré de chaque phase, pas nécessairement le passage médian.

| Requête | Avant (ms) | Après (ms) | Lecture du résultat |
|---|---:|---:|---|
| Carte, moyenne par capteur | 1,836 | 2,162 | Le parcours de mesures passe de `Bitmap Heap Scan` à `Index Only Scan`, mais la médiane est plus lente. |
| Classement des zones | 2,243 | 1,141 | Le même index partiel sur l’instant couvre les 1 152 mesures retenues ; temps médian inférieur sur ce jeu. |
| Prédictif du mois | 0,061 | 0,051 | PostgreSQL conserve un `Seq Scan` sur les 34 interventions. Aucun gain attribuable au nouvel index de date. |

Ces temps sont locaux, sur données en cache ; ils ne prédisent pas les performances d’un parc plus grand.

## Questions ouvertes

- L'enseignant accepte-t-il les hypothèses, notamment l'économie estimée à la place de l'économie générée, le rattachement de la date d'installation au capteur et le choix du PM2.5 ?
- Confirmer que chaque intervention a exactement un validateur distinct des intervenants, mais qu'un technicien peut valider plusieurs interventions : `1:1` côté intervention, `0:n` côté technicien dans le document de passation.
- Q9 utilise PostgreSQL. Quels outils sont attendus pour le back-end et le tableau de bord ?
- Quelle est la date limite ?
- Confirmer les choix de Q9 pour l’interface : fenêtre `(maintenant − 24 h, maintenant]`, mois civil de Tunis, absence de point sans mesure et départage des ex æquo par identifiant.

## Note de séance — modèle à recopier

```text
Date :
Auteur ou autrice :
Terminé :
Blocages :
Décisions et validations :
Questions ouvertes :
Prochaine action et responsable :
```
