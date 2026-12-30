"""Le direct : PostgreSQL prévient (LISTEN/NOTIFY), le serveur transmet (Server-Sent Events).

Une seule connexion à la base écoute pour toutes les pages ouvertes. Elle
s'ouvre avec la première page et se ferme après la dernière.
"""
from __future__ import annotations

import asyncio
import json
import select
import threading

import psycopg2

import db

ATTENTE_S = 1.0  # délai maximal pour voir qu'il n'y a plus de page
RELANCE_S = 2.0
SILENCE_S = 10  # un commentaire SSE régulier garde la connexion ouverte
FILE_MAX = 500


class Diffuseur:
    def __init__(self, a_chaque_ecriture=lambda: None):
        self._verrou = threading.Lock()
        self._pages: dict[asyncio.Queue, asyncio.AbstractEventLoop] = {}
        self._fil: threading.Thread | None = None
        self._a_chaque_ecriture = a_chaque_ecriture

    def _envoyer(self, message: str) -> None:
        with self._verrou:
            pages = list(self._pages.items())
        for file, boucle in pages:
            def deposer(f=file):
                if f.full():  # page trop lente : elle repartira d'une relecture complète
                    while not f.empty():
                        f.get_nowait()
                    f.put_nowait(None)
                else:
                    f.put_nowait(message)
            try:
                boucle.call_soon_threadsafe(deposer)
            except RuntimeError:  # serveur en cours d'arrêt
                pass

    def _ecouter(self) -> None:
        conn, coupure = None, False
        while True:
            with self._verrou:
                if not self._pages:
                    self._fil = None
                    break
            try:
                if conn is None:
                    conn = db.ecouter_direct()
                    # Après une coupure, la reprise comble ce qui a été écrit entre-temps.
                    self._envoyer(evenement("reprise", db.reprise_direct()) if coupure
                                  else evenement("ecoute", {"active": True}))
                    coupure = False
                select.select([conn], [], [], ATTENTE_S)
                conn.poll()
                while conn.notifies:
                    texte = conn.notifies.pop(0).payload
                    if json.loads(texte)["table"] not in ("position", "instantane"):  # ils arrivent par le flux
                        self._a_chaque_ecriture()
                    self._envoyer(f"event: ecriture\ndata: {texte}\n\n")
            except (psycopg2.Error, db.BaseInjoignable, OSError):
                if conn is not None:
                    try:
                        conn.close()
                    except psycopg2.Error:
                        pass
                conn, coupure = None, True
                self._envoyer(evenement("ecoute", {"active": False}))
                threading.Event().wait(RELANCE_S)
        if conn is not None:
            conn.close()

    async def suivre(self):
        """Messages SSE d'une page, jusqu'à sa fermeture."""
        file: asyncio.Queue = asyncio.Queue(FILE_MAX)
        # Inscrite avant de lire la reprise : aucune écriture ne tombe entre les deux.
        with self._verrou:
            self._pages[file] = asyncio.get_running_loop()
            if self._fil is None:
                self._fil = threading.Thread(target=self._ecouter, name="direct", daemon=True)
                self._fil.start()
        try:
            yield "retry: 2000\n\n"
            yield evenement("reprise", await asyncio.to_thread(db.reprise_direct))
            while True:
                try:
                    message = await asyncio.wait_for(file.get(), SILENCE_S)
                except TimeoutError:
                    yield ": toujours là\n\n"
                    continue
                if message is None:
                    return
                yield message
        except (psycopg2.Error, db.BaseInjoignable):
            return  # le navigateur se reconnecte seul
        finally:
            with self._verrou:
                self._pages.pop(file, None)


def evenement(nom: str, donnees) -> str:
    return f"event: {nom}\ndata: {json.dumps(donnees, ensure_ascii=False)}\n\n"
