"""Le contrat des vues (docs/contrat_vues.md) vu depuis la base configurée :
chaque vue expose exactement les colonnes figées, dans l'ordre.
Ignoré si la base est injoignable. Connexion : PG* ou frontend/.env.
"""
from __future__ import annotations

import pytest

import db


@pytest.fixture(scope="module")
def conn():
    try:
        c = db.connecter()
    except db.BaseInjoignable as exc:
        pytest.skip(str(exc))
    yield c
    c.close()


@pytest.mark.parametrize("vue", list(db.CONTRAT))
def test_colonnes_du_contrat(conn, vue):
    with conn.cursor() as cur:
        cur.execute(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema = current_schema() AND table_name = %s "
            "ORDER BY ordinal_position",
            (vue,),
        )
        colonnes = [r[0] for r in cur.fetchall()]
    assert colonnes == db.CONTRAT[vue], f"{vue} : colonnes {colonnes}"
