"""Rapport quotidien de qualité de l'air (PM2.5) sur les 24 dernières heures.

Fenêtre et définitions identiques au contrat des vues : (now() − 24 h, now()],
chaque relevé pèse une fois, heure locale Africa/Tunis. Les moyennes par zone
et par capteur viennent des vues v_zones_polluees et v_carte_pollution, celles
que lit le tableau de bord. Le rapport et le tableau de bord lisent la même base
(smart_city_demo pour la démo) : ils donnent les mêmes moyennes pour un même
instant, relevés chargés par l'ETL compris. Les deux fenêtres glissent avec
now() : un rapport écrit à 7 h et un écran consulté plus tard peuvent différer.

Le repère de 15 µg/m³ est la valeur guide journalière de l'OMS (2021) pour le
PM2.5 ; une moyenne sur 24 h glissantes n'est qu'une approximation d'une
moyenne journalière, d'où le terme « repère » plutôt que « dépassement ».
"""
from __future__ import annotations

import html
from datetime import datetime
from decimal import Decimal
from pathlib import Path

REPERE_OMS_24H = Decimal(15)
RELEVES_ATTENDUS_24H = 96  # une sonde d'air émet tous les quarts d'heure

SQL_ZONES = """
SELECT a.nom,
       (SELECT count(*) FROM capteur c WHERE c.code_arrondissement = a.code_arrondissement
          AND c.type = 'qualité de l’air') AS sondes,
       z.pm25_moyen,
       s.nb, s.minimum, s.maximum
FROM arrondissement a
LEFT JOIN v_zones_polluees z ON z.arrondissement = a.nom
LEFT JOIN LATERAL (
    SELECT count(*) AS nb, min(m.valeur) AS minimum, max(m.valeur) AS maximum
    FROM mesure m JOIN capteur c USING (uuid_capteur)
    WHERE c.code_arrondissement = a.code_arrondissement AND m.code_grandeur = 'PM2.5'
      AND m.instant > now() - interval '24 hours' AND m.instant <= now()
) s ON true
ORDER BY z.pm25_moyen DESC NULLS LAST, a.nom
"""

SQL_CAPTEURS = """
SELECT v.uuid_capteur::text, v.arrondissement, v.pm25_moyen, s.nb, s.maximum
FROM v_carte_pollution v
CROSS JOIN LATERAL (
    SELECT count(*) AS nb, max(m.valeur) AS maximum FROM mesure m
    WHERE m.uuid_capteur = v.uuid_capteur AND m.code_grandeur = 'PM2.5'
      AND m.instant > now() - interval '24 hours' AND m.instant <= now()
) s
ORDER BY v.pm25_moyen DESC, v.uuid_capteur
"""

SQL_HORAIRE = """
SELECT date_trunc('hour', m.instant, 'Africa/Tunis') AS heure,
       count(*) AS nb, avg(m.valeur) AS moyenne, max(m.valeur) AS maximum
FROM mesure m
WHERE m.code_grandeur = 'PM2.5' AND m.instant > now() - interval '24 hours' AND m.instant <= now()
GROUP BY 1 ORDER BY 1
"""

# Sondes d'air actives sans relevé PM2.5 dans la fenêtre (manquent au rapport).
SQL_SONDES_MUETTES = """
SELECT c.uuid_capteur::text, a.nom,
       (SELECT max(m.instant) FROM mesure m WHERE m.uuid_capteur = c.uuid_capteur
          AND m.code_grandeur = 'PM2.5' AND m.instant <= now()) AS dernier
FROM capteur c JOIN arrondissement a USING (code_arrondissement)
WHERE c.type = 'qualité de l’air' AND c.statut = 'actif'
  AND NOT EXISTS (SELECT FROM mesure m WHERE m.uuid_capteur = c.uuid_capteur
                  AND m.code_grandeur = 'PM2.5'
                  AND m.instant > now() - interval '24 hours' AND m.instant <= now())
ORDER BY a.nom, c.uuid_capteur
"""


def collecter(conn) -> dict:
    with conn, conn.cursor() as cur:
        # Une seule transaction : now() est le même pour toutes les requêtes.
        cur.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        cur.execute("SET LOCAL TIME ZONE 'Africa/Tunis'")
        cur.execute("SELECT now(), now() - interval '24 hours'")
        fin, debut = cur.fetchone()
        donnees = {"debut": debut, "fin": fin}
        for cle, sql in (("zones", SQL_ZONES), ("capteurs", SQL_CAPTEURS),
                         ("horaire", SQL_HORAIRE), ("muettes", SQL_SONDES_MUETTES)):
            cur.execute(sql)
            donnees[cle] = cur.fetchall()
    return donnees


def _nombre(valeur, decimales: int = 1) -> str:
    if valeur is None:
        return "—"
    texte = f"{Decimal(valeur):,.{decimales}f}"
    return texte.replace(",", " ").replace(".", ",")


def _date(instant: datetime | None) -> str:
    return "jamais" if instant is None else instant.strftime("%d/%m/%Y %H:%M")


def _e(texte) -> str:
    return html.escape(str(texte), quote=True)


def _classe(moyenne) -> str:
    if moyenne is None:
        return ""
    return ' class="au-dessus"' if Decimal(moyenne) > REPERE_OMS_24H else ""


def rendre_html(d: dict) -> str:
    zones_mesurees = [z for z in d["zones"] if z[2] is not None]
    au_dessus = [z for z in zones_mesurees if Decimal(z[2]) > REPERE_OMS_24H]
    maxi_horaire = max((Decimal(h[2]) for h in d["horaire"]), default=Decimal(1)) or Decimal(1)

    lignes_zones = []
    for nom, sondes, moyenne, nb, minimum, maximum in d["zones"]:
        attendus = sondes * RELEVES_ATTENDUS_24H
        couverture = f"{_nombre(Decimal(100) * nb / attendus, 0)} %" if attendus else "aucune sonde"
        lignes_zones.append(
            f"<tr{_classe(moyenne)}><th scope=row>{_e(nom)}</th><td>{_nombre(moyenne, 2)}</td>"
            f"<td>{_nombre(minimum)}</td><td>{_nombre(maximum)}</td><td>{nb}</td><td>{couverture}</td></tr>"
        )
    lignes_capteurs = [
        f"<tr{_classe(moy)}><td><code>{_e(u)}</code></td><td>{_e(zone)}</td>"
        f"<td>{_nombre(moy, 2)}</td><td>{_nombre(maxi)}</td><td>{nb}</td></tr>"
        for u, zone, moy, nb, maxi in d["capteurs"]
    ]
    lignes_horaires = [
        f"<tr><th scope=row>{h.strftime('%d/%m %Hh')}</th><td>{_nombre(moy, 1)}</td>"
        f"<td>{_nombre(maxi)}</td><td>{nb}</td>"
        f"<td class=barre><span style=\"width:{(Decimal(moy) / maxi_horaire * 100):.0f}%\"></span></td></tr>"
        for h, nb, moy, maxi in d["horaire"]
    ]
    muettes = (
        "<ul>" + "".join(
            f"<li><code>{_e(u)}</code> ({_e(zone)}) — dernier relevé : {_date(dernier)}</li>"
            for u, zone, dernier in d["muettes"]
        ) + "</ul>"
        if d["muettes"] else "<p>Toutes les sondes d’air actives ont émis sur la période.</p>"
    )
    if not zones_mesurees:
        synthese = "Aucun relevé PM2.5 sur les 24 dernières heures."
    else:
        pire = zones_mesurees[0]
        synthese = (
            f"Zone la plus polluée : <strong>{_e(pire[0])}</strong> ({_nombre(pire[2], 2)} µg/m³). "
            f"{len(au_dessus)} zone(s) sur {len(zones_mesurees)} mesurée(s) au-dessus du repère OMS de "
            f"{REPERE_OMS_24H} µg/m³."
        )
    titre = f"Qualité de l’air — {d['fin'].strftime('%d/%m/%Y')}"
    return f"""<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{_e(titre)}</title>
<style>
 body {{ font-family: system-ui, sans-serif; margin: 2rem auto; max-width: 60rem; padding: 0 1rem; color: #1f2933; }}
 h1 {{ font-size: 1.6rem; margin-bottom: .2rem; }}
 .periode {{ color: #52606d; margin-top: 0; }}
 table {{ border-collapse: collapse; width: 100%; margin: .5rem 0 1.5rem; font-variant-numeric: tabular-nums; }}
 th, td {{ border-bottom: 1px solid #d9e2ec; padding: .35rem .5rem; text-align: right; }}
 th:first-child, td:first-child {{ text-align: left; }}
 thead th {{ background: #f0f4f8; }}
 tr.au-dessus td:nth-child(2), tr.au-dessus td:nth-child(3) {{ color: #b42318; font-weight: 600; }}
 td.barre {{ width: 30%; }}
 td.barre span {{ display: block; height: .7rem; background: #3e7cb1; border-radius: 2px; }}
 .note {{ font-size: .85rem; color: #52606d; }}
</style>
</head>
<body>
<h1>{_e(titre)}</h1>
<p class=periode>PM2.5, du {_date(d['debut'])} au {_date(d['fin'])} (heure de Tunis) — scénario fictif Neo-Sousse 2030.</p>
<p>{synthese}</p>

<h2>Par zone</h2>
<table>
<thead><tr><th>Zone</th><th>Moyenne (µg/m³)</th><th>Min</th><th>Max</th><th>Relevés</th><th>Couverture</th></tr></thead>
<tbody>{''.join(lignes_zones)}</tbody>
</table>

<h2>Par capteur</h2>
<table>
<thead><tr><th>Capteur</th><th>Zone</th><th>Moyenne (µg/m³)</th><th>Max</th><th>Relevés</th></tr></thead>
<tbody>{''.join(lignes_capteurs) or '<tr><td colspan=5>Aucun relevé.</td></tr>'}</tbody>
</table>

<h2>Profil horaire</h2>
<table>
<thead><tr><th>Heure</th><th>Moyenne (µg/m³)</th><th>Max</th><th>Relevés</th><th>Moyenne relative</th></tr></thead>
<tbody>{''.join(lignes_horaires) or '<tr><td colspan=5>Aucun relevé.</td></tr>'}</tbody>
</table>

<h2>Sondes d’air actives sans relevé</h2>
{muettes}

<p class=note>Fenêtre (maintenant − 24 h, maintenant] ; chaque relevé pèse une fois. Couverture : relevés reçus /
({RELEVES_ATTENDUS_24H} × sondes d’air de la zone). Repère : valeur guide journalière OMS 2021 pour le PM2.5
({REPERE_OMS_24H} µg/m³), comparée ici à une moyenne glissante sur 24 h. La première et la dernière heure du
profil sont partielles : la fenêtre glissante les coupe.</p>
</body>
</html>
"""


def generer(conn, dossier: Path) -> Path:
    donnees = collecter(conn)
    dossier.mkdir(parents=True, exist_ok=True)
    cible = dossier / f"rapport_qualite_air_{donnees['fin']:%Y-%m-%d}.html"
    temporaire = cible.with_suffix(".tmp")
    temporaire.write_text(rendre_html(donnees), encoding="utf-8")
    temporaire.replace(cible)  # pas de rapport à moitié écrit
    return cible
