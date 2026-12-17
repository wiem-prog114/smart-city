"""Configuration : fichier etl/.env facultatif, puis variables d'environnement.

La connexion utilise les variables standard de libpq (PGHOST, PGPORT,
PGUSER, PGDATABASE). Le mot de passe n'est jamais lu depuis le dépôt :
libpq le trouve dans pgpass.conf (ou PGPASSWORD défini hors dépôt).
"""
from __future__ import annotations

import logging
import os
import sys
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

RACINE_ETL = Path(__file__).resolve().parent.parent
FUSEAU = "Africa/Tunis"


@dataclass(frozen=True)
class Dossiers:
    entree: Path
    rejets: Path
    rapports: Path
    journaux: Path


def charger_env() -> None:
    # Les variables déjà définies (session, Planificateur) restent prioritaires.
    load_dotenv(RACINE_ETL / ".env", override=False)


def _dossier(variable: str, defaut: str) -> Path:
    chemin = Path(os.environ.get(variable, defaut))
    return chemin if chemin.is_absolute() else RACINE_ETL / chemin


def dossiers() -> Dossiers:
    return Dossiers(
        entree=_dossier("ETL_ENTREE", "entree"),
        rejets=_dossier("ETL_REJETS", "rejets"),
        rapports=_dossier("ETL_RAPPORTS", "rapports"),
        journaux=_dossier("ETL_JOURNAUX", "journaux"),
    )


def connecter(dbname: str | None = None):
    import psycopg2

    options = {"application_name": "smartcity_etl", "client_encoding": "UTF8"}
    if dbname:
        options["dbname"] = dbname
    return psycopg2.connect(**options)


def configurer_journal(dossier: Path) -> None:
    dossier.mkdir(parents=True, exist_ok=True)
    # Console Windows en cp1252 : ne jamais échouer sur un caractère ; le
    # journal fichier, lui, est toujours en UTF-8.
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(errors="backslashreplace")
    format_ = "%(asctime)s %(levelname)s %(name)s : %(message)s"
    logging.basicConfig(
        level=logging.INFO,
        format=format_,
        handlers=[
            logging.StreamHandler(),
            logging.FileHandler(dossier / "etl.log", encoding="utf-8"),
        ],
        force=True,
    )
