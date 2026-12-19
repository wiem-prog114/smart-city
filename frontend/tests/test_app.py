"""Le script app.py exécuté par le moteur de Streamlit (streamlit.testing).

- États vides et base injoignable : SANS base (sources remplacées par des
  DataFrames vides, ou port sans serveur).
- Blocs, filtre, « Actualiser » et fuseau : avec la base configurée (PG* ou
  frontend/.env), ignorés si elle est injoignable.
"""
from __future__ import annotations

from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd
import pytest
import streamlit as st
from streamlit.testing.v1 import AppTest

import db

TUNIS = ZoneInfo("Africa/Tunis")
APP = str(Path(__file__).resolve().parents[1] / "app.py")
SOURCES = {
    "carte_pollution": "v_carte_pollution", "zones_polluees": "v_zones_polluees",
    "disponibilite": "v_disponibilite", "predictif_mois": "v_predictif_mois",
    "citoyens_engages": "v_citoyens_engages", "trajets_co2": "v_trajets_co2",
}
ANALYSES = {
    "profil_horaire": ["heure", "nb_releves", "pm25_moyen", "pm25_min", "pm25_p95", "pm25_max"],
    "capteurs_muets": ["uuid_capteur", "arrondissement", "type", "dernier_releve", "silence"],
    "cout_economie_mois": ["mois", "nb_predictives", "cout_predictif_tnd", "economie_estimee_tnd",
                           "solde_tnd", "cout_toutes_natures_tnd"],
}


def lancer() -> AppTest:
    st.cache_data.clear()  # le cache de charger() est partagé par tout le processus
    at = AppTest.from_file(APP, default_timeout=60)
    at.run()
    assert not at.exception, [e.message for e in at.exception]
    return at


def textes(elements) -> list[str]:
    return [e.value for e in elements]


# --- Sans base -------------------------------------------------------------

@pytest.fixture
def base_vide(monkeypatch):
    """Toutes les sources vides, sauf v_predictif_mois qui renvoie (0, 0)."""
    class Connexion:
        def close(self):
            pass

    monkeypatch.setattr(db, "connecter", lambda: Connexion())
    for fonction, vue in SOURCES.items():
        monkeypatch.setattr(db, fonction, lambda conn, v=vue: pd.DataFrame(columns=db.CONTRAT[v]))
    for fonction, colonnes in ANALYSES.items():
        monkeypatch.setattr(db, fonction, lambda conn, c=colonnes: pd.DataFrame(columns=c))
    monkeypatch.setattr(db, "predictif_mois", lambda conn: pd.DataFrame(
        {"nb_interventions": [0], "economie_tnd": [0.0]}))
    yield
    st.cache_data.clear()


def test_etats_vides(base_vide):
    at = lancer()
    kpi = {m.label: m.value for m in at.metric}
    assert kpi == {
        "Interventions prédictives du mois": "0",
        "Économie ESTIMÉE du mois": "0.000 TND",
        "Disponibilité globale": "—",
        "Zone la plus polluée (24 h)": "—",
    }
    infos = textes(at.info)
    assert infos.count(db.MESSAGE_SANS_PM25) == 2  # carte et zones
    for attendu in ("Aucun arrondissement", "Aucun citoyen", "Aucun trajet",
                    "Aucune mesure PM2.5 sur les 7 derniers jours", "Aucun capteur actif muet",
                    "Aucune intervention"):
        assert any(i.startswith(attendu) for i in infos), (attendu, infos)
    assert not at.dataframe  # aucun tableau vide affiché
    assert not at.error


def test_base_injoignable_message_clair(monkeypatch):
    monkeypatch.setenv("PGHOST", "localhost")
    monkeypatch.setenv("PGPORT", "1")  # aucun serveur n'écoute ici
    at = lancer()
    assert len(at.error) == 1
    message = at.error[0].value
    assert "injoignable sur localhost:1" in message and "PGPORT" in message
    assert "Traceback" not in message
    assert not at.metric and not at.tabs  # l'application s'arrête proprement


# --- Avec la base ----------------------------------------------------------

@pytest.fixture(scope="module")
def base():
    try:
        db.connecter().close()
    except db.BaseInjoignable as exc:
        pytest.skip(str(exc))


def test_tous_les_blocs(base):
    at = lancer()
    assert [m.label.split(" : ")[0] for m in at.metric] == [
        "Interventions prédictives du mois", "Économie ESTIMÉE du mois",
        "Disponibilité globale", "Zone la plus polluée (24 h)"]
    assert all(m.value != "—" for m in at.metric)
    assert [t.label for t in at.tabs] == ["Tableau de bord", "Analyses"]
    titres = textes(at.subheader)
    for titre in ("Pollution PM2.5", "Zones les plus polluées", "Disponibilité par arrondissement",
                  "Top 10 citoyens", "Top 10 trajets", "Profil horaire",
                  "Capteurs actifs sans relevé", "Coût contre économie"):
        assert any(t.startswith(titre) for t in titres), titre
    assert any("capteur(s) avec mesure récente" in c for c in textes(at.caption))  # carte affichée
    assert not at.info and not at.error
    # disponibilité, citoyens, trajets, profil, muets, coûts
    assert len(at.dataframe) == 6


def tableaux(at: AppTest) -> dict[str, pd.DataFrame]:
    """Tableaux de disponibilité et de capteurs muets, repérés par leurs colonnes."""
    trouves = {}
    for df in (e.value for e in at.dataframe):
        if "taux_pct" in df.columns:
            trouves["dispo"] = df
        elif "silence" in df.columns:
            trouves["muets"] = df
    return trouves


def test_filtre_par_arrondissement(base):
    at = lancer()
    ville = tableaux(at)
    assert len(ville["dispo"]) == 4

    at.selectbox[0].set_value("Sousse Nord").run()
    assert not at.exception
    # Carte : Sousse Nord est équipé mais sans relevé.
    assert db.MESSAGE_ARRONDISSEMENT_VIDE in textes(at.info)
    nord = tableaux(at)
    assert list(nord["dispo"]["arrondissement"]) == ["Sousse Nord"]
    assert len(nord["muets"]) > 0 and set(nord["muets"]["arrondissement"]) == {"Sousse Nord"}

    at.selectbox[0].set_value("Sousse Médina").run()
    medina = tableaux(at)
    assert list(medina["dispo"]["arrondissement"]) == ["Sousse Médina"]
    assert "muets" not in medina  # aucun muet : message à la place du tableau
    assert any(i.startswith("Aucun capteur actif muet dans « Sousse Médina »")
               for i in textes(at.info))
    legende = next(c for c in textes(at.caption) if "avec mesure récente" in c)
    conn = db.connecter()
    try:
        attendu = (db.carte_pollution(conn)["arrondissement"] == "Sousse Médina").sum()
    finally:
        conn.close()
    assert legende.startswith(f"{attendu} capteur(s) avec mesure récente dans « Sousse Médina »")
    # Le bandeau reste calculé sur toute la ville.
    disponibilite = next(m for m in at.metric if m.label == "Disponibilité globale")
    assert disponibilite.value == db.format_taux(db.taux_global(ville["dispo"]))


def test_actualiser_vide_le_cache(base, monkeypatch):
    appels = []
    lire = db.carte_pollution
    monkeypatch.setattr(db, "carte_pollution", lambda conn: appels.append(1) or lire(conn))
    at = lancer()
    assert len(appels) == 1
    at.run()  # simple rerun : servi par le cache
    assert len(appels) == 1
    next(b for b in at.button if b.label == "Actualiser").click().run()
    assert not at.exception
    assert len(appels) == 2


def test_heure_africa_tunis(base):
    at = lancer()
    legende = next(c for c in textes(at.caption) if "dernier chargement" in c)
    assert legende.endswith("(Africa/Tunis)")
    horodatage = legende.split("dernier chargement : ")[1].removesuffix(" (Africa/Tunis)")
    affiche = datetime.strptime(horodatage, "%d/%m/%Y %H:%M:%S").replace(tzinfo=TUNIS)
    # Tunis est à UTC+1 toute l'année : une heure UTC (ou locale d'un autre
    # fuseau) affichée par erreur serait décalée d'au moins une heure.
    assert abs(datetime.now(TUNIS) - affiche) < timedelta(minutes=2)
