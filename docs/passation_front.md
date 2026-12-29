# Passation du front-end — Amal

Projet Smart City Analytics Platform (Neo-Sousse 2030), module IA2, ENISo.
De Wiem à Amal, le 19/12/2026, à partir du tag `v1.0-base`.

> **Document d'archive.** Ce travail est terminé : depuis le 29/12/2026, une interface React servie par FastAPI remplace Streamlit. Les passages sur Streamlit, les onglets, les textes testés et la branche `design` décrivent l'ancienne version. Pour installer, lancer ou modifier le tableau de bord actuel, suivre [frontend/README.md](../frontend/README.md). Les règles d'affichage des données (section 3, point 5) restent valables.

## En bref

La base de données (Q9), l'ETL (Q11) et un tableau de bord Streamlit **fonctionnel mais simple** (Q10) sont livrés et testés. Ton travail consiste à refaire le **design** du tableau de bord dans `frontend/`. Les données, les vues et l'ETL ne changent pas.

## 1. Lancer le projet chez toi

### Prérequis (une seule fois)

1. **PostgreSQL 18** démarré sur le port **5433**. Voir le README racine, section « Serveur de test ».
2. **Le venv du front**, depuis la racine du dépôt :
   ```powershell
   python -m venv frontend\.venv
   .\frontend\.venv\Scripts\Activate.ps1
   pip install -r frontend\requirements.txt
   ```
3. **Le rôle en lecture seule et son mot de passe**, que tu choisis toi-même :
   ```powershell
   psql -X -h localhost -p 5433 -U postgres -d postgres -c "CREATE ROLE smartcity_lecture LOGIN"
   psql -X -h localhost -p 5433 -U postgres -d postgres -c "\password smartcity_lecture"
   ```
4. **Le fichier `%APPDATA%\postgresql\pgpass.conf`**, avec deux lignes et tes propres mots de passe :
   ```text
   localhost:5433:*:postgres:MOT_DE_PASSE_POSTGRES
   localhost:5433:*:smartcity_lecture:MOT_DE_PASSE_LECTURE
   ```
   Le fichier doit s'appeler exactement `pgpass.conf` (attention au Bloc-notes, qui ajoute parfois `.txt`). Il doit aussi être enregistré sans BOM. Le plus sûr est de l'écrire en PowerShell :
   ```powershell
   $f = "$env:APPDATA\postgresql\pgpass.conf"
   New-Item -ItemType Directory (Split-Path $f) -Force | Out-Null
   $p1 = Read-Host "Mot de passe de postgres"; $p2 = Read-Host "Mot de passe de smartcity_lecture"
   [IO.File]::WriteAllText($f, "localhost:5433:*:postgres:$p1`nlocalhost:5433:*:smartcity_lecture:$p2`n", [Text.Encoding]::ASCII)
   Remove-Variable p1, p2
   psql -X -w -h localhost -p 5433 -U postgres -d postgres -c "SELECT 1"   # doit afficher 1
   ```
   **Aucun mot de passe ne doit jamais entrer dans le dépôt.**

### Lancement (à chaque séance)

Depuis la racine du dépôt :
```powershell
chcp 65001                                            # accents corrects dans la console
powershell -ExecutionPolicy Bypass -File .\lancer.ps1
```
Le script :
1. reconstruit la base `smart_city_demo` avec des données fraîches ;
2. lance tous les tests (SQL, ETL, front) ;
3. charge par l'ETL des relevés récents de Sousse Nord ;
4. ouvre le tableau de bord sur <http://localhost:8501>.

Ctrl+C arrête l'application.

Pendant que tu travailles sur le design, tu peux relancer **seulement l'application** sans reconstruire la base :
```powershell
streamlit run frontend/app.py --server.address localhost
```
Streamlit recharge la page à chaque enregistrement de `app.py`. La base `smart_city_demo` reste valable environ 24 h. Au-delà, relance `lancer.ps1`.

## 2. Ce que fait l'application aujourd'hui

| Bloc | Source | Question de l'énoncé |
|---|---|---|
| 4 indicateurs (bandeau) | `v_predictif_mois`, `v_disponibilite`, `v_zones_polluees` | Interventions prédictives du mois, économie estimée, disponibilité, zone la plus polluée |
| Carte thermique PM2.5 | `v_carte_pollution` | Zones les plus polluées sur 24 h |
| Barres des zones polluées, avec le repère OMS de 15 µg/m³ | `v_zones_polluees` | Zones les plus polluées sur 24 h |
| Disponibilité par arrondissement | `v_disponibilite` | Taux de disponibilité des capteurs |
| Top 10 des citoyens | `v_citoyens_engages` | Citoyens les plus engagés |
| Top 10 des trajets CO₂ | `v_trajets_co2` | Trajets qui réduisent le plus le CO₂ |
| Onglet « Analyses » | les 3 requêtes de `sql/07_analyses.sql` | Analyses complémentaires (profil horaire, capteurs muets, coût contre économie) |

Interactivité :
- filtre par arrondissement (carte, disponibilité, capteurs muets) ;
- bouton **Actualiser** ;
- heure du dernier chargement en Africa/Tunis ;
- cache de 60 s.

Fichiers :
- `frontend/app.py` : l'interface. **C'est ton fichier principal.**
- `frontend/db.py` : la connexion, une fonction par source de données, les formats d'affichage et les messages d'état vide.
- `frontend/tests/` : 39 tests pytest.
- Le détail complet est dans `frontend/README.md`.

## 3. Règles

1. **Travaille sur une branche `design`.** Ne pousse jamais directement sur `main`, et ne fais jamais de `push --force`.
2. **Ne modifie que `frontend/`.** `sql/`, `etl/`, `docs/` et `lancer.ps1` sont à Wiem : demande-lui si tu as besoin d'un changement.
3. **Le contrat des vues est figé** (`docs/contrat_vues.md`) : six vues, des colonnes fixes. Si tu as besoin d'une donnée qui n'y est pas, demande à Wiem. N'écris pas de nouvelle requête SQL dans le front.
4. **Les données passent toujours par `db.py`.** Le front se connecte avec `smartcity_lecture`, qui ne peut que lire. Ne le remplace pas par `postgres`.
5. **N'invente aucune donnée.** Les règles d'affichage suivantes viennent des décisions du projet et doivent rester vraies dans ton design :
   - un capteur ou une zone sans mesure récente **n'apparaît pas** : pas de point à 0 ;
   - un taux de disponibilité sans capteur s'affiche **« — »**, jamais 0 % ;
   - l'économie en TND est une **estimation** et doit être présentée comme telle ;
   - les unités restent visibles : µg/m³, TND, kg CO₂, %, heure de Tunis ;
   - les valeurs sont arrondies **à l'affichage**, pas dans les données ;
   - chaque bloc vide affiche un message clair, pas un graphique vide.
6. **Ne commite jamais** `.env`, `.venv`, `pgpass.conf`, de capture contenant un mot de passe, ni les fichiers générés par l'ETL (`etl/entree`, `etl/rapports`, `etl/journaux`).

## 4. Tests : à lire avant de renommer quoi que ce soit

Les tests de `frontend/tests/test_app.py` vérifient le comportement **et certains textes** de l'interface :
- les libellés des 4 indicateurs : « Interventions prédictives du mois », « Économie ESTIMÉE du mois », « Disponibilité globale », « Zone la plus polluée (24 h) » ;
- les onglets « Tableau de bord » et « Analyses » ;
- le début des titres de section (« Pollution PM2.5 », « Zones les plus polluées », « Disponibilité par arrondissement », « Top 10 citoyens », « Top 10 trajets », « Profil horaire », « Capteurs actifs sans relevé », « Coût contre économie ») ;
- le bouton « Actualiser », la légende « … capteur(s) avec mesure récente… » et « dernier chargement : … (Africa/Tunis) » ;
- le sélecteur d'arrondissement : le premier `selectbox` de la page.

Si tu changes un de ces éléments, **mets le test à jour dans le même commit**. Ne supprime pas un test pour le faire passer. En cas de doute, demande à Wiem.

**Comment lancer les tests.** Le plus simple est d'utiliser le script :
```powershell
powershell -ExecutionPolicy Bypass -File .\lancer.ps1 -SansApp
```
Le script lance les tests **avant** l'ETL. C'est important : un test vérifie que Sousse Nord n'a aucune mesure, ce qui n'est plus vrai une fois l'ETL de démo passé. Si tu lances `python -m pytest` dans `frontend/` sur une base où l'ETL est déjà passé, ce test échouera, sans que ce soit un bug.

Les 39 tests doivent passer avant chaque push.

## 5. Pistes de design

- **La carte :** le zoom initial est trop large (on voit jusqu'à la sebkha). Centre-la et zoome sur Sousse. Vérifie aussi en zoomant qu'aucun capteur n'apparaît dans la mer.
- **La mise en page :** c'est la mise en page Streamlit par défaut. Hiérarchie visuelle, couleurs, mise en valeur des indicateurs, lisibilité des tableaux : tout est à toi.
- **Le thème :** un fichier `frontend/.streamlit/config.toml` permet de fixer couleurs et police sans toucher au code.
- **Les graphiques :** les barres des zones et le profil horaire peuvent être enrichis (couleur par seuil OMS, par exemple), tant que les données restent celles des vues.
- **Les captures du rapport** seront prises sur ta version finale. Prévois un état « propre » de chaque écran.

## 6. Workflow Git

```powershell
git clone https://github.com/wiem-prog114/smart-city.git
cd smart-city
git switch -c design
# ... travail ...
git add frontend
git commit -m "Design : <ce qui change>"
git push -u origin design
```
Pour récupérer les mises à jour de Wiem :
```powershell
git fetch
git rebase origin/main
```
Quand une étape est prête, ouvre une **Pull Request** de `design` vers `main` sur GitHub. Wiem la relit et la fusionne.

## 7. Problèmes connus

| Symptôme | Cause | Solution |
|---|---|---|
| `fe_sendauth: no password supplied` | `pgpass.conf` absent, vide, mal nommé ou avec BOM | Réécrire le fichier comme en section 1 |
| Carte vide, « Aucune mesure PM2.5 dans les dernières 24 h » | Données de démo de plus de 24 h | Relancer `lancer.ps1` |
| L'app s'ouvre sur le port 8502 ou 8503 | Un ancien Streamlit tourne encore | Voir ci-dessous |
| `-- More --` dans la console | Pager de `psql` | Appuyer sur Espace |
| Accents illisibles dans la console (`Ã©`) | Page de code de la console | `chcp 65001` avant le script |
| `pg_isready` bloqué | Windows Application Control | Normal : le script utilise `psql` à la place |

Pour arrêter un ancien Streamlit :
```powershell
Get-NetTCPConnection -LocalPort 8501,8502,8503 -State Listen -ErrorAction SilentlyContinue |
  ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }
```

## 8. À lire si besoin

- `README.md` (racine) : démarrage rapide, état du projet, ETL.
- `frontend/README.md` : détail du front, des tests et du rôle en lecture seule.
- `docs/contrat_vues.md` : les six vues et leurs règles.
- `docs/hypotheses.md` : les décisions de fond (fenêtre de 24 h, mois de Tunis, économie estimée…).
- `docs/handoff.md` : historique et résultats des tests.

Pour toute question sur les données, la base ou l'ETL : Wiem.
