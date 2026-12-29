"""Le serveur app.py : ce que reçoit l'interface.

- États vides et base injoignable : SANS base (sources remplacées par des
  DataFrames vides, ou port sans serveur).
- Contenu, cache et fuseau : avec la base configurée (PG* ou frontend/.env),
  ignorés si elle est injoignable.

L'affichage (titres, filtre, messages, formats) est vérifié dans web/src/tests.
"""
from __future__ import annotations

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pandas as pd
import pytest
from fastapi.testclient import TestClient

import app as serveur
import db

TUNIS = ZoneInfo("Africa/Tunis")
VUES = {
    "carte": "v_carte_pollution", "zones": "v_zones_polluees", "dispo": "v_disponibilite",
    "predictif": "v_predictif_mois", "citoyens": "v_citoyens_engages", "trajets": "v_trajets_co2",
}
ANALYSES = {
    "profil": ["heure", "nb_releves", "pm25_moyen", "pm25_min", "pm25_p95", "pm25_max"],
    "muets": ["uuid_capteur", "arrondissement", "type", "dernier_releve", "silence"],
    "couts": ["mois", "nb_predictives", "cout_predictif_tnd", "economie_estimee_tnd",
              "solde_tnd", "cout_toutes_natures_tnd"],
}


@pytest.fixture
def client():
    serveur.cache.vider()  # le cache est partagé par tout le processus
    yield TestClient(serveur.app)
    serveur.cache.vider()


def lire(client, chemin="/api/tableau") -> dict:
    reponse = client.get(chemin)
    assert reponse.status_code == 200, reponse.text
    return reponse.json()


# --- Sans base -------------------------------------------------------------

def test_etats_vides(client, monkeypatch):
    class Connexion:
        def close(self):
            pass

    monkeypatch.setattr(db, "connecter", lambda: Connexion())
    colonnes = {cle: db.CONTRAT[vue] for cle, vue in VUES.items()} | ANALYSES
    for cle, fonction in serveur.SOURCES.items():
        monkeypatch.setattr(db, fonction, lambda conn, c=colonnes[cle]: pd.DataFrame(columns=c))
    monkeypatch.setattr(db, "pilotage_present", lambda conn: False)
    monkeypatch.setattr(db, "vie_presente", lambda conn: False)
    monkeypatch.setattr(db, "etat_direct", lambda conn: None)
    monkeypatch.setattr(db, "predictif_mois", lambda conn: pd.DataFrame(
        {"nb_interventions": [0], "economie_tnd": [0.0]}))
    d = lire(client)
    # (0, 0) est un vrai résultat ; un taux sans capteur est null, jamais 0.
    assert d["sources"]["predictif"]["lignes"] == [{"nb_interventions": 0, "economie_tnd": 0.0}]
    assert d["taux_global"] is None
    assert d["direct"] is None
    assert d["pilotage"] is None  # extension absente : ni erreur, ni bloc vide
    assert all(s["lignes"] == [] for cle, s in d["sources"].items() if cle != "predictif")
    assert d["messages"] == {"sans_pm25": db.MESSAGE_SANS_PM25,
                             "sans_pm25_7j": db.MESSAGE_SANS_PM25_7J}


def test_base_injoignable_message_clair(client, monkeypatch):
    monkeypatch.setenv("PGHOST", "localhost")
    monkeypatch.setenv("PGPORT", "1")  # aucun serveur n'écoute ici
    reponse = client.get("/api/tableau")
    assert reponse.status_code == 503
    message = reponse.json()["erreur"]
    assert "injoignable sur localhost:1" in message and "PGPORT" in message
    assert "Traceback" not in message


@pytest.mark.parametrize("valeur, attendu", [
    (None, None), (float("nan"), None), (pd.NaT, None), (0.0, 0.0),
    (pd.Timedelta(days=2, minutes=5), 48 * 60 + 5),
    (pd.Timestamp("2026-12-19T10:00:00Z"), "2026-12-19T10:00:00+00:00"),
], ids=["null", "nan", "nat", "zero", "duree", "instant"])
def test_en_json(valeur, attendu):
    assert serveur.en_json(valeur) == attendu


def test_interface_compilee_servie(client):
    page = client.get("/")
    assert page.status_code == 200 and 'id="racine"' in page.text
    script = page.text.split('src="')[1].split('"')[0]
    assert client.get(script).headers["content-type"].startswith("text/javascript")
    assert set(client.get("/carte/sousse.json").json()) == {"source", "origine", "couches"}


def test_fichiers_sql_du_depot(client):
    textes = lire(client, "/api/sql")
    attendus = [n for n in (*serveur.FICHIERS_SQL, *serveur.FICHIERS_EXTENSION)
                if (serveur.DOSSIER_SQL / f"{n}.sql").exists()]
    assert list(textes) == attendus and set(serveur.FICHIERS_SQL) <= set(attendus)
    assert "CREATE TABLE capteur" in textes["01_schema"]
    assert "attendre_rejet" in textes["tests"]


# --- Avec la base ----------------------------------------------------------

@pytest.fixture(scope="module")
def base():
    try:
        db.connecter().close()
    except db.BaseInjoignable as exc:
        pytest.skip(str(exc))


def test_toutes_les_sources(base, client):
    d = lire(client)
    assert list(d["sources"]) == list(serveur.SOURCES)
    assert all(s["lignes"] for s in d["sources"].values())
    for cle, vue in VUES.items():
        source = d["sources"][cle]
        assert list(source["lignes"][0]) == db.CONTRAT[vue]
        assert f"FROM {vue}" in source["sql"]  # la requête affichée est celle de db.py
    for (cle, colonnes), requete in zip(ANALYSES.items(), db.requetes_analyses(), strict=True):
        assert list(d["sources"][cle]["lignes"][0]) == colonnes
        assert d["sources"][cle]["sql"] == requete
    assert d["taux_global"] == db.taux_global(pd.DataFrame(d["sources"]["dispo"]["lignes"]))


def test_sousse_nord_sans_mesure_est_absent(base, client):
    """Équipé mais sans relevé : aucune ligne, plutôt qu'une moyenne à 0."""
    s = lire(client)["sources"]
    assert "Sousse Nord" in {a["arrondissement"] for a in s["dispo"]["lignes"]}
    assert "Sousse Nord" in {c["arrondissement"] for c in s["muets"]["lignes"]}
    assert "Sousse Nord" not in {m["arrondissement"] for m in s["carte"]["lignes"] + s["zones"]["lignes"]}


def test_actualiser_vide_le_cache(base, client, monkeypatch):
    appels = []
    lecture = db.carte_pollution
    monkeypatch.setattr(db, "carte_pollution", lambda conn: appels.append(1) or lecture(conn))
    lire(client)
    lire(client)  # servi par le cache
    assert len(appels) == 1
    lire(client, "/api/tableau?actualiser=true")
    assert len(appels) == 2


def test_heure_africa_tunis(base, client):
    d = lire(client)
    assert d["fuseau"] == "Africa/Tunis"
    charge_le = datetime.fromisoformat(d["charge_le"])
    assert charge_le.utcoffset() == timedelta(hours=1)  # Tunis est à UTC+1 toute l'année
    assert abs(datetime.now(TUNIS) - charge_le) < timedelta(minutes=2)


def test_extension_pilotage(base, client):
    """Présente, ses cinq sources sont lues ; absente, le reste du tableau ne change pas."""
    d = lire(client)
    if d["pilotage"] is None:
        pytest.skip("extension sql/09 et 10 non chargée dans cette base")
    p = {cle: s["lignes"] for cle, s in d["pilotage"].items()}
    assert list(p) == list(serveur.PILOTAGE)
    plaques = [v["plaque"] for v in p["vehicules"]]
    assert plaques and len(plaques) == len(set(plaques))  # une position par véhicule
    assert len(p["priorite"]) == sum(a["total"] for a in d["sources"]["dispo"]["lignes"])
    scores = [c["score"] for c in p["priorite"]]
    assert scores == sorted(scores, reverse=True) and all(0 <= s <= 100 for s in scores)
    # Le score affiché est exactement la somme des quatre segments de sa barre.
    assert all(c["score"] == sum(c[f"points_{n}"] for n in ("etat", "visite", "pannes", "ecarts")) for c in p["priorite"])
    # Une zone est mesurée ou estimée, jamais les deux.
    mesurees = {z["arrondissement"] for z in d["sources"]["zones"]["lignes"]}
    assert not mesurees & {z["arrondissement"] for z in p["estimation"]}
    assert {v["arrondissement"] for v in p["validation"]} == mesurees
    # La vue compare la moyenne exacte, puis l'arrondit : 25,04 devient 25,0.
    assert all(e["pm25_moyen"] >= db.SEUIL_EPISODE for e in p["episodes"])


def test_page_des_habitants(base, client):
    """Ni nom de citoyen, ni SQL ; les questions du quotidien si sql/11 est chargé."""
    d = lire(client, "/api/citoyen")
    noms = [c["nom"] for c in lire(client)["sources"]["citoyens"]["lignes"]]
    texte = client.get("/api/citoyen").text
    assert noms and not any(n in texte for n in noms)
    assert "SELECT" not in texte and "vie" not in lire(client)
    if d["vie"] is None:
        pytest.skip("extension sql/11 non chargée dans cette base")
    v = {cle: s["lignes"] for cle, s in d["vie"].items()}
    assert list(v) == list(serveur.VIE)
    noms = {q["secteur"] for q in v["secteurs"]}
    assert {"Sahloul", "Khezama", "El Kantaoui", "Chott Meriem"} <= noms == {q["secteur"] for q in v["air"]}
    assert {q["arrondissement"] for q in v["secteurs"]} == {a["arrondissement"] for a in d["sources"]["dispo"]["lignes"]}
    assert all(c["temperature"] <= c["maximum_24h"] for c in v["chaleur"])
    assert {p["code_grandeur"] for p in v["passages"]} == {"DEBIT", "PIETONS"}
    assert all(0 <= p["remplissage_pct"] <= 100 for p in v["dechets"])
    assert all(set(c) == {"intitule", "date_consultation", "participants"} for c in v["consultations"])


# --- Mode direct ------------------------------------------------------------------

def test_cache_perime_relit_sans_harceler_la_base(monkeypatch):
    lectures, horloge = [], [100.0]
    monkeypatch.setattr(serveur, "lire_tout", lambda: lectures.append(1) or {"n": len(lectures)})
    monkeypatch.setattr(serveur.time, "monotonic", lambda: horloge[0])
    cache = serveur.Cache()
    assert cache.lire()["n"] == 1
    cache.perimer()
    horloge[0] += 1
    assert cache.lire()["n"] == 1  # lecture toute fraîche : on la garde
    horloge[0] += serveur.AGE_MIN_DIRECT_S
    assert cache.lire()["n"] == 2
    horloge[0] += 10
    assert cache.lire()["n"] == 2  # rien de nouveau : le cache de 60 s vaut toujours
