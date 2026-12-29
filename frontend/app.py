"""Serveur du tableau de bord Smart City (Q10), en lecture seule.

Lancement depuis la racine du dépôt : python frontend/app.py
Puis http://localhost:8501

Il fait cinq choses, et n'a aucune requête SQL à lui :
- GET /api/tableau : les neuf sources de db.py en JSON, avec le texte SQL
  réellement exécuté par db.py et sa durée, plus celles de l'extension
  « pilotage » si elle est chargée dans la base ;
- GET /api/citoyen : la part utile à la page d'accueil, sans SQL ni nom de citoyen ;
- GET /api/flux : en mode direct, chaque écriture validée par PostgreSQL ;
- GET /api/sql : le texte des fichiers de sql/, que la page « Base de données »
  analyse et explique ;
- le reste : l'interface React compilée (web/dist) et le fond de carte.
"""
from __future__ import annotations

import mimetypes
import os
import socket
import sys
import threading
import time
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd
import psycopg2
from fastapi import FastAPI
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from psycopg2.extensions import cursor as Curseur

RACINE = Path(__file__).resolve().parent
sys.path.insert(0, str(RACINE))
import db  # noqa: E402
from flux import Diffuseur  # noqa: E402

NOM_FUSEAU = "Africa/Tunis"
FUSEAU = ZoneInfo(NOM_FUSEAU)
DUREE_CACHE_S = 60
AGE_MIN_DIRECT_S = 3  # en direct, une relecture au plus toutes les 3 s, quel que soit le nombre de pages
HOTE, PORT = "127.0.0.1", 8501  # poste local seulement, sauf si HOTE=0.0.0.0 (essai sur téléphone)

# Ce que la page d'accueil reçoit : ni les citoyens, ni les requêtes, ni les coûts.
ACCUEIL = ("carte", "zones", "dispo", "predictif", "trajets", "profil")
ACCUEIL_PILOTAGE = ("vehicules", "estimation")

# Clé JSON -> fonction de db.py (cherchée à l'appel).
SOURCES = {
    "carte": "carte_pollution",
    "zones": "zones_polluees",
    "dispo": "disponibilite",
    "predictif": "predictif_mois",
    "citoyens": "citoyens_engages",
    "trajets": "trajets_co2",
    "profil": "profil_horaire",
    "muets": "capteurs_muets",
    "couts": "cout_economie_mois",
}

# Extension facultative (sql/09 et 10). Absente, le tableau de bord s'en passe.
PILOTAGE = {
    "vehicules": "positions_actuelles",
    "episodes": "episodes_pollution",
    "priorite": "priorite_maintenance",
    "estimation": "zones_sans_sonde",
    "validation": "validation_estimation",
}

# Questions des habitants (sql/11), pour la page d'accueil seulement.
VIE = {c: c for c in ("secteurs", "air", "chaleur", "passages", "dechets", "electricite", "eclairage",
                        "consultations", "durees", "departs")}

# Fichiers expliqués par la page « Base de données ». Lus à chaque demande : la
# page suit le dépôt, elle n'en garde pas de copie.
DOSSIER_SQL = RACINE.parent / "sql"
FICHIERS_SQL = ("01_schema", "02_constraints", "04_views", "06_indexes", "07_analyses", "tests")
FICHIERS_EXTENSION = ("09_regles_avancees", "10_analyses_avancees", "11_vie_quotidienne")

# Windows peut associer .js à text/plain dans le registre : le navigateur
# refuserait alors les modules de l'interface.
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("font/woff2", ".woff2")


def en_json(valeur):
    """Valeur pandas -> JSON. NULL reste null, une durée devient des minutes entières."""
    if pd.isna(valeur):
        return None
    if isinstance(valeur, pd.Timedelta):
        return int(valeur.total_seconds() // 60)
    if isinstance(valeur, datetime):
        return valeur.isoformat()
    return valeur.item() if hasattr(valeur, "item") else valeur


def lire_tout() -> dict:
    """Lit les neuf sources, et l'extension si elle est chargée, sur une même connexion."""
    executees: list[str] = []

    class CurseurTrace(Curseur):
        def execute(self, requete, parametres=None):
            executees.append(requete)
            return super().execute(requete, parametres)

    def lire(fonction: str) -> tuple[pd.DataFrame, dict]:
        executees.clear()
        debut = time.perf_counter()
        df = getattr(db, fonction)(conn)
        return df, {
            "lignes": [{c: en_json(v) for c, v in ligne.items()}
                       for ligne in df.astype(object).to_dict("records")],
            "sql": ";\n\n".join(executees),
            "duree_ms": round((time.perf_counter() - debut) * 1000, 1),
        }

    conn = db.connecter()
    try:
        conn.cursor_factory = CurseurTrace
        sources = {}
        for cle, fonction in SOURCES.items():
            df, sources[cle] = lire(fonction)
            if cle == "dispo":
                taux_global = db.taux_global(df)
        pilotage = ({cle: lire(fonction)[1] for cle, fonction in PILOTAGE.items()}
                    if db.pilotage_present(conn) else None)
        vie = {cle: lire(fonction)[1] for cle, fonction in VIE.items()} if db.vie_presente(conn) else None
        direct = db.etat_direct(conn)
    finally:
        conn.close()
    return {
        "base": db.nom_base(),
        "fuseau": NOM_FUSEAU,
        "charge_le": datetime.now(FUSEAU).isoformat(timespec="seconds"),
        "taux_global": en_json(taux_global),
        "messages": {
            "sans_pm25": db.MESSAGE_SANS_PM25,
            "sans_pm25_7j": db.MESSAGE_SANS_PM25_7J,
        },
        "sources": sources,
        "pilotage": pilotage,
        "vie": vie,
        "direct": direct,
    }


class Cache:
    """Dernière lecture, gardée 60 s ; une seule lecture à la fois."""

    def __init__(self):
        self._verrou = threading.Lock()
        self.vider()

    def vider(self):
        self._donnees, self._lu_a, self._perime = None, 0.0, False

    def perimer(self):
        """La base a changé : la prochaine demande relit, si la lecture n'est pas toute fraîche."""
        self._perime = True

    def lire(self, actualiser: bool = False) -> dict:
        with self._verrou:
            age = time.monotonic() - self._lu_a
            if (actualiser or self._donnees is None or age > DUREE_CACHE_S
                    or (self._perime and age > AGE_MIN_DIRECT_S)):
                self._perime = False
                self._donnees = lire_tout()
                self._lu_a = time.monotonic()
            return self._donnees


cache = Cache()
diffuseur = Diffuseur(cache.perimer)
app = FastAPI(title="Neo-Sousse 2030", docs_url=None, redoc_url=None, openapi_url=None)


def repondre(lire):
    try:
        return JSONResponse(lire(), headers={"Cache-Control": "no-store"})
    except db.BaseInjoignable as exc:
        return JSONResponse({"erreur": str(exc)}, status_code=503)
    except psycopg2.Error as exc:
        detail = (str(exc).strip().splitlines() or ["erreur inconnue"])[0]
        return JSONResponse({"erreur": f"La base répond mais la lecture a échoué : {detail}. "
                             "Les vues du contrat (sql/04_views.sql) sont-elles chargées "
                             "dans cette base ?"}, status_code=500)


@app.get("/api/tableau")
def tableau(actualiser: bool = False):
    return repondre(lambda: {c: v for c, v in cache.lire(actualiser).items() if c != "vie"})


@app.get("/api/citoyen")
def citoyen():
    def lire():
        d = cache.lire()
        extraire = lambda groupe, cles: {c: {"lignes": groupe[c]["lignes"]} for c in cles}  # noqa: E731
        return {**{c: d[c] for c in ("base", "fuseau", "charge_le", "direct")},
                "sources": extraire(d["sources"], ACCUEIL),
                "pilotage": d["pilotage"] and extraire(d["pilotage"], ACCUEIL_PILOTAGE),
                "vie": d["vie"] and extraire(d["vie"], VIE)}
    return repondre(lire)


@app.get("/api/flux")
async def flux():
    return StreamingResponse(diffuseur.suivre(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


@app.get("/api/sql")
def fichiers_sql():
    noms = [*FICHIERS_SQL, *(n for n in FICHIERS_EXTENSION if (DOSSIER_SQL / f"{n}.sql").exists())]
    return JSONResponse({nom: (DOSSIER_SQL / f"{nom}.sql").read_text(encoding="utf-8")
                         for nom in noms}, headers={"Cache-Control": "no-store"})


app.mount("/carte", StaticFiles(directory=RACINE / "web" / "public" / "carte"))
app.mount("/", StaticFiles(directory=RACINE / "web" / "dist", html=True, check_dir=False))


def adresse_reseau() -> str | None:
    """Adresse de ce poste sur le Wi-Fi. Aucun paquet n'est envoyé : seule la route est consultée."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("192.0.2.1", 9))
            return s.getsockname()[0]
        except OSError:
            return None


if __name__ == "__main__":
    import uvicorn

    hote = os.environ.get("HOTE", HOTE)

    port = int(os.environ.get("PORT", PORT))
    print(f"Tableau de bord : http://localhost:{port} (Ctrl+C pour arrêter)", flush=True)
    if hote != HOTE and (ip := adresse_reseau()):
        print(f"Sur un téléphone du même Wi-Fi : http://{ip}:{port}", flush=True)
    uvicorn.run(app, host=hote, port=port, log_level="warning",
                timeout_graceful_shutdown=1)  # une page en direct ne bloque pas l'arrêt
