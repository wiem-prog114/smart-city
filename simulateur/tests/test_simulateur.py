"""Le simulateur : physique des véhicules sans base, puis tout le chemin sur une base jetable.

La partie avec base est ignorée si PostgreSQL ne répond pas au rôle PGUSER
(postgres par défaut), qui doit pouvoir créer une base.
"""
import asyncio
import json
import os
import random
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import psycopg2
import pytest

RACINE = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(RACINE / "simulateur"), str(RACINE / "frontend")]
import direct  # noqa: E402
import simulation  # noqa: E402

LIGNES = json.loads((RACINE / "simulateur" / "itineraires.json").read_text(encoding="utf-8"))["lignes"]
T0 = datetime(2026, 12, 29, 9, tzinfo=timezone.utc)


# --- Sans base -----------------------------------------------------------------

@pytest.mark.parametrize("plaque", LIGNES)
def test_lignes_continues(plaque):
    boucle = LIGNES[plaque]["boucle"]
    etapes = [LIGNES[plaque]["approche"], *boucle, boucle[0]]
    for a, b in zip(etapes, etapes[1:]):
        assert a["vers"] == b["de"] and a["points"][-1][:2] == b["points"][0][:2]


@pytest.mark.parametrize("plaque", LIGNES)
def test_vehicule_roule_comme_un_vehicule(plaque):
    v = simulation.Vehicule(plaque, "Navette autonome", LIGNES[plaque], random.Random(1))
    trajets, avant, vitesse = [], v.position, 0.0
    for s in range(3600):
        fini = v.avancer(1, T0 + timedelta(seconds=s))
        metres = simulation.metres(avant, v.position)
        assert metres <= 40 / 3.6 + 0.5, "plus vite que le plafond, ou saut de position"
        assert v.vitesse - vitesse <= simulation.ACCELERATION + 0.5
        avant, vitesse = v.position, v.vitesse
        if fini and fini["etape"]["de"]:
            trajets.append((fini["etape"]["km"], (T0 + timedelta(seconds=s) - fini["depart"]).total_seconds()))
    assert len(trajets) >= 3
    for km, duree in trajets:
        assert 10 < km / duree * 3600 < 40, "vitesse moyenne peu crédible en ville"


# --- Avec une base jetable ---------------------------------------------------------

@pytest.fixture(scope="module")
def base():
    avant = {k: os.environ.get(k) for k in ("PGHOST", "PGPORT", "PGUSER", "PGDATABASE")}
    os.environ.setdefault("PGHOST", "localhost")
    os.environ.setdefault("PGPORT", "5433")
    os.environ.setdefault("PGUSER", "postgres")
    direct.BASE = "smart_city_direct_test"
    try:
        direct.construire_base()
    except psycopg2.OperationalError as exc:
        pytest.skip(f"PostgreSQL indisponible : {exc}")
    os.environ["PGDATABASE"] = direct.BASE
    yield direct.BASE
    direct.supprimer_base()
    for k, v in avant.items():
        os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v)


def test_du_capteur_a_la_page(base, tmp_path):
    """Relevés, refus, panne et positions passent par l'ETL et la base, et arrivent dans le flux SSE."""
    from flux import Diffuseur

    conn = direct.connecter(base)
    dit = []
    sim = simulation.Simulation(conn, tmp_path, graine=3, dire=dit.append)
    ecritures = []

    async def suivre():
        flux = Diffuseur(lambda: ecritures.append(1)).suivre()
        messages = []

        async def lire():
            async for m in flux:
                messages.append(m)
        tache = asyncio.create_task(lire())
        while not any("event: ecoute" in m for m in messages):
            await asyncio.sleep(0.05)
        # Deux minutes et demie d'agenda, jouées d'un trait : seules les échéances comptent ici.
        for t in range(0, 260, 5):
            sim.pas(float(t))
            sim.deplacer(2)
            await asyncio.sleep(0)
        await asyncio.sleep(1.5)
        tache.cancel()
        await asyncio.gather(tache, return_exceptions=True)
        await flux.aclose()
        return [json.loads(m.split("data: ", 1)[1]) for m in messages if m.startswith("event: ecriture")]

    recus = asyncio.run(suivre())
    par_table = {t: [e for e in recus if e["table"] == t] for t in
                 ("mesure", "position", "rejet", "capteur", "intervention")}
    assert all(par_table.values()), {t: len(e) for t, e in par_table.items()}
    assert len(par_table["position"]) == 52 and all(e["nombre"] == 4 for e in par_table["position"])
    instants = [e for e in recus if e["table"] == "instantane"]
    assert len(instants) == 52 and all(len(json.dumps(e, ensure_ascii=False, separators=(",", ":")).encode()) < 7500 for e in instants)
    suites = [{(c, g): v for c, _, g, v in e["valeurs"]} for e in instants]
    for a, b in zip(suites, suites[1:]):  # d'un message à l'autre, presque tout a changé
        assert sum(a[k] != b[k] for k in a.keys() & b.keys()) > 0.95 * len(a.keys() & b.keys())
    assert ecritures, "le cache du tableau de bord doit être prévenu"

    with conn, conn.cursor() as cur:
        cur.execute("SELECT count(*) FROM mesure WHERE instant >= (SELECT demarre_le FROM direct.source)")
        assert cur.fetchone()[0] == sum(e["nombre"] for e in par_table["mesure"])
        cur.execute("SELECT count(*) FROM mesure m JOIN capteur c USING (uuid_capteur) "
                    "WHERE c.code_arrondissement = 'SNO' AND code_grandeur = 'PM2.5'")
        assert cur.fetchone()[0] > 0, "Sousse Nord doit être mesuré après l'installation des sondes"
        cur.execute("SELECT count(*) FROM intervention i JOIN effectue e USING (id_intervention) "
                    "WHERE i.matricule_validateur = e.matricule")
        assert cur.fetchone()[0] == 0
    refus = [e["lignes"][0] for e in par_table["rejet"]]
    assert {r["par"] for r in refus} == {"ETL"}, f"la base a refusé une écriture du simulateur : {refus}"
    assert list((tmp_path / "rejets").glob("*.csv")), "l'ETL garde la trace des refus"
    conn.close()


def test_le_tableau_de_bord_reste_en_lecture_seule(base):
    conn = direct.connecter(base)
    with conn.cursor() as cur:
        cur.execute(f"SET ROLE {direct.LECTURE}")
        cur.execute("SELECT libelle FROM direct.source")
        assert "simulés" in cur.fetchone()[0]
        for interdit in ("DELETE FROM direct.source", "INSERT INTO mesure SELECT * FROM mesure LIMIT 1"):
            cur.execute("SAVEPOINT s")
            with pytest.raises(psycopg2.errors.InsufficientPrivilege):
                cur.execute(interdit)
            cur.execute("ROLLBACK TO s")
    conn.close()
