# Mode direct (flux simulé)

Le tableau de bord avec des données qui arrivent vraiment, en temps réel. Une commande pour lancer, `Ctrl+C` pour arrêter :

```powershell
powershell -ExecutionPolicy Bypass -File .\direct.ps1      # options : -Port 5433, -PortWeb 8501, -Telephone
```

Mêmes prérequis que [`lancer.ps1`](../README.md#démarrage-rapide) : PostgreSQL démarré, `pgpass.conf` avec `postgres` et `smartcity_lecture`, le venv `frontend\.venv`. Sans PowerShell : `python simulateur/direct.py --port-pg 5433`.

**`smart_city_demo` n'est jamais ouverte.** Le programme construit une base à part, `smart_city_direct`, à partir des mêmes fichiers `sql/`, et la supprime à l'arrêt. Si la fenêtre est fermée brutalement, la base reste jusqu'au lancement suivant, qui la remplace. Pour revenir aux données de référence : arrêter, puis `lancer.ps1` ou `python frontend/app.py`.

## Ce qui est simulé, ce qui ne l'est pas

```text
capteurs simulés ── CSV ── ETL (etl/smartcity_etl) ──┐
                                                     ├─ PostgreSQL ── NOTIFY ── app.py ── SSE ── page
véhicules, équipes simulés ── transactions SQL ──────┘
```

Simulé : les valeurs des capteurs, les déplacements, les pannes, les réparations. La page l'annonce dans l'en-tête, dans le bloc « De la rue à l'écran » et en pied de page.

Réel : le temps (rien n'est accéléré), l'ETL et ses refus, les contraintes et déclencheurs de la base, les notifications, les vues, le délai affiché.

| Élément | Comportement |
|---|---|
| Capteurs | Un relevé par minute, départs décalés. Le PM2.5 suit le profil de `demo.pm25` (`sql/03_data.sql`), avec inertie et bruit : les courbes prolongent les données de démonstration sans saut. Les capteurs muets de la démo restent muets. |
| Valeurs du moment | Toutes les 3 s, chaque capteur montre sa valeur du moment, qui frémit autour de son dernier relevé. Elle passe par `NOTIFY` sans être enregistrée : la base garde un relevé par minute, et les moyennes de 24 h ne sont pas déséquilibrées. |
| Relevés faux | Toutes les 45 à 90 s, une valeur négative ou une grandeur qui ne correspond pas au capteur. L'ETL la refuse et dit pourquoi. |
| Énergie, déchets, éclairage | La consommation suit l’heure, avec une pointe le soir ; un bac se remplit d’un point par heure puis il est vidé. |
| Véhicules | Une position toutes les 2 s, sur les vraies rues de Sousse et dans le bon sens. Accélération, virages, feux et arrêts ; 40 km/h au plus pour un véhicule autonome. |
| Trajets | Écrits à l'arrivée, avec leur durée réelle et le CO₂ évité selon les gains par km du projet. |
| Sousse Nord | Deux sondes installées après 75 s : l'estimation laisse place à une mesure. |
| Pannes | La première vers 3 min, puis toutes les 7 à 11 min : hors service, réparation de 3 à 5 min par un technicien, validée par un autre, retour en service. |
| Maintenance prédictive | Une proposition avec une économie **estimée**, puis la décision d'un technicien. |

## Limites

- Les vues du contrat font la moyenne des **relevés** des 24 h. Un capteur qui émet chaque minute pèse donc plus sur la période récente que les données de démonstration, au pas de 15 min.
- La base grossit d'environ 9 000 lignes par heure, surtout des positions. Elle est reconstruite à chaque lancement.
- Sans l'extension (`sql/09` à `11`, PostgreSQL 18), le reste fonctionne mais les véhicules ne sont pas sur la carte.

## Fichiers et tests

- `direct.py` : construit la base, lance le simulateur et le tableau de bord, arrête tout.
- `simulation.py` : capteurs, véhicules, événements.
- `direct.sql` : le schéma `direct`, chargé dans `smart_city_direct` seulement. Ses déclencheurs `AFTER … FOR EACH STATEMENT` envoient chaque écriture par `NOTIFY`, délivré au `COMMIT` : la page ne montre jamais une ligne annulée.
- `itineraires.json` : les lignes des véhicules, construites par `outils/itineraires.py`, puis `outils/positions.py`, qui calcule aussi la dernière heure de positions de `sql/03_data.sql`. Source : [Overture Maps](https://overturemaps.org), © les contributeurs d'OpenStreetMap, licence ODbL.

```powershell
cd simulateur
python -m pytest      # avec PostgreSQL : base jetable smart_city_direct_test
```
