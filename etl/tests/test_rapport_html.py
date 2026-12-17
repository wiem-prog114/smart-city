from datetime import datetime, timedelta, timezone
from decimal import Decimal

from smartcity_etl.rapport import rendre_html

TUNIS = timezone(timedelta(hours=1))
FIN = datetime(2026, 12, 17, 12, 0, tzinfo=TUNIS)


def donnees(**autres):
    d = {
        "debut": FIN - timedelta(hours=24), "fin": FIN,
        "zones": [("Sousse Médina", 4, Decimal("33.456"), 384, Decimal("10.1"), Decimal("60.6")),
                  ("Sousse Riadh", 4, Decimal("12.5"), 192, Decimal("4.1"), Decimal("20")),
                  ("Sousse Nord", 0, None, 0, None, None)],
        "capteurs": [("00000000-0000-4000-8000-000000000001", "Sousse Médina", Decimal("35"), 96, Decimal("60.6"))],
        "horaire": [(FIN - timedelta(hours=1), 48, Decimal("30"), Decimal("40")),
                    (FIN, 48, Decimal("15"), Decimal("20"))],
        "muettes": [("00000000-0000-4000-8000-000000000099", "Zone <script>", None)],
    }
    d.update(autres)
    return d


def test_contenu_et_format_francais():
    page = rendre_html(donnees())
    assert page.startswith("<!doctype html>")
    assert "Qualité de l’air — 17/12/2026" in page
    assert "du 16/12/2026 12:00 au 17/12/2026 12:00" in page
    assert "<strong>Sousse Médina</strong> (33,46 µg/m³)" in page
    assert "1 zone(s) sur 2 mesurée(s) au-dessus du repère OMS de 15 µg/m³" in page
    assert "aucune sonde" in page and "100 %" in page and "50 %" in page
    assert 'style="width:100%"' in page and 'style="width:50%"' in page


def test_echappement_html():
    page = rendre_html(donnees())
    assert "<script>" not in page
    assert "Zone &lt;script&gt;" in page
    assert "dernier relevé : jamais" in page


def test_sans_releve():
    page = rendre_html(donnees(zones=[("Sousse Nord", 0, None, 0, None, None)], capteurs=[], horaire=[], muettes=[]))
    assert "Aucun relevé PM2.5 sur les 24 dernières heures." in page
    assert "Toutes les sondes d’air actives ont émis" in page
