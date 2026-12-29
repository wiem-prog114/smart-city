"""Dernière heure des véhicules pour sql/03_data.sql, sur les vraies rues.

    python simulateur/outils/positions.py      (après itineraires.py)

Chaque véhicule parcourt sa ligne pendant 58 minutes, avec les vitesses et les
arrêts du simulateur. Le programme affiche les positions relevées toutes les deux
minutes, à copier dans sql/03_data.sql, et range dans itineraires.json la fin de
l'étape en cours : le mode direct reprend chaque véhicule là où la démo le laisse.
"""
import json
import random
import sys
from datetime import datetime
from pathlib import Path

RACINE = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(RACINE), str(RACINE.parent / "etl")]
from simulation import Vehicule  # noqa: E402

TYPES = {"241 TU 3100": "Navette autonome", "241 TU 3101": "Utilitaire autonome",
         "242 TU 1520": "Bus municipal", "243 TU 0877": "Navette autonome"}


def main():
    fichier = RACINE / "itineraires.json"
    tout = json.loads(fichier.read_text(encoding="utf-8"))
    for n, (plaque, ligne) in enumerate(tout["lignes"].items()):
        v = Vehicule(plaque, TYPES[plaque], {"approche": ligne["boucle"][-1], "boucle": ligne["boucle"]}, random.Random(n))
        releves = [v.position]
        while len(releves) < 30 or v.pause > 0:  # s'arrête en route, jamais à un arrêt
            v.avancer(120 if len(releves) < 30 else 5, datetime.now())
            releves = (releves + [v.position])[-30:]
        (lat, lon), i = v.position, v.i + 1
        points = [[round(lat, 6), round(lon, 6), v.etape["points"][v.i][2]]] + v.etape["points"][i:]
        ligne["approche"] = {**v.etape, "de": None, "km": round((v.cumul[-1] - v.s) / 1000, 3), "points": points}
        ligne["boucle"] = ligne["boucle"][v.rang + 1:] + ligne["boucle"][:v.rang + 1]
        print(f"    ('{plaque}', ARRAY[{','.join(f'{p[0]:.5f}' for p in releves)}],")
        print(f"     ARRAY[{','.join(f'{p[1]:.5f}' for p in releves)}]),")
    fichier.write_text(json.dumps(tout, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main()
