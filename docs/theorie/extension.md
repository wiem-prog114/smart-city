# Extension du modèle (18 relations)

Le modèle de base ([Q1–Q2](q1_q2.md), [Q3–Q8](q3_q8.md)) répond au sujet avec 15 relations. En cherchant à le mettre en défaut, on a trouvé deux faits réels qu'il ne savait pas représenter. L'extension les ajoute sans modifier les relations existantes ni les six vues du contrat.

![Extension du diagramme E/A : période de statut et types de capteur compatibles](ea_extension.svg)

## Ce qui manquait

**1. Une mesure absurde était acceptée.** Rien n'empêchait un compteur de trafic d'enregistrer du PM2.5. Une seule ligne à 500 µg/m³ plaçait Sousse Nord, qui n'a aucune sonde d'air, en tête des zones polluées. L'ETL refusait ce cas, mais une règle métier doit valoir pour toute écriture : sa place est dans la base.

**2. Le passé des statuts était perdu.** `capteur.statut` ne connaît que l'instant présent. La disponibilité d'un parc se juge sur une durée : 50 % à cet instant et 50 % depuis un mois ne décrivent pas la même ville.

## Q1–Q2 : ajouts conceptuels

| Élément | Cardinalités | Justification |
|---|---|---|
| Attribut multivalué *types de capteur compatibles* de **Grandeur** | `1:n` | Une grandeur que rien ne mesure n'a pas d'intérêt ; un futur capteur multifonction pourrait en partager une. On ne crée pas d'entité « Type de capteur » : elle n'aurait aucun attribut propre. |
| **Passe par** (Capteur – Période de statut) | Capteur `1:n`, Période `1:1` | Un capteur a un statut dès son installation, puis en change. Une période décrit un seul capteur. |
| **Période de statut**, TE faible | identifiant : capteur + période | Deux capteurs peuvent changer de statut au même instant : la période seule ne suffit pas. |

Contrainte supplémentaire : les périodes d'un même capteur ne se chevauchent pas, et la dernière reste ouverte. Le minimum `1` de *types compatibles* n'est pas imposé par la base : une grandeur sans type compatible ne peut simplement recevoir aucune mesure.

## Q3 et Q6 : relations et clés

| Relation | Attributs (identifiant souligné) | Clé étrangère |
|---|---|---|
| `compatibilite` | <ins>#code_grandeur, type_capteur</ins> | `#code_grandeur` → `grandeur` |
| `historique_statut` | <ins>#uuid_capteur, periode</ins>, statut | `#uuid_capteur` → `capteur` |

La clé de `historique_statut` est **temporelle** : `PRIMARY KEY (uuid_capteur, periode WITHOUT OVERLAPS)`, une nouveauté de PostgreSQL 18. Une clé ordinaire refuserait deux périodes identiques ; celle-ci refuse deux périodes qui se recouvrent.

## Q4 : redondances, les deux choix assumés

- **Le statut courant figure deux fois**, dans `capteur` et dans la période ouverte. On le garde : il est demandé par le sujet et lu par `v_disponibilite`. Un déclencheur écrit l'historique à chaque changement, et un test vérifie l'accord des deux. C'est une redondance **entre** relations ; la forme normale, qui s'apprécie dans chaque relation, n'est pas touchée.
- **Le type du capteur n'est pas recopié dans `mesure`.** Avec cette copie, une clé étrangère composée aurait remplacé le déclencheur. Mais la DF `uuid_capteur → type` aurait porté sur une partie de la clé, et `mesure` serait tombée en 1FN. On préfère un déclencheur à une dénormalisation.

## Q5, Q7 et Q8 : preuve par le calcul

`compatibilite` n'a aucune DF non triviale. `historique_statut` a une seule DF minimale, `(uuid_capteur, periode) → statut`. Les deux relations sont en FNBC.

Le script [verifier_normalisation.py](verifier_normalisation.py) ne suppose rien de ces conclusions : il part des DF déclarées et **calcule** clés candidates, minimalité et forme normale des 18 relations.

```sh
python docs/theorie/verifier_normalisation.py                        # théorie seule
python docs/theorie/verifier_normalisation.py --base smart_city_demo # + comparaison avec la base réelle
```

Il décompose aussi trois tables mal conçues, pour montrer ce que la normalisation évite :

| Table à ne pas faire | Forme | Relations FNBC obtenues |
|---|---|---|
| Mesure avec unité et type recopiés | 1FN | 3 |
| Fiche d'intervention à plat, avec noms de l'arrondissement et du validateur | 2FN | 4 |
| Citoyen, si `code_postal → ville` était imposé | 2FN | 2 |

Dans les trois cas, l'algorithme de poursuite prouve une jointure sans perte et toutes les DF sont conservées.

**Limite à connaître.** Des données peuvent réfuter une DF, jamais la prouver. Notre jeu ne contient aucun contre-exemple à `code_postal → ville` : tous les citoyens déclarent « Sousse ». Le rejet de cette DF en Q4 est donc une décision de modélisation, pas une observation. Si l'enseignant la considère comme acquise, la décomposition est prête.

## Q9 : règles ajoutées

Dans [`sql/09_regles_avancees.sql`](../../sql/09_regles_avancees.sql), chacune vérifiée par [`sql/tests_extension.sql`](../../sql/tests_extension.sql). Le jeu de données étant daté par rapport au chargement, tous les tests ont été rejoués à huit dates, dont le 1er janvier, le 1er mars et minuit passé à Tunis.

| Règle | Mécanisme |
|---|---|
| La grandeur est compatible avec le type du capteur | déclencheur par instruction, avec table de transition : une jointure par lot |
| Le type d'un capteur qui a des mesures est figé | déclencheur |
| Un remplissage ne dépasse pas 100 % | `CHECK` |
| Une intervention suit l'installation du capteur | déclencheur |
| Une mesure suit l'installation du capteur | déclencheur par instruction |
| Une compatibilité utilisée par des mesures ne peut être retirée | déclencheur |
| Un intervenant n'est pas sur deux opérations à la fois | déclencheur différé, avec verrou sur le technicien |
| Un véhicule ne fait pas deux trajets à la fois | contrainte `EXCLUDE` sur un intervalle |
| Un capteur n'a qu'un statut à la fois | `WITHOUT OVERLAPS` |

L'ETL applique les mêmes règles ligne par ligne : une ligne fautive part dans les rejets, le reste du fichier est chargé.

**Non couvert :** changer la date d'installation d'un capteur ne revérifie pas ses mesures ; `courriel` et `telephone` ne sont pas contrôlés ; le nom d'un arrondissement n'est pas unique, alors que les vues n'affichent que lui.

## Analyses originales

Dans [`sql/10_analyses_avancees.sql`](../../sql/10_analyses_avancees.sql), schéma `pilotage` :

| Question | Objet | Technique |
|---|---|---|
| Combien de temps durent les épisodes de pollution ? | `episodes_pollution(seuil, jours)` | lacunes et îlots |
| L'air est-il pollué, ou la sonde est-elle en cause ? | `v_diagnostic_sondes` | médiane et MAD, face aux sondes voisines |
| Quel capteur visiter d'abord, et pourquoi ? | `v_priorite_maintenance` | score sur 100, avec ses motifs |
| Quel air là où il n'y a pas de sonde ? | `estimer_pm25`, `v_zones_sans_sonde` | pondération par l'inverse de la distance |
| Peut-on croire cette estimation ? | `v_validation_estimation` | validation croisée |
| Quelle disponibilité sur 30 jours ? | `v_disponibilite_30j` | intersection d'intervalles |
| Quels trajets font l'essentiel du gain de CO₂ ? | `v_pareto_co2`, `v_bilan_co2` | fenêtre cumulée, `ROLLUP` |
| Qui a suivi toutes les consultations du premier du classement ? | `v_citoyens_assidus` | division relationnelle |
| Où sont les véhicules maintenant ? | `v_positions_actuelles` | `DISTINCT ON` |

**Ce que ces analyses ne prouvent pas.** L'estimation est fragile : en cachant tour à tour chaque zone mesurée, l'erreur va de 2,4 à 9,1 µg/m³ (chargement du 29/12/2026). Trois zones ne suffisent pas, et c'est un argument pour équiper Sousse Nord. Enfin, le bruit et les pics des données sont simulés ; le diagnostic des sondes montre la méthode, pas de vraies pannes.

### D'où vient le score de maintenance

Il reprend les trois questions de l'[AMDEC](https://www.ibm.com/fr-fr/think/topics/fmea) : gravité (l'état du capteur, 40 points), occurrence (les pannes récentes, 20), détection (les relevés isolés, 15). On ajoute l'ancienneté de la dernière visite (25). L'AMDEC multiplie ses notes ; nous les additionnons, pour qu'un capteur muet mais sans panne passée ne tombe pas à zéro.

Aucune norme ne fixe ces poids : ils restent notre hypothèse. On a donc mesuré leur influence en multipliant chacun par 0,5, 1 ou 1,5, soit 81 combinaisons (données du 29/12/2026). Quatre des cinq premiers capteurs restent toujours dans les dix premiers, et le cinquième dans 78 cas sur 81. Le capteur classé premier reste entre la 1re et la 4e place. Plus bas, l'ordre dépend des poids : le score propose, un technicien décide.

## Performance sur 5,26 millions de relevés

Les mesures de Q9 portaient sur 10 896 relevés et moins de 2 ms : elles ne disaient rien d'une vraie ville. [`sql/bench_volume.sql`](../../sql/bench_volume.sql) simule 150 sondes pendant un an. Médianes de 7 passages, cache chaud, PostgreSQL 18.7 sous Linux ([plans et mesures](../performance/volume.txt)) :

| Question | Accès | Médiane | Taille |
|---|---|---:|---:|
| 24 h par zone | lecture complète | 292,0 ms | table de 342 Mo |
| | index BRIN | 3,8 ms | 32 ko |
| | clé primaire | 3,4 ms | 249 Mo |
| | index partiel couvrant (`06_indexes.sql`) | 2,1 ms | 249 Mo |
| Moyenne mensuelle sur un an | relevés bruts | 1 299,9 ms | |
| | agrégat horaire matérialisé | 321,5 ms | 86 Mo |

**Lecture.** L'index couvrant est le plus rapide et lit 92 blocs contre 903 par la clé primaire. Mais il pèse autant qu'elle. La clé primaire s'en sort bien alors qu'elle commence par le capteur, car PostgreSQL 18 sait la parcourir par sauts (*skip scan*, 151 recherches). Un BRIN, presque aussi rapide, est 8 000 fois plus petit : ce serait notre choix si l'espace ou le débit d'écriture devenait critique. Il suppose que les relevés arrivent dans l'ordre du temps.

L'agrégat garde la somme et l'effectif, pas la moyenne : une moyenne de moyennes serait fausse quand les heures n'ont pas le même nombre de relevés. L'écart avec le calcul brut est nul.

## Questions des habitants (`sql/11_vie_quotidienne.sql`)

La page d'accueil répond à des questions simples : où l'air est-il pollué, où fait-il chaud, où y a-t-il du monde ? Il manquait la température et les passants.

**La température et les passants n'ajoutent aucune table.** `TEMP` et `PIETONS` sont deux lignes de `grandeur`, et deux lignes de `compatibilite` les rattachent aux sondes d'air et aux compteurs de trafic. C'est l'intérêt d'avoir séparé `grandeur` de `mesure` : une colonne par grandeur aurait demandé de modifier la table et tous ses utilisateurs. Les dépendances fonctionnelles ne changent pas, donc les formes normales non plus.

**Une table est ajoutée : `secteur`**, les 24 vrais quartiers du Grand Sousse.

| Relation | Attributs (identifiant souligné) | Clé étrangère |
|---|---|---|
| `secteur` | <ins>code_secteur</ins>, nom, #code_arrondissement, latitude, longitude | `#code_arrondissement` → `arrondissement` |

`code_secteur` et `nom` sont deux clés candidates, et toute DF part de l'une d'elles : la relation est en FNBC. Le quartier d'un capteur n'est **pas** stocké dans `capteur` : `vie.v_capteurs` le déduit, c'est le plus proche dans l'arrondissement déclaré. Le stocker aurait ajouté `uuid_capteur → code_secteur → code_arrondissement`, une dépendance transitive qui aurait fait perdre la 3FN à `capteur`.

Le schéma `vie` contient onze vues, lisibles par `smartcity_lecture`. Une zone sans relevé récent n'y a pas de ligne : ainsi l'absence de mesure ne devient jamais un zéro. `v_consultations` ne donne que des nombres de participants.

Limites : les valeurs sont inventées ([hypothèses](../hypotheses.md#page-des-habitants)), et Khezama n'a de mesure d'air et de température qu'après l'installation de deux sondes par l'ETL. Le pollen, la fumée de cigarette et le bruit ne sont pas mesurés ; ils demanderaient de vrais capteurs, pas seulement des lignes de plus.
