"""Ligne de commande.

    python -m smartcity_etl charger [FICHIER_OU_DOSSIER ...]   (défaut : ETL_ENTREE)
    python -m smartcity_etl rapport [--sortie DOSSIER]          (défaut : ETL_RAPPORTS)

Codes de sortie : 0 succès (des lignes rejetées ne sont pas un échec, elles
sont dans les fichiers de rejets) ; 1 au moins un fichier non traité ou
erreur de connexion ; 2 usage incorrect.
"""
from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

from . import chargement, config, rapport

journal = logging.getLogger("smartcity_etl")


def main(argv: list[str] | None = None) -> int:
    config.charger_env()
    dossiers = config.dossiers()
    parseur = argparse.ArgumentParser(prog="python -m smartcity_etl")
    sous = parseur.add_subparsers(dest="commande", required=True)
    p_charger = sous.add_parser("charger", help="charger des relevés CSV dans mesure")
    p_charger.add_argument("chemins", nargs="*", type=Path)
    p_rapport = sous.add_parser("rapport", help="rapport HTML de qualité de l'air sur 24 h")
    p_rapport.add_argument("--sortie", type=Path, default=dossiers.rapports)
    args = parseur.parse_args(argv)
    config.configurer_journal(dossiers.journaux)

    try:
        conn = config.connecter()
    except Exception as exc:  # psycopg2.OperationalError, libpq absente…
        journal.error("connexion impossible : %s", str(exc).strip())
        return 1
    try:
        if args.commande == "charger":
            fichiers = chargement.fichiers_csv(args.chemins or [dossiers.entree])
            if not fichiers:
                journal.info("aucun fichier CSV à charger")
                return 0
            bilans = [chargement.charger_fichier(conn, f, dossiers.rejets) for f in fichiers]
            journal.info(
                "total : %d insérées, %d déjà présentes, %d rejetées, %d fichier(s) en échec",
                sum(b.inserees for b in bilans), sum(b.deja_presentes for b in bilans),
                sum(b.rejetees for b in bilans), sum(1 for b in bilans if b.erreur),
            )
            return 1 if any(b.erreur for b in bilans) else 0
        chemin = rapport.generer(conn, args.sortie)
        journal.info("rapport écrit : %s", chemin)
        return 0
    finally:
        conn.close()


if __name__ == "__main__":
    sys.exit(main())
