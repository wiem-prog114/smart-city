"""Le tableau de bord en direct, avec un flux simulé. Une commande, Ctrl+C pour arrêter.

    python simulateur/direct.py            (Windows : .\\direct.ps1)

Le programme construit une base à part, smart_city_direct, à partir des mêmes
fichiers sql/ que la démo, y fait vivre les capteurs et les véhicules, et ouvre
le tableau de bord dessus. smart_city_demo et les autres bases ne sont jamais
ouvertes. À l'arrêt, smart_city_direct est supprimée : rien ne reste.

Mots de passe : lus par libpq dans pgpass.conf, comme pour lancer.ps1.
"""
from __future__ import annotations

import argparse
import os
import signal
import socket
import subprocess
import sys
import tempfile
import time
import webbrowser
from datetime import datetime
from pathlib import Path

import psycopg2

RACINE = Path(__file__).resolve().parents[1]
BASE = "smart_city_direct"
LECTURE = "smartcity_lecture"
SOCLE = ("01_schema", "02_constraints", "03_data", "04_views", "06_indexes", "08_role_lecture")
EXTENSION = ("09_regles_avancees", "10_analyses_avancees", "11_vie_quotidienne")


def dire(texte: str) -> None:
    print(f"{datetime.now():%H:%M:%S}  {texte}", flush=True)


def connecter(base: str):
    return psycopg2.connect(dbname=base, connect_timeout=5, client_encoding="UTF8",
                            application_name="smartcity_simulateur")


def supprimer_base() -> None:
    conn = connecter("postgres")
    conn.autocommit = True
    with conn.cursor() as cur:
        cur.execute(f"DROP DATABASE IF EXISTS {BASE} WITH (FORCE)")
    conn.close()


def construire_base() -> None:
    """Une base neuve : données datées de maintenant, sans toucher à la démo."""
    supprimer_base()
    conn = connecter("postgres")
    conn.autocommit = True
    with conn.cursor() as cur:
        cur.execute(f"CREATE DATABASE {BASE} TEMPLATE template0 ENCODING 'UTF8'")
    conn.close()

    conn = connecter(BASE)
    conn.autocommit = True  # chaque fichier de sql/ ouvre et valide sa propre transaction
    try:
        with conn.cursor() as cur:
            def executer(chemin: Path) -> None:
                cur.execute(chemin.read_text(encoding="utf-8-sig"))

            for nom in SOCLE:
                executer(RACINE / "sql" / f"{nom}.sql")
            fichiers = [RACINE / "sql" / f"{nom}.sql" for nom in EXTENSION]
            if all(f.exists() for f in fichiers) and conn.server_version >= 180000:
                for f in fichiers:
                    executer(f)
            else:
                dire("extension sql/09 à 11 absente : les véhicules ne seront pas sur la carte")
            executer(Path(__file__).parent / "direct.sql")
            cur.execute("VACUUM (ANALYZE)")
    finally:
        conn.close()


def port_libre(port: int) -> bool:
    with socket.socket() as s:
        return s.connect_ex(("127.0.0.1", port)) != 0


def lancer_interface(port: int, telephone: bool) -> subprocess.Popen:
    env = {**os.environ, "PGDATABASE": BASE, "PGUSER": LECTURE, "PORT": str(port), "PYTHONUTF8": "1",
           **({"HOTE": "0.0.0.0"} if telephone else {})}
    return subprocess.Popen([sys.executable, str(RACINE / "frontend" / "app.py")], env=env)


def main() -> int:
    a = argparse.ArgumentParser(description="Tableau de bord en direct, flux simulé.")
    a.add_argument("--port", type=int, default=8501, help="port du tableau de bord (8501)")
    a.add_argument("--port-pg", default=os.environ.get("PGPORT", "5433"), help="port de PostgreSQL (5433)")
    a.add_argument("--admin", default="postgres", help="rôle qui peut créer une base (postgres)")
    a.add_argument("--graine", type=int, help="rejoue le même tirage aléatoire")
    a.add_argument("--telephone", action="store_true", help="ouvre aussi la page aux téléphones du même Wi-Fi")
    a.add_argument("--sans-navigateur", action="store_true", help="n'ouvre pas la page")
    o = a.parse_args()
    for flux in (sys.stdout, sys.stderr):
        flux.reconfigure(encoding="utf-8", errors="replace")
    os.environ.update(PGHOST=os.environ.get("PGHOST", "localhost"), PGPORT=o.port_pg, PGUSER=o.admin)

    if not port_libre(o.port):
        print(f"Le port {o.port} est déjà pris. Fermez l'autre tableau de bord (Ctrl+C) ou ajoutez --port 8502.")
        return 1
    # Fermer la fenêtre ou recevoir un arrêt propre suit le même chemin que Ctrl+C.
    signal.signal(signal.SIGTERM, signal.default_int_handler)

    interface = conn = None
    construite = False
    try:
        dire(f"construction de {BASE} (les autres bases ne sont pas touchées)")
        construite = True
        construire_base()
        from simulation import Simulation

        conn = connecter(BASE)
        interface = lancer_interface(o.port, o.telephone)
        adresse = f"http://localhost:{o.port}"
        for _ in range(100):
            if not port_libre(o.port) or interface.poll() is not None:
                break
            time.sleep(0.2)
        if interface.poll() is not None:
            print("Le tableau de bord n'a pas démarré : voir le message ci-dessus.")
            return 1
        dire(f"en direct sur {adresse}  (Ctrl+C pour tout arrêter)")
        if not o.sans_navigateur:
            webbrowser.open(adresse)
        with tempfile.TemporaryDirectory(prefix="smartcity_direct_") as dossier:
            Simulation(conn, Path(dossier), o.graine, dire).tourner(lambda: interface.poll() is not None)
        print("Le tableau de bord s'est arrêté : fin du direct.")
        return 1
    except KeyboardInterrupt:
        print("\nArrêt…")
        return 0
    except psycopg2.OperationalError as exc:
        print(f"PostgreSQL ne répond pas sur {os.environ['PGHOST']}:{o.port_pg} en tant que {o.admin} : "
              f"{str(exc).strip().splitlines()[0]}\nVérifiez qu'il est démarré, le port (--port-pg) et pgpass.conf.")
        construite = False
        return 1
    finally:
        # Un second Ctrl+C ne doit pas interrompre le ménage.
        signal.signal(signal.SIGINT, signal.SIG_IGN)
        if interface and interface.poll() is None:
            interface.terminate()
            try:
                interface.wait(5)
            except subprocess.TimeoutExpired:
                interface.kill()
        if conn:
            conn.close()
        if construite:
            try:
                supprimer_base()
                print(f"{BASE} supprimée, le reste est intact.")
            except psycopg2.Error as exc:
                print(f"{BASE} n'a pas pu être supprimée ({str(exc).strip()}) ; le prochain lancement la remplacera.")


if __name__ == "__main__":
    sys.exit(main())
