"""Fixtures. Les tests d'intégration créent une base PostgreSQL jetable
(smart_city_etl_test_*), y chargent sql/01 à 04, puis la suppriment : la base
de Q9 n'est jamais touchée. Ils sont ignorés si le serveur est injoignable.
Connexion : variables PG* (ou etl/.env) ; mot de passe via pgpass.conf.
Garder la base pour l'inspecter : ETL_GARDER_BASE_TEST=1. Exiger ces tests
(échec au lieu d'ignorer) : ETL_EXIGER_INTEGRATION=1.
"""
from __future__ import annotations

import os
import time
from datetime import datetime, timezone
from pathlib import Path

import pytest

from smartcity_etl import config
from smartcity_etl.validation import Referentiel

RACINE = Path(__file__).resolve().parents[2]
FICHIERS_SQL = ["01_schema.sql", "02_constraints.sql", "03_data.sql", "04_views.sql"]


@pytest.fixture
def referentiel():
    return Referentiel(
        capteurs={
            "00000000-0000-4000-8000-000000000001": "qualité de l’air",
            "00000000-0000-4000-8000-000000000031": "trafic",
        },
        grandeurs=frozenset({"PM2.5", "DEBIT", "PUISS", "REMPL", "ECL"}),
        maintenant=datetime(2026, 12, 17, 12, 0, tzinfo=timezone.utc),
    )


@pytest.fixture(scope="session")
def base_test():
    psycopg2 = pytest.importorskip("psycopg2")
    config.charger_env()
    try:
        admin = config.connecter("postgres")
    except psycopg2.OperationalError as exc:
        raison = f"serveur PostgreSQL injoignable : {str(exc).strip().splitlines()[0]}"
        if os.environ.get("ETL_EXIGER_INTEGRATION") == "1":
            pytest.fail(raison)
        pytest.skip(raison)
    admin.autocommit = True
    nom = f"smart_city_etl_test_{os.getpid()}_{int(time.time())}"
    with admin.cursor() as cur:
        cur.execute(f"CREATE DATABASE {nom} TEMPLATE template0 ENCODING 'UTF8'")
    try:
        conn = config.connecter(nom)
        conn.autocommit = True  # les fichiers gèrent leurs transactions
        with conn.cursor() as cur:
            for fichier in FICHIERS_SQL:
                cur.execute((RACINE / "sql" / fichier).read_text(encoding="utf-8"))
        conn.close()
        yield nom
    finally:
        if os.environ.get("ETL_GARDER_BASE_TEST") != "1":
            with admin.cursor() as cur:
                cur.execute(f"DROP DATABASE IF EXISTS {nom} WITH (FORCE)")
        admin.close()


@pytest.fixture
def conn(base_test):
    c = config.connecter(base_test)
    yield c
    c.close()
