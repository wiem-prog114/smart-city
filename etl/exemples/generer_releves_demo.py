"""Génère un CSV de relevés PM2.5 récents pour les sondes d'air de Sousse Nord.

Sert à la démonstration CSV → ETL → tableau de bord : Sousse Nord n'a aucun
relevé dans la base de démo, puis apparaît sur la carte une fois ce fichier
chargé par l'ETL.

    python etl/exemples/generer_releves_demo.py [--sortie DOSSIER]

Écrit DOSSIER/releves_nord_demo.csv (défaut : etl/entree), au format des
exemples : UTF-8, virgule, point décimal, en-tête
uuid_capteur,code_grandeur,instant,valeur, instant ISO 8601 avec fuseau.

- Instants : pas de 15 min, sur les dernières 24 h du serveur, soit 96
  relevés par sonde ; aucun instant n'est postérieur au now() du serveur.
- Capteurs : lus dans la base par une seule requête SELECT, avec la même
  connexion que l'ETL (variables PG*, etl/.env, pgpass.conf). Seules les
  sondes actives d'un type compatible avec PM2.5 selon les règles de l'ETL
  (validation.GRANDEURS_PAR_TYPE) sont retenues.
- Valeurs : déterministes, calculées comme demo.pm25 (sql/03_data.sql) pour
  une zone sans fond propre : un même relevé a toujours la même valeur. Relancer
  le générateur puis l'ETL n'écrit donc rien de nouveau ni de contradictoire.

Dans le parc de Q9, Sousse Nord n'a aucune sonde d'air (que des compteurs de
trafic, d'énergie, de déchets et d'éclairage) : lancer.ps1 en installe deux
avant d'appeler ce script. Sans sonde, le script s'arrête avec un message.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import math
import sys
from datetime import datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

RACINE_ETL = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RACINE_ETL))

from smartcity_etl import config  # noqa: E402
from smartcity_etl.validation import COLONNES, GRANDEURS_PAR_TYPE  # noqa: E402

ZONE = "Sousse Nord"
GRANDEUR = "PM2.5"
PAS = timedelta(minutes=15)
NB_PAS = 96  # 24 h
# Tunisie : UTC+1 toute l'année (pas d'heure d'été depuis 2009). Décalage fixe
# pour ne pas dépendre du paquet tzdata sous Windows.
TUNIS = timezone(timedelta(hours=1))
NOM_FICHIER = "releves_nord_demo.csv"

SQL_SONDES = """
SELECT c.uuid_capteur::text, now()
FROM capteur c JOIN arrondissement a USING (code_arrondissement)
WHERE a.nom = %s AND c.statut = 'actif' AND c.type = ANY (%s)
ORDER BY c.uuid_capteur
"""


def pm25(site: int, instant: datetime) -> Decimal:
    """Valeur de demo.pm25 pour une zone de fond 22 µg/m³ (cas de Sousse Nord)."""
    q = math.floor(instant.timestamp() / 900)
    local = instant.astimezone(TUNIS)
    h = local.hour + local.minute / 60
    empreinte = hashlib.md5(f"{site}:{q}".encode()).hexdigest()
    bruit = int(empreinte[:8], 16) / 4294967296 + int(empreinte[8:16], 16) / 4294967296 - 1
    valeur = (22 + (site % 10 - 1) * 1.5
              + 9 * math.exp(-((h - 8) ** 2) / 2) + 7 * math.exp(-((h - 18) ** 2) / 2)
              - (3 if h < 5 else 0)
              - (2.5 if local.isoweekday() >= 6 else 0)
              + (18 if (q // 8 + site * 5) % 37 == 0 else 0)
              + 8 * bruit)
    return Decimal(repr(max(0.0, valeur))).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)


def instants(maintenant: datetime) -> list[datetime]:
    """Les 96 quarts d'heure révolus de (maintenant − 24 h, maintenant], du plus ancien au plus récent."""
    dernier = datetime.fromtimestamp(math.floor(maintenant.timestamp() / 900) * 900, TUNIS)
    return [dernier - n * PAS for n in range(NB_PAS - 1, -1, -1)]


def lire_sondes() -> tuple[list[str], datetime | None]:
    types = [t for t, grandeurs in GRANDEURS_PAR_TYPE.items() if GRANDEUR in grandeurs]
    config.charger_env()
    conn = config.connecter()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(SQL_SONDES, (ZONE, types))
            lignes = cur.fetchall()
    finally:
        conn.close()
    return [u for u, _ in lignes], (lignes[0][1] if lignes else None)


def main(argv: list[str] | None = None) -> int:
    parseur = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parseur.add_argument("--sortie", type=Path, default=RACINE_ETL / "entree")
    args = parseur.parse_args(argv)

    sondes, maintenant = lire_sondes()
    if not sondes:
        print(f"Aucune sonde d'air active à {ZONE} : rien à générer. Le parc de Q9 n'en a pas ; "
              "lancer.ps1 en installe deux avant ce script.", file=sys.stderr)
        return 1
    args.sortie.mkdir(parents=True, exist_ok=True)
    cible = args.sortie / NOM_FICHIER
    temporaire = cible.with_suffix(".tmp")
    with temporaire.open("w", encoding="utf-8", newline="") as flux:
        ecrivain = csv.writer(flux, lineterminator="\n")
        ecrivain.writerow(COLONNES)
        for uuid_capteur in sondes:
            site = int(uuid_capteur[-2:])
            for instant in instants(maintenant):
                ecrivain.writerow([uuid_capteur, GRANDEUR, instant.isoformat(), pm25(site, instant)])
    temporaire.replace(cible)  # l'ETL ne lit jamais un fichier à moitié écrit
    print(f"{len(sondes) * NB_PAS} relevés PM2.5 ({len(sondes)} sonde(s) × {NB_PAS}) écrits dans {cible}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
