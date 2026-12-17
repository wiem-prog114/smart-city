"""Bout en bout sur une base jetable chargée avec sql/01 à 04 (voir conftest)."""
from __future__ import annotations

import csv
from datetime import timedelta
from pathlib import Path

import pytest

from smartcity_etl import rapport
from smartcity_etl.__main__ import main
from smartcity_etl.chargement import charger_fichier

EXEMPLES = Path(__file__).resolve().parents[1] / "exemples"
NORD = EXEMPLES / "releves_nord_2026-12-16.csv"
AIR = EXEMPLES / "releves_air_2026-12-16.csv"

pytestmark = pytest.mark.integration


def compter(conn) -> int:
    with conn, conn.cursor() as cur:
        cur.execute("SELECT count(*) FROM mesure")
        return cur.fetchone()[0]


def raisons(chemin: Path) -> list[str]:
    with chemin.open(encoding="utf-8", newline="") as f:
        return [r["raison"] for r in csv.DictReader(f)]


def test_exemples_puis_relance_sans_doublon(conn, tmp_path):
    rejets = tmp_path / "rejets"
    avant = compter(conn)

    nord = charger_fichier(conn, NORD, rejets)
    air = charger_fichier(conn, AIR, rejets)
    assert (nord.erreur, nord.lues, nord.inserees, nord.repetitions_ignorees, nord.rejetees) == (None, 18, 16, 2, 0)
    assert (air.erreur, air.lues, air.inserees, air.rejetees) == (None, 25, 12, 13)
    assert compter(conn) == avant + 28
    assert not (rejets / "releves_nord_2026-12-16_rejets.csv").exists()

    fichier_rejets = rejets / "releves_air_2026-12-16_rejets.csv"
    contenu = fichier_rejets.read_bytes()
    motifs = raisons(fichier_rejets)
    for attendu in ["capteur inconnu", "uuid_capteur invalide", "grandeur inconnue", "incompatible",
                    "sans fuseau", "futur", "négative", "non finie", "non numérique",
                    "champ valeur vide", "nombre de champs", "doublon contradictoire"]:
        assert any(attendu in m for m in motifs), attendu
    assert sum("doublon contradictoire" in m for m in motifs) == 2

    # Relance : rien n'est écrit, le fichier de rejets est identique.
    nord2 = charger_fichier(conn, NORD, rejets)
    air2 = charger_fichier(conn, AIR, rejets)
    assert (nord2.inserees, nord2.deja_presentes) == (0, 16)
    assert (air2.inserees, air2.deja_presentes, air2.rejetees) == (0, 12, 13)
    assert compter(conn) == avant + 28
    assert fichier_rejets.read_bytes() == contenu


def test_conflit_avec_mesure_existante_et_rapport(conn, tmp_path):
    with conn, conn.cursor() as cur:
        cur.execute("SELECT now()")
        maintenant = cur.fetchone()[0]
        cur.execute(
            "SELECT instant, valeur FROM mesure WHERE uuid_capteur='00000000-0000-4000-8000-000000000001'"
            " AND code_grandeur='PM2.5' ORDER BY instant DESC LIMIT 1"
        )
        instant_q9, valeur_q9 = cur.fetchone()
    medina_avant = next(z for z in rapport.collecter(conn)["zones"] if z[0] == "Sousse Médina")
    # Relevés récents de la sonde 2, à la minute 7 : hors des quarts d'heure de Q9.
    recent = (maintenant - timedelta(hours=2)).replace(minute=7, second=0, microsecond=0)
    lignes = [
        "uuid_capteur,code_grandeur,instant,valeur",
        f"00000000-0000-4000-8000-000000000001,PM2.5,{instant_q9.isoformat()},{valeur_q9}",      # identique
        f"00000000-0000-4000-8000-000000000001,PM2.5,{instant_q9.isoformat()},{valeur_q9 + 1}",  # conflit
        f"00000000-0000-4000-8000-000000000002,PM2.5,{recent.isoformat()},44.4",
        f"00000000-0000-4000-8000-000000000002,PM2.5,{(recent - timedelta(minutes=30)).isoformat()},40.0",
    ]
    csv_ = tmp_path / "conflit.csv"
    csv_.write_text("\n".join(lignes) + "\n", encoding="utf-8")
    bilan = charger_fichier(conn, csv_, tmp_path)
    # Deux lignes de même clé et de valeurs différentes : doublon contradictoire, rien d'écrit pour elles.
    assert (bilan.inserees, bilan.rejetees) == (2, 2)

    csv_.write_text("\n".join(lignes[:2] + lignes[3:4]) + "\n", encoding="utf-8")
    bilan = charger_fichier(conn, csv_, tmp_path)
    assert (bilan.inserees, bilan.deja_presentes, bilan.rejetees) == (0, 2, 0)

    csv_.write_text("\n".join([lignes[0], lignes[2]]) + "\n", encoding="utf-8")
    bilan = charger_fichier(conn, csv_, tmp_path)
    assert bilan.rejetees == 1 and "conflit : valeur déjà enregistrée" in bilan.rejets[0][2]
    with conn, conn.cursor() as cur:
        cur.execute("SELECT valeur FROM mesure WHERE uuid_capteur='00000000-0000-4000-8000-000000000001'"
                    " AND code_grandeur='PM2.5' AND instant=%s", (instant_q9,))
        assert cur.fetchone()[0] == valeur_q9  # jamais écrasée

    # Rapport : mêmes moyennes que la vue, relevés ETL inclus.
    chemin = rapport.generer(conn, tmp_path / "rapports")
    page = chemin.read_text(encoding="utf-8")
    donnees = rapport.collecter(conn)
    with conn, conn.cursor() as cur:
        cur.execute("SELECT arrondissement, pm25_moyen FROM v_zones_polluees")
        vue = dict(cur.fetchall())
    assert {z[0]: z[2] for z in donnees["zones"] if z[2] is not None} == vue
    medina = next(z for z in donnees["zones"] if z[0] == "Sousse Médina")
    assert medina[1] == 4 and medina[3] == medina_avant[3] + 2  # les 2 relevés récents de l'ETL
    assert chemin.name == f"rapport_qualite_air_{donnees['fin']:%Y-%m-%d}.html"
    for texte in ("Sousse Médina", "Sousse Riadh", "Sousse Jawhara", "Sousse Nord", "aucune sonde", "Profil horaire"):
        assert texte in page
    assert 23 <= len(donnees["horaire"]) <= 25


def test_ligne_de_commande(base_test, tmp_path, monkeypatch):
    monkeypatch.setenv("PGDATABASE", base_test)
    for variable, dossier in (("ETL_REJETS", "rejets"), ("ETL_RAPPORTS", "rapports"), ("ETL_JOURNAUX", "journaux")):
        monkeypatch.setenv(variable, str(tmp_path / dossier))
    assert main(["charger", str(EXEMPLES)]) == 0
    assert main(["rapport"]) == 0
    assert len(list((tmp_path / "rapports").glob("rapport_qualite_air_*.html"))) == 1
    assert "insérées" in (tmp_path / "journaux" / "etl.log").read_text(encoding="utf-8")

    mauvais = tmp_path / "entete.csv"
    mauvais.write_text("capteur;grandeur;instant;valeur\n", encoding="utf-8")
    assert main(["charger", str(mauvais)]) == 1
