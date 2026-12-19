"""Fonctions de db.py : sans base, puis lecture des 9 sources et refus
d'écrire si la base configurée répond (ignorés sinon). Le message d'une
base injoignable est vérifié dans test_app.py."""
from __future__ import annotations

from datetime import timedelta

import pandas as pd
import psycopg2
import pytest

import db


def vide(source: str) -> pd.DataFrame:
    """DataFrame vide aux colonnes du contrat, comme le renvoie _en_dataframe."""
    return pd.DataFrame(columns=db.CONTRAT[source])


# --- Sans base ---------------------------------------------------------------

def test_trois_analyses_lues_dans_07():
    requetes = db.requetes_analyses()
    assert len(requetes) == 3
    assert "heure" in requetes[0] and "dernier_releve" in requetes[1] and "solde_tnd" in requetes[2]
    assert all("--" not in r for r in requetes)


@pytest.mark.parametrize("contenu", [
    "SELECT 1;\nSELECT 2;",                        # 2 requêtes
    "SELECT 1; SELECT 2; SELECT 3; SELECT 4;",     # 4 requêtes
    "SELECT 1; SELECT 2; DELETE FROM mesure;",     # une écriture
])
def test_decoupage_refuse_autre_chose_que_3_select(tmp_path, contenu):
    fichier = tmp_path / "analyses.sql"
    fichier.write_text(contenu, encoding="utf-8")
    with pytest.raises(ValueError, match="3 requêtes SELECT"):
        db.requetes_analyses(fichier)


def test_decoupage_ignore_les_commentaires(tmp_path):
    fichier = tmp_path / "analyses.sql"
    fichier.write_text("-- intro ; avec point-virgule\nSELECT 1; -- a;b\nSELECT 2;\nWITH x AS "
                       "(SELECT 3) SELECT * FROM x;\n", encoding="utf-8")
    assert db.requetes_analyses(fichier) == ["SELECT 1", "SELECT 2",
                                             "WITH x AS (SELECT 3) SELECT * FROM x"]


def test_format_taux():
    assert db.format_taux(None) == "—"
    assert db.format_taux(float("nan")) == "—"
    assert db.format_taux(pd.NA) == "—"
    assert db.format_taux(0.0) == "0.00 %"  # 0 % réel, distinct de NULL
    assert db.format_taux(90.0) == "90.00 %"
    # Arrondissement sans capteur : taux_pct NULL (0/0) dans v_disponibilite.
    colonne = pd.Series([None, 75.0], name="taux_pct")
    assert list(colonne.map(db.format_taux)) == ["—", "75.00 %"]


def test_taux_global():
    dispo = pd.DataFrame({"arrondissement": ["A", "B"], "actifs": [9, 0], "total": [10, 0],
                          "taux_pct": [90.0, None]})
    assert db.taux_global(dispo) == pytest.approx(90.0)
    # Sans capteur (zone vide ou tableau vide) : « — », pas 0 %.
    assert db.format_taux(db.taux_global(dispo.iloc[1:])) == "—"
    assert db.format_taux(db.taux_global(vide("v_disponibilite"))) == "—"


def test_carte_vide_message_de_fraicheur():
    carte = vide("v_carte_pollution")
    assert db.message_carte(carte, carte) == db.MESSAGE_SANS_PM25
    assert "rechargez la base (voir frontend/README.md) ou lancez l'ETL" in db.MESSAGE_SANS_PM25


def test_carte_filtre_sans_resultat():
    carte = pd.DataFrame([["u1", 35.8, 10.6, "Sousse Médina", 20.0]],
                         columns=db.CONTRAT["v_carte_pollution"])
    filtree = carte[carte["arrondissement"] == "Sousse Nord"]
    assert db.message_carte(carte, filtree) == "Aucune mesure récente pour cet arrondissement"
    assert db.message_carte(carte, carte) is None


def test_zone_la_plus_polluee():
    assert db.zone_la_plus_polluee(vide("v_zones_polluees")) == ("Zone la plus polluée (24 h)", "—")
    zones = pd.DataFrame({"arrondissement": ["Sousse Médina", "Sousse Riadh"],
                          "pm25_moyen": [31.26, 12.0]})
    assert db.zone_la_plus_polluee(zones) == ("Zone la plus polluée (24 h) : Sousse Médina",
                                              "31.3 µg/m³")


def test_predictif_zero_zero_n_est_pas_vide():
    predictif = pd.DataFrame({"nb_interventions": [0], "economie_tnd": [0.0]})
    assert db.valeurs_predictif(predictif) == ("0", "0.000 TND")
    assert db.valeurs_predictif(vide("v_predictif_mois")) == ("—", "—")


def test_format_tnd():
    assert db.format_tnd(1234.5) == "1 234.500 TND"
    assert db.format_tnd(None) == "—"


def test_dataframe_vide_depuis_un_curseur():
    class Colonne:
        def __init__(self, nom):
            self.name = nom

    class Curseur:
        description = [Colonne(c) for c in db.CONTRAT["v_zones_polluees"]]

        def fetchall(self):
            return []

    df = db._en_dataframe(Curseur())
    assert df.empty and list(df.columns) == db.CONTRAT["v_zones_polluees"]


def test_format_silence():
    assert db.format_silence(None) == "jamais relevé"
    assert db.format_silence(timedelta(days=2, minutes=5)) == "48 h 05 min"


@pytest.fixture(scope="module")
def conn():
    try:
        c = db.connecter()
    except db.BaseInjoignable as exc:
        pytest.skip(str(exc))
    yield c
    c.close()


@pytest.mark.parametrize("fonction", [
    db.carte_pollution, db.zones_polluees, db.disponibilite, db.predictif_mois,
    db.citoyens_engages, db.trajets_co2, db.profil_horaire, db.capteurs_muets,
    db.cout_economie_mois,
], ids=lambda f: f.__name__)
def test_lecture(conn, fonction):
    assert isinstance(fonction(conn), pd.DataFrame)


def test_predictif_toujours_une_ligne(conn):
    assert len(db.predictif_mois(conn)) == 1


def _empreinte(conn) -> tuple:
    """État observable par les vues qui ne dépendent pas de l'heure."""
    return (db.citoyens_engages(conn).to_csv(), db.disponibilite(conn).to_csv())


# Écritures sans lire aucune table hors du contrat : le mode lecture seule de
# la transaction refuse toute écriture, quelle que soit la table visée.
@pytest.mark.parametrize("ecriture", [
    "CREATE TABLE essai_ecriture_frontend (x int)",
    "CREATE TEMP TABLE essai_ecriture_frontend (x int)",
    # Même dans une transaction explicite : lecture seule par défaut.
    "BEGIN; CREATE TABLE essai_ecriture_frontend (x int); COMMIT",
], ids=["table", "table-temporaire", "transaction-explicite"])
def test_ecriture_refusee_et_base_intacte(conn, ecriture):
    avant = _empreinte(conn)
    with conn.cursor() as cur:
        with pytest.raises(psycopg2.errors.ReadOnlySqlTransaction):
            cur.execute(ecriture)
        if conn.info.transaction_status != psycopg2.extensions.TRANSACTION_STATUS_IDLE:
            cur.execute("ROLLBACK")  # BEGIN explicite laissé en échec ; autocommit ailleurs
    # Vérification par une connexion neuve : rien n'a été écrit.
    autre = db.connecter()
    try:
        with autre.cursor() as cur:
            cur.execute("SELECT to_regclass('essai_ecriture_frontend')")
            assert cur.fetchone() == (None,)
        assert _empreinte(autre) == avant
    finally:
        autre.close()
